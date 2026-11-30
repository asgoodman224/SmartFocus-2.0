/**
 * Ollama client: free, self-hosted AI (https://ollama.com).
 *
 * Talks to Ollama's REST API, either on your own machine/server
 * (OLLAMA_HOST=http://localhost:11434, no key, no usage limits) or to Ollama
 * Cloud (OLLAMA_HOST=https://ollama.com with OLLAMA_API_KEY). Answers are
 * constrained to a JSON schema built from the same zod schemas used for
 * Claude, then validated with zod, so the rest of the API can't tell which
 * provider answered.
 */
const { z } = require('zod');

/** Local models on a laptop CPU can be slow; give them room. */
const TIMEOUT_MS = 5 * 60 * 1000;

/** Zod's JSON schema, minus parts local grammar engines handle poorly. */
function toOllamaSchema(zodSchema) {
  const strip = (node) => {
    if (Array.isArray(node)) return node.map(strip);
    if (!node || typeof node !== 'object') return node;
    const out = {};
    for (const [key, value] of Object.entries(node)) {
      if (key === '$schema') continue;
      // z.number().int() adds ±2^53 bounds; they add nothing and slow constrained decoding.
      if ((key === 'minimum' || key === 'maximum') && Math.abs(value) >= Number.MAX_SAFE_INTEGER) continue;
      out[key] = strip(value);
    }
    return out;
  };
  return strip(z.toJSONSchema(zodSchema));
}

class OllamaError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'OllamaError';
    this.status = status;
  }
}

/**
 * @param {object} options
 * @param {string} options.host   e.g. http://localhost:11434 or https://ollama.com
 * @param {string} options.model  e.g. gemma3:4b
 * @param {string} [options.apiKey]  Ollama Cloud key; not needed for self-hosted
 * @param {typeof fetch} [options.fetchImpl]  for tests
 */
function createOllamaClient({ host, model, apiKey, fetchImpl = fetch }) {
  const base = host.replace(/\/+$/, '');

  return {
    model,

    /**
     * Sends one prompt (optionally with base64 images) and returns the
     * answer parsed and validated against `schema` (a zod schema).
     */
    async chatJson({ system, prompt, images = [], schema }) {
      let res;
      try {
        res = await fetchImpl(`${base}/api/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
          },
          body: JSON.stringify({
            model,
            stream: false,
            format: toOllamaSchema(schema),
            // Low temperature: reading numbers and following rules, not creative writing.
            options: { temperature: 0.2 },
            messages: [
              { role: 'system', content: system },
              { role: 'user', content: prompt, ...(images.length ? { images } : {}) },
            ],
          }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (err) {
        throw new OllamaError(`Can't reach Ollama at ${base} (${err.name === 'TimeoutError' ? 'timed out' : err.message})`, 0);
      }
      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        throw new OllamaError(`Ollama returned ${res.status}: ${detail.slice(0, 300)}`, res.status);
      }
      const body = await res.json();
      let parsed;
      try {
        parsed = JSON.parse(body.message?.content ?? '');
      } catch {
        throw new OllamaError('Ollama returned text that is not JSON', 200);
      }
      const result = schema.safeParse(parsed);
      if (!result.success) {
        throw new OllamaError(`Ollama's answer didn't match the expected shape: ${result.error.issues[0]?.message}`, 200);
      }
      return result.data;
    },
  };
}

module.exports = { createOllamaClient, toOllamaSchema, OllamaError };
