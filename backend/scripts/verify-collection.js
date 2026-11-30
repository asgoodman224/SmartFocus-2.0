/**
 * End-to-end check of data collection against a running API, acting like a
 * phone: it uploads health data, Screen Time milestones and check-ins
 * (including duplicates, out-of-order and delayed uploads), then reads them
 * back and reports PASS/FAIL for each check.
 *
 *   npm run verify -- https://your-api.up.railway.app
 *   npm run verify -- https://your-api.up.railway.app qa+day1@smartfocus.test
 *
 * Uses a throwaway test participant (qa+<time>@smartfocus.test by default)
 * holding only made-up data. Run it again with the same email (for example
 * after a redeploy or restart) to check that the data is still there and
 * that sending everything again adds no duplicates.
 */
const BASE = (process.argv[2] ?? 'http://localhost:3000').replace(/\/+$/, '');
const EMAIL = process.argv[3] ?? `qa+${Date.now()}@smartfocus.test`;
const PASSWORD = process.env.VERIFY_PASSWORD ?? 'smartfocus-verify-only';
const TIMEZONE = 'America/New_York';

let token = null;
const results = [];

async function api(method, path, body, { auth = token, headers = {}, raw } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(raw === undefined && body !== undefined && { 'Content-Type': 'application/json' }),
      ...(auth && { Authorization: `Bearer ${auth}` }),
      ...headers,
    },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

/** The phone's local date `days` ago, as YYYY-MM-DD. */
function localDate(days = 0) {
  const date = new Date(Date.now() - days * 86400e3);
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE }).format(date);
}

async function main() {
  console.log(`API: ${BASE}\nTest participant: ${EMAIL}\n`);
  const health = await api('GET', '/health', undefined, { auth: null });
  check('server is up', health.status === 200);

  // Sign up, or sign in when re-running with the same email.
  let res = await api('POST', '/v1/auth/sign-up', { email: EMAIL, password: PASSWORD, timezone: TIMEZONE }, { auth: null });
  const rerun = res.status === 409;
  if (rerun) res = await api('POST', '/v1/auth/sign-in', { email: EMAIL, password: PASSWORD }, { auth: null });
  check(rerun ? 'signed in to the existing test participant' : 'created a test participant', [200, 201].includes(res.status));
  token = res.body.token;
  const { studyId } = res.body.account;
  check('participant has a study ID', /^SF-[0-9A-F]{6}$/.test(studyId ?? ''), studyId);

  const before = rerun ? await snapshot() : null;

  res = await api('PUT', '/v1/me/device', {
    installId: 'verify-script-0000',
    platform: 'ios',
    manufacturer: 'Apple',
    model: 'Verification script',
    osVersion: 'n/a',
    appVersion: 'verify',
  });
  check('device report accepted', res.status === 204);

  // Health: two days, each sent twice; the second upload of a day replaces the first.
  const today = localDate(0);
  const yesterday = localDate(1);
  for (let i = 0; i < 2; i++) {
    await api('PUT', `/v1/health/days/${yesterday}`, {
      steps: 8421,
      sleepMinutes: 432,
      sleepStart: `${localDate(2)}T23:40:00-05:00`,
      sleepEnd: `${yesterday}T06:52:00-05:00`,
    });
    await api('PUT', `/v1/health/days/${today}`, { steps: 1200 + i * 300, sleepMinutes: 401 });
  }
  const daily = (await api('GET', '/v1/health/daily?days=2')).body;
  check('health days stored once each', daily.length === 2 && daily[0].date === yesterday);
  check('yesterday: 8421 steps, 432 min sleep', daily[0].steps === 8421 && daily[0].sleepMinutes === 432);
  check('today: the latest upload wins (1500 steps)', daily[1].steps === 1500);

  // Screen Time: the monitor posts with no headers and its key in the body,
  // milestones arrive twice and out of order; the app re-sends a recorded one.
  const key = (await api('POST', '/v1/screen-time/key')).body.key;
  const monitor = (body) => api('POST', '/v1/screen-time/usage', undefined, { auth: null, raw: JSON.stringify({ ...body, key }) });
  const statuses = [];
  for (const minutes of [15, 45, 30, 45]) statuses.push((await monitor({ group: 'total', minutes, date: yesterday })).status);
  statuses.push((await monitor({ group: 'social', minutes: 15, date: yesterday })).status);
  statuses.push((await api('POST', '/v1/screen-time/usage', { group: 'total', minutes: 45, date: yesterday })).status);
  check('Screen Time milestones accepted (headerless monitor posts too)', statuses.every((s) => s === 204), statuses.join(' '));
  const usage = (await api('GET', '/v1/usage/daily?days=2')).body;
  check('Screen Time keeps the highest milestone (45 min)', usage[0].screenTimeMinutes === 45, `${usage[0].screenTimeMinutes} min`);
  check(
    'Screen Time rejects a date 8 days back',
    (await api('POST', '/v1/screen-time/usage', { group: 'total', minutes: 15, date: localDate(8) })).status === 422,
  );

  // Check-ins: one sent twice (a retry), and one made offline two hours ago.
  const clientId = `verify-${studyId}-${today}`;
  const survey = { mood: 4, anxiety: 2, sleepQuality: 4, energy: 3, focus: 4, kind: 'morning', clientId };
  const first = await api('POST', '/v1/check-ins', survey);
  const retry = await api('POST', '/v1/check-ins', survey);
  check('check-in saved with anxiety and sleep quality', first.status === 201 && first.body.anxiety === 2 && first.body.sleepQuality === 4);
  check('the same check-in sent twice is saved once', retry.body?.id === first.body?.id);
  const offlineAt = new Date(Date.now() - 2 * 3600e3);
  const offline = await api('POST', '/v1/check-ins', {
    mood: 3,
    anxiety: 3,
    energy: 3,
    focus: 3,
    createdAt: offlineAt.toISOString(),
    clientId: `verify-offline-${studyId}-${today}`,
  });
  // On a re-run the server returns the check-in saved the first time, with its original time.
  const savedAt = new Date(offline.body?.createdAt).getTime();
  check(
    'a delayed (offline) check-in keeps the time it was made',
    rerun ? savedAt <= offlineAt.getTime() : savedAt === offlineAt.getTime(),
    new Date(savedAt).toISOString(),
  );
  check('check-ins reject an anxiety rating of 6', (await api('POST', '/v1/check-ins', { ...survey, clientId: undefined, anxiety: 6 })).status === 422);

  const after = await snapshot();
  if (before) {
    check('data from the earlier run is still there', after.checkIns >= before.checkIns && before.checkIns > 0);
    check('sending everything again added no duplicate check-ins', after.checkIns === before.checkIns, `${before.checkIns} → ${after.checkIns}`);
  } else {
    check('two check-ins stored (no duplicate from the retry)', after.checkIns === 2, `${after.checkIns}`);
  }

  check('a request without a sign-in is refused', (await api('GET', '/v1/check-ins', undefined, { auth: null })).status === 401);

  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed. Study ID ${studyId}, account ${EMAIL}.`);
  process.exit(failed ? 1 : 0);
}

/** How many check-ins the test participant has. */
async function snapshot() {
  const list = (await api('GET', '/v1/check-ins?limit=100')).body;
  return { checkIns: list.length };
}

main().catch((err) => {
  console.error(`Could not finish: ${err.message}`);
  process.exit(1);
});
