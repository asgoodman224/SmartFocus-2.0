const assert = require('node:assert/strict');
const { test } = require('node:test');
const request = require('supertest');

const { createInsightService, groundInsights } = require('../src/aiInsights');
const { createApp } = require('../src/app');
const { buildInsightData } = require('../src/insightFacts');
const { NOW, TODAY, appEntry, daysBefore, hourEntry, signedInClient, uploadDay } = require('./helpers');

/** A client whose app uses `generate` as the model. */
async function clientWith(generate) {
  const client = await signedInClient();
  const insights = createInsightService({ generate });
  const app = createApp({ store: client.store, now: () => client.clock.now, insights });
  const token = (await client.post('/v1/auth/sign-in', { email: 'sam@example.com', password: 'correct horse battery' })).body.token;
  client.getInsights = (range = 'week') =>
    request(app).get(`/v1/insights?range=${range}`).set('Authorization', `Bearer ${token}`);
  client.insights = insights;
  return client;
}

/** Seven complete days of usage, steps and check-ins ending yesterday. */
async function seedWeek(client) {
  for (let daysAgo = 1; daysAgo <= 7; daysAgo++) {
    const date = daysBefore(TODAY, daysAgo);
    const heavy = daysAgo % 2 === 0; // alternate heavy and light phone days
    await uploadDay(client, date, [
      hourEntry(21, { pickups: heavy ? 40 : 10, notifications: 20, apps: [appEntry('instagram', heavy ? 3600 : 900)] }),
    ]);
    await client.put(`/v1/health/days/${date}`, { steps: heavy ? 3000 : 9000 });
    client.clock.now = new Date(`${date}T23:00:00Z`); // 7 PM New York that day
    await client.post('/v1/check-ins', { mood: heavy ? 2 : 4, energy: 3, focus: heavy ? 2 : 4 });
  }
  client.clock.now = NOW;
}

test('facts are computed from the stored data', async () => {
  const client = await signedInClient();
  await seedWeek(client);
  const data = await buildInsightData(client.store, client.account, NOW, 'week');

  assert.equal(data.days.length, 8); // 7 complete days + today
  assert.equal(data.days.at(-1).partial, true);
  const statements = data.facts.map((f) => f.statement).join('\n');
  // 3 heavy days (60 min) and 4 light days (15 min): the split takes 3 of each.
  assert.match(
    statements,
    /Mood was LOWER on days with more screen time in the last 7 days: 2 out of 5 on the 3 days with the most screen time \(1h or more\), versus 4 out of 5 on the 3 days with the least \(15 min or less\)\./,
  );
  assert.match(statements, /Checked in on 7 of 7 days in the last 7 days\./);
  // Energy was 3 every day, so energy comparisons show no difference and are left out.
  assert.doesNotMatch(statements, /Energy was (HIGHER|LOWER)/);
  assert.ok(data.facts.every((fact, i) => fact.id === `F${i + 1}`));
});

test('not enough data means no AI call', async () => {
  let calls = 0;
  const client = await clientWith(async () => {
    calls++;
    return [];
  });
  const { body } = await client.getInsights();
  assert.equal(body.insightsStatus, 'notEnoughData');
  assert.deepEqual(body.insights, []);
  assert.equal(calls, 0);
});

test('insights are written in the background, then served from the cache', async () => {
  let calls = 0;
  const client = await clientWith(async (data) => {
    calls++;
    return [
      {
        kind: 'correlation',
        title: 'Lighter phone days, better moods',
        body: 'On days with less screen time, your mood tended to be higher.',
        factIds: [data.facts.find((f) => f.topic === 'mood vs screen time').id],
        metricValue: '4',
        metricLabel: 'mood on light days',
      },
    ];
  });
  await seedWeek(client);

  const first = await client.getInsights();
  assert.equal(first.body.insightsStatus, 'generating');
  assert.deepEqual(first.body.insights, []);

  await client.insights.settle();
  const second = await client.getInsights();
  assert.equal(second.body.insightsStatus, 'ready');
  assert.equal(second.body.insights.length, 1);
  assert.equal(second.body.insights[0].kind, 'correlation');
  assert.equal(second.body.insights[0].metricValue, '4');

  await client.getInsights();
  assert.equal(calls, 1, 'unchanged data must not call the model again');
});

test('insights citing facts that do not exist are dropped', () => {
  const facts = [{ id: 'F1', topic: 'x', statement: 'Average daily screen time in the last 7 days: 2h 5m.' }];
  const grounded = groundInsights(
    [
      { kind: 'pattern', title: 'Real', body: 'b', factIds: ['F1'], metricValue: '2h 5m', metricLabel: 'per day' },
      { kind: 'pattern', title: 'Invented', body: 'b', factIds: ['F9'], metricValue: null, metricLabel: null },
      { kind: 'pattern', title: 'Uncited', body: 'b', factIds: [], metricValue: null, metricLabel: null },
    ],
    facts,
    NOW,
  );
  assert.deepEqual(grounded.map((i) => i.title), ['Real']);
  assert.equal(grounded[0].metricValue, '2h 5m');
});

test('a headline number not found in the cited facts is removed', () => {
  const facts = [{ id: 'F1', topic: 'x', statement: 'Average pickups per day: 52.' }];
  const [insight] = groundInsights(
    [{ kind: 'pattern', title: 't', body: 'b', factIds: ['F1'], metricValue: '-40%', metricLabel: 'pickups' }],
    facts,
    NOW,
  );
  assert.equal(insight.metricValue, undefined);
  assert.equal(insight.metricLabel, undefined);
});

test('without a model, insights are reported as unavailable', async () => {
  const client = await clientWith(null);
  await seedWeek(client);
  const { body } = await client.getInsights();
  assert.equal(body.insightsStatus, 'unavailable');
  assert.ok(body.averageFocusScore > 0, 'the rest of the report still works');
});

test('a failed generation is reported as unavailable and not retried immediately', async () => {
  let calls = 0;
  const client = await clientWith(async () => {
    calls++;
    throw new Error('boom');
  });
  await seedWeek(client);
  const originalError = console.error;
  console.error = () => {};
  try {
    await client.getInsights();
    await client.insights.settle();
    const { body } = await client.getInsights();
    assert.equal(body.insightsStatus, 'unavailable');
    assert.equal(calls, 1);
  } finally {
    console.error = originalError;
  }
});

test('insight data never leaves the account', async () => {
  const client = await signedInClient();
  await seedWeek(client);
  // A second account on the same server has no data of its own.
  const other = await client.store.createAccount({ email: 'x@example.com', passwordHash: 'x', timezone: 'America/New_York' });
  assert.equal(await buildInsightData(client.store, other, NOW, 'week'), null);
  assert.notEqual(await buildInsightData(client.store, client.account, NOW, 'week'), null);
});

test('mood facts and low-mood days are included', async () => {
  const client = await signedInClient();
  await seedWeek(client);
  const data = await buildInsightData(client.store, client.account, NOW, 'week');
  const statements = data.facts.map((f) => f.statement).join('\n');
  // Moods were 2 on 3 heavy days and 4 on 4 light days.
  assert.match(statements, /Average check-in mood in the last 7 days: 3.1 out of 5 \(7 days of data\)\./);
  assert.match(statements, /Mood was 2 or lower on 3 of 7 check-in days in the last 7 days\./);
});

test('support resources appear after several low-mood days this week', async () => {
  const client = await clientWith(null);
  const checkInOn = async (daysAgo, mood) => {
    client.clock.now = new Date(`${daysBefore(TODAY, daysAgo)}T23:00:00Z`);
    await client.post('/v1/check-ins', { mood, energy: 3, focus: 3 });
  };
  await checkInOn(1, 2);
  await checkInOn(2, 1);
  await checkInOn(3, 4);
  client.clock.now = NOW;
  assert.equal((await client.getInsights()).body.showSupportResources, false);

  await checkInOn(4, 2);
  client.clock.now = NOW;
  assert.equal((await client.getInsights()).body.showSupportResources, true);
});

test('low-mood days older than a week do not trigger support', async () => {
  const client = await clientWith(null);
  for (const daysAgo of [8, 9, 10]) {
    client.clock.now = new Date(`${daysBefore(TODAY, daysAgo)}T23:00:00Z`);
    await client.post('/v1/check-ins', { mood: 1, energy: 1, focus: 1 });
  }
  client.clock.now = NOW;
  assert.equal((await client.getInsights()).body.showSupportResources, false);
});
