const assert = require('node:assert/strict');
const { test } = require('node:test');

const request = require('supertest');

const { NOW, TODAY, daysBefore, signedInClient } = require('./helpers');

const YESTERDAY = daysBefore(TODAY, 1);
const IPHONE = {
  installId: '0b8c9f3e-7a41-4c55-9d2e-3f6a1b2c4d5e',
  platform: 'ios',
  manufacturer: 'Apple',
  model: 'iPhone',
  osVersion: 'iOS 26.1',
  appVersion: '1.0.0',
};

/** Signs in and creates the Screen Time monitor's key. */
async function withScreenTimeKey() {
  const client = await signedInClient();
  const res = await client.post('/v1/screen-time/key');
  assert.equal(res.status, 201);
  client.screenTimeKey = res.body.key;
  return client;
}

/** Posts like the iPhone's monitor extension: no headers, key in a JSON body sent as plain text. */
function monitorPost(client, body) {
  return request(client.app)
    .post('/v1/screen-time/usage')
    .set('Content-Type', 'text/plain')
    .send(JSON.stringify({ ...body, key: client.screenTimeKey }));
}

test('the Screen Time monitor can post without headers, using the key in its body', async () => {
  const client = await withScreenTimeKey();
  const res = await monitorPost(client, { group: 'total', minutes: 45 });
  assert.equal(res.status, 204);

  const [day] = await client.store.getScreenTimeDays(client.account.id, TODAY, TODAY);
  assert.deepEqual(day, { date: TODAY, groups: { total: 45 } });
  const sources = (await client.get('/v1/data-sources')).body;
  assert.equal(sources.find((s) => s.id === 'appUsage').status, 'connected');
});

test('repeated and out-of-order milestones keep the highest, with no duplicates', async () => {
  const client = await withScreenTimeKey();
  for (const minutes of [30, 15, 60, 60, 45]) {
    assert.equal((await monitorPost(client, { group: 'social', minutes })).status, 204);
  }
  // The app re-sends what the phone recorded; nothing changes.
  assert.equal((await client.post('/v1/screen-time/usage', { group: 'social', minutes: 60, date: TODAY })).status, 204);

  const [day] = await client.store.getScreenTimeDays(client.account.id, TODAY, TODAY);
  assert.deepEqual(day.groups, { social: 60 });
});

test('a milestone that arrives just after midnight counts for the day before', async () => {
  const client = await withScreenTimeKey();
  // 12:03 AM in New York: 4 hours of use can't have happened today yet.
  client.clock.now = new Date('2026-09-16T04:03:00Z');
  await monitorPost(client, { group: 'total', minutes: 240 });
  // A small milestone that fits in the 3 minutes since midnight is today's.
  await monitorPost(client, { group: 'total', minutes: 0 });

  const days = await client.store.getScreenTimeDays(client.account.id, TODAY, '2026-09-16');
  assert.deepEqual(days, [
    { date: TODAY, groups: { total: 240 } },
    { date: '2026-09-16', groups: { total: 0 } },
  ]);
});

test('re-sent milestones can be up to 7 days old and never in the future', async () => {
  const client = await withScreenTimeKey();
  const send = (date) => client.post('/v1/screen-time/usage', { group: 'total', minutes: 30, date });
  assert.equal((await send(daysBefore(TODAY, 7))).status, 204);
  assert.equal((await send(daysBefore(TODAY, 8))).status, 422);
  assert.equal((await send('2026-09-16')).status, 422);
  assert.equal((await client.post('/v1/screen-time/usage', { group: 'games', minutes: 30 })).status, 422);
});

test('a new Screen Time key revokes the old one', async () => {
  const client = await withScreenTimeKey();
  const oldKey = client.screenTimeKey;
  client.screenTimeKey = (await client.post('/v1/screen-time/key')).body.key;
  assert.equal((await monitorPost(client, { group: 'total', minutes: 15 })).status, 204);
  client.screenTimeKey = oldKey;
  assert.equal((await monitorPost(client, { group: 'total', minutes: 30 })).status, 401);
});

test('Screen Time shows on Home and Activity, without pickups or a focus score', async () => {
  const client = await withScreenTimeKey();
  await monitorPost(client, { group: 'total', minutes: 135 });
  await monitorPost(client, { group: 'social', minutes: 60 });
  await client.put(`/v1/health/days/${TODAY}`, { steps: 4200, sleepMinutes: 450 });

  const summary = (await client.get('/v1/summary/today')).body;
  assert.equal(summary.screenTimeMinutes, 135);
  assert.equal(summary.pickups, null);
  assert.equal(summary.focusScore, null);
  assert.equal(summary.steps, 4200);
  assert.equal(summary.sleepMinutes, 450);

  const activity = (await client.get('/v1/activity?range=day')).body;
  assert.equal(activity.totalMinutes, 135);
  assert.deepEqual(activity.topApps, [
    { id: 'screen-time-social', appName: 'Social apps', category: 'social', opens: null, minutes: 60 },
  ]);
  assert.equal(activity.pickups, null);

  const daily = (await client.get('/v1/usage/daily?days=2')).body;
  assert.deepEqual(daily, [
    { date: YESTERDAY, screenTimeMinutes: 0 },
    { date: TODAY, screenTimeMinutes: 135 },
  ]);
  assert.equal((await client.get('/v1/insights?range=week')).status, 200);
});

test('check-ins store anxiety and sleep quality', async () => {
  const client = await signedInClient();
  const res = await client.post('/v1/check-ins', { mood: 4, anxiety: 2, sleepQuality: 3, energy: 3, focus: 4 });
  assert.equal(res.status, 201);
  assert.equal(res.body.anxiety, 2);
  assert.equal(res.body.sleepQuality, 3);
  assert.equal((await client.post('/v1/check-ins', { mood: 4, anxiety: 6, energy: 3, focus: 4 })).status, 422);
});

test('a check-in sent twice with the same clientId is saved once', async () => {
  const client = await signedInClient();
  const checkIn = {
    mood: 3,
    anxiety: 4,
    energy: 2,
    focus: 3,
    clientId: 'ios-1f2e3d4c-5b6a-4789-9abc-def012345678',
    createdAt: '2026-09-15T08:30:00-04:00',
  };
  const first = await client.post('/v1/check-ins', checkIn);
  const retry = await client.post('/v1/check-ins', checkIn);
  assert.equal(first.status, 201);
  assert.equal(retry.status, 201);
  assert.equal(retry.body.id, first.body.id);

  const list = (await client.get('/v1/check-ins?limit=10')).body;
  assert.equal(list.length, 1);
  assert.equal((await client.post('/v1/check-ins', { ...checkIn, clientId: 'x' })).status, 422);
});

test('the study ID stays the same across sign-ins', async () => {
  const client = await signedInClient();
  assert.match(client.account.studyId, /^SF-[0-9A-F]{6}$/);
  const res = await client.post(
    '/v1/auth/sign-in',
    { email: 'sam@example.com', password: 'correct horse battery' },
    { token: null },
  );
  assert.equal(res.body.account.studyId, client.account.studyId);
});

test('study exports identify participants by study ID, not email', async (t) => {
  const client = await withScreenTimeKey();
  if ((await client.store.exportRows('participants').catch(() => null)) === null) {
    t.skip('exports need a database (TEST_DATABASE_URL)');
    return;
  }
  await client.put('/v1/me/device', IPHONE);
  await monitorPost(client, { group: 'total', minutes: 90 });
  await monitorPost(client, { group: 'total', minutes: 105 });
  await monitorPost(client, { group: 'social', minutes: 30 });
  await client.put(`/v1/health/days/${TODAY}`, { steps: 5300, sleepMinutes: 410 });
  await client.post('/v1/check-ins', {
    mood: 4,
    anxiety: 2,
    sleepQuality: 4,
    energy: 3,
    focus: 4,
    createdAt: NOW.toISOString(),
  });

  const [summary] = await client.store.exportRows('daily_summary');
  assert.equal(summary.study_id, client.account.studyId);
  assert.equal(String(summary.day).slice(0, 10), TODAY);
  assert.equal(summary.usage_source, 'ios_screen_time');
  assert.equal(Number(summary.screen_minutes), 105);
  assert.equal(Number(summary.social_minutes), 30);
  assert.equal(summary.entertainment_minutes, null);
  assert.equal(summary.pickups, null);
  assert.equal(Number(summary.steps), 5300);
  assert.equal(Number(summary.sleep_minutes), 410);
  assert.equal(Number(summary.check_ins), 1);
  assert.equal(Number(summary.avg_anxiety), 2);

  const [participant] = await client.store.exportRows('participants');
  assert.equal(participant.study_id, client.account.studyId);
  assert.equal(participant.platform, 'ios');
  assert.equal(Number(participant.screen_time_days), 1);
  assert.equal('email' in participant, false);

  const reports = await client.store.exportRows('screen_time_reports');
  assert.deepEqual(
    reports.map((r) => [r.app_group, Number(r.minutes), r.sent_by]),
    [
      ['social', 30, 'monitor'],
      ['total', 90, 'monitor'],
      ['total', 105, 'monitor'],
    ],
  );
  const [checkIn] = await client.store.exportRows('check_ins');
  assert.equal(checkIn.anxiety, 2);
  assert.equal('account_id' in checkIn, false);
});
