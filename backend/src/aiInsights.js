/**
 * AI-written insights ("What we noticed" cards).
 *
 * insightFacts.js computes the numbers; the AI model (Ollama, free) picks the
 * facts worth telling the user about and writes them up, citing fact ids. Insights that cite an
 * unknown fact are dropped, and a headline number is kept only if it appears
 * verbatim in a cited fact, so nothing shown is invented.
 *
 * Generation runs in the background (a request never waits on the model) and
 * results are cached per account and range: reused while the data is
 * unchanged, and regenerated at most once per REFRESH_MS when it changes.
 */
const crypto = require('node:crypto');

const { z } = require('zod');

const { buildInsightData } = require('./insightFacts');

const MAX_INSIGHTS = 5;
const REFRESH_MS = 60 * 60 * 1000; // regenerate changed data at most hourly
const RETRY_AFTER_ERROR_MS = 5 * 60 * 1000;

const SYSTEM_PROMPT = `You write the "What we noticed" insights in SmartFocus, an app that helps one person look after their mental wellbeing by understanding how their phone habits, physical activity, mood, energy and focus relate.

You receive facts computed from this person's own data (each with an id) and the daily rows they were computed from. Choose up to ${MAX_INSIGHTS} insights that would be most useful to them, and write each one.

Mental wellbeing is the point of the app. Whenever there are check-in facts (mood, anxiety, sleep quality, energy or self-rated focus), include one or two "wellbeing" insights: a practical, low-effort habit that could help their mood, energy, stress, sleep or focus, tied to what their data shows. Good examples: a phone-free wind-down in the hour before bed when late-night use is high; a short walk or time outside on low-energy days; muting notifications during the hours they're busiest; leaving the phone in another room while studying; checking in with a friend instead of scrolling; keeping the daily check-in going. Be specific to their data, warm and encouraging, never preachy or alarming.

Accuracy rules:
- Every insight must be based on one or more facts, and must list their ids in factIds.
- Every number you write must appear in a cited fact. Don't calculate new numbers, round differently, or estimate.
- metricValue, when you use it, must be copied exactly from a cited fact (for example "-18%", "3.8" or "2h 10m"); metricLabel says what it measures in a few words. Otherwise set both to null.
- Each fact states its direction in capitals (HIGHER, LOWER, UP, DOWN). Your wording must match that direction exactly; never say the opposite.
- Comparisons of days are associations in a small sample, not causes. Say "on days when…, you tended to…", never that one thing caused another.
- Skip facts that show no meaningful difference. Fewer, solid insights beat many weak ones; return an empty list if nothing stands out.
- Wellbeing tips are everyday habits, not treatment: never diagnose or name conditions (such as depression or an anxiety disorder), and never give medication, therapy or medical advice. You may mention their own anxiety rating (1 = calm, 5 = very anxious), as a rating. Use "could help" and "you might try", not promises.
- If mood has often been low, you may gently mention that talking with someone they trust can help. Don't add phone numbers or links; the app shows support resources itself.

Kinds: "wellbeing" (a habit that could help how they feel, grounded in a fact), "pattern" (a habit or trend in their usage), "correlation" (two signals moving together), "milestone" (a clear improvement worth celebrating), "suggestion" (another small, concrete change to their phone use, grounded in a fact).

Style: talk to the person as "you". Title: under 60 characters. Body: one or two plain sentences, under 220 characters.`;

const InsightOutput = z.object({
  insights: z
    .array(
      z.object({
        kind: z.enum(['wellbeing', 'pattern', 'correlation', 'milestone', 'suggestion']),
        title: z.string(),
        body: z.string(),
        factIds: z.array(z.string()),
        metricValue: z.string().nullable(),
        metricLabel: z.string().nullable(),
      }),
    )
    .max(MAX_INSIGHTS),
});

/** Keeps only insights grounded in the given facts (see the file comment). */
function groundInsights(candidates, facts, createdAt) {
  const statements = new Map(facts.map((fact) => [fact.id, fact.statement]));
  const grounded = [];
  for (const candidate of candidates) {
    const factIds = [...new Set(candidate.factIds)];
    if (factIds.length === 0 || factIds.some((id) => !statements.has(id))) continue;
    const cited = factIds.map((id) => statements.get(id)).join(' ');
    const metricValue = candidate.metricValue?.trim();
    const metric =
      metricValue && candidate.metricLabel && cited.includes(metricValue)
        ? { metricValue, metricLabel: candidate.metricLabel.trim() }
        : {};
    grounded.push({
      id: crypto.createHash('sha256').update(`${candidate.title}|${factIds.join(',')}`).digest('hex').slice(0, 16),
      kind: candidate.kind,
      title: candidate.title.trim(),
      body: candidate.body.trim(),
      createdAt: createdAt.toISOString(),
      ...metric,
    });
  }
  return grounded.slice(0, MAX_INSIGHTS);
}

/**
 * Asks a self-hosted or cloud Ollama model for insights (see ollama.js).
 * Returns raw candidates; the caller grounds them (see groundInsights).
 */
function createOllamaGenerator({ client }) {
  return async function generate(data) {
    const { insights } = await client.chatJson({
      system: SYSTEM_PROMPT,
      prompt: `Here is the data. Facts are authoritative; rows are for context (null means no data that day).\n\n${JSON.stringify(data)}`,
      schema: InsightOutput,
    });
    return insights;
  };
}

/**
 * @param {object} deps
 * @param {((data: object) => Promise<object[]>) | null} deps.generate  null turns AI insights off
 */
function createInsightService({ generate }) {
  const cache = new Map(); // `${accountId}:${range}` → { fingerprint, insights, generatedAt }
  const running = new Map(); // same key → Promise
  const failedAt = new Map(); // same key → time of the last failure
  let disabledReason = generate ? null : 'AI insights are not configured.';

  function startGeneration(key, data, fingerprint, now) {
    const job = (async () => {
      try {
        const candidates = await generate(data);
        cache.set(key, { fingerprint, insights: groundInsights(candidates, data.facts, now), generatedAt: now });
        failedAt.delete(key);
      } catch (err) {
        failedAt.set(key, now);
        if (err.name === 'OllamaError' && (err.status === 401 || err.status === 403)) {
          disabledReason = 'The AI service rejected the API key.';
          console.error('AI insights disabled: check OLLAMA_API_KEY.', err.message);
        } else if (err.name === 'OllamaError' && err.status === 429) {
          console.warn('AI insights hit the usage limit; will retry later.');
        } else {
          console.error('AI insights failed:', err.message);
        }
      } finally {
        running.delete(key);
      }
    })();
    running.set(key, job);
    return job;
  }

  return {
    /**
     * Returns `{ insights, status }` without waiting on the model.
     * status: ready | generating | notEnoughData | unavailable
     */
    async get(store, account, now, range) {
      const data = await buildInsightData(store, account, now, range);
      if (!data) return { insights: [], status: 'notEnoughData' };

      const key = `${account.id}:${range}`;
      const cached = cache.get(key);
      if (disabledReason) return { insights: cached?.insights ?? [], status: cached ? 'ready' : 'unavailable' };

      const fingerprint = crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex');
      const fresh = cached && (cached.fingerprint === fingerprint || now - cached.generatedAt < REFRESH_MS);
      if (fresh) return { insights: cached.insights, status: 'ready' };

      if (!running.has(key)) {
        const lastFailure = failedAt.get(key);
        if (lastFailure && now - lastFailure < RETRY_AFTER_ERROR_MS) {
          return { insights: cached?.insights ?? [], status: cached ? 'ready' : 'unavailable' };
        }
        startGeneration(key, data, fingerprint, now);
      }
      // Keep showing older insights while new ones are written.
      return cached ? { insights: cached.insights, status: 'ready' } : { insights: [], status: 'generating' };
    },

    /** Waits for any background generation (tests and scripts). */
    async settle() {
      await Promise.all(running.values());
    },
  };
}

module.exports = { createInsightService, createOllamaGenerator, groundInsights };
