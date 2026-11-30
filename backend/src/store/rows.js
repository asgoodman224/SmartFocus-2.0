/**
 * Conversions between API records and the SQL tables (schema.sql), shared by
 * the PostgreSQL and MySQL stores.
 */
const { randomUUID } = require('node:crypto');

const newId = () => randomUUID().replaceAll('-', '');

/** The participant's study ID, e.g. "SF-3F9A2C". The schema backfills older accounts the same way. */
const studyIdFor = (accountId) => `SF-${accountId.slice(0, 6).toUpperCase()}`;

const toAccount = (row) =>
  row
    ? {
        id: row.id,
        studyId: row.study_id ?? studyIdFor(row.id),
        email: row.email,
        passwordHash: row.password_hash,
        timezone: row.timezone,
        screenTimeTokenHash: row.screen_time_token_hash ?? null,
      }
    : null;

const toSession = (row) =>
  row ? { tokenHash: row.token_hash, accountId: row.account_id, createdAt: row.created_at, expiresAt: row.expires_at } : null;

function toCheckIn(row) {
  const checkIn = { id: row.id, createdAt: row.created_at, mood: row.mood, energy: row.energy, focus: row.focus };
  // Optional fields are left out rather than returned as null.
  if (row.anxiety != null) checkIn.anxiety = row.anxiety;
  if (row.client_id != null) checkIn.clientId = row.client_id;
  if (row.note) checkIn.note = row.note;
  if (row.kind != null) checkIn.kind = row.kind;
  if (row.sleep_quality != null) checkIn.sleepQuality = row.sleep_quality;
  return checkIn;
}

const toHealthDay = (row) => ({
  date: row.day,
  sleepMinutes: row.sleep_minutes,
  sleepStart: row.sleep_start ?? null,
  sleepEnd: row.sleep_end ?? null,
  steps: row.steps,
  exerciseMinutes: row.exercise_minutes,
  distanceMeters: row.distance_meters,
});

const toWellnessDay = (row) => ({
  date: row.day,
  score: row.score,
  body: row.body,
  mind: row.mind,
  digital: row.digital,
});

const toDevice = (row) => ({
  installId: row.install_id,
  platform: row.platform,
  manufacturer: row.manufacturer,
  model: row.model,
  osVersion: row.os_version,
  appVersion: row.app_version,
  firstSeenAt: row.first_seen_at,
  lastSeenAt: row.last_seen_at,
});

/** `{ date, groups: { total?, social?, ... } }` per day from screen_time_reports rows (day, app_group, minutes). */
function toScreenTimeDays(rows) {
  const byDay = new Map();
  for (const row of rows) {
    if (!byDay.has(row.day)) byDay.set(row.day, { date: row.day, groups: {} });
    const groups = byDay.get(row.day).groups;
    groups[row.app_group] = Math.max(groups[row.app_group] ?? 0, Number(row.minutes));
  }
  return [...byDay.values()];
}

/**
 * Study data exports (npm run export): SQL that runs on PostgreSQL and MySQL.
 * Participants are identified by study ID only; emails and account ids stay out.
 */
const EXPORTS = {
  participants: `SELECT study_id, timezone, signed_up_at, platform, last_sync_at, device, app_version, check_ins,
      usage_days, screen_time_days, health_days, first_day, last_day
    FROM participants ORDER BY signed_up_at`,
  daily_summary: 'SELECT * FROM daily_summary ORDER BY study_id, day',
  check_ins: `SELECT a.study_id, c.local_day, c.created_at, c.uploaded_at, c.kind, c.mood, c.anxiety, c.energy, c.focus,
      c.sleep_quality, c.note, c.client_id
    FROM check_ins c JOIN accounts a ON a.id = c.account_id ORDER BY a.study_id, c.created_at`,
  health_days: `SELECT a.study_id, h.day, h.steps, h.sleep_minutes, h.sleep_start, h.sleep_end, h.exercise_minutes,
      h.distance_meters, h.uploaded_at
    FROM health_days h JOIN accounts a ON a.id = h.account_id ORDER BY a.study_id, h.day`,
  screen_time_reports: `SELECT a.study_id, s.day, s.app_group, s.minutes, s.sent_by, s.received_at
    FROM screen_time_reports s JOIN accounts a ON a.id = s.account_id ORDER BY a.study_id, s.day, s.app_group, s.minutes`,
  usage_days: `SELECT a.study_id, u.day, u.longest_focus_minutes, u.uploaded_at
    FROM usage_days u JOIN accounts a ON a.id = u.account_id ORDER BY a.study_id, u.day`,
  app_usage: `SELECT a.study_id, p.day, p.hour, p.app_id, p.app_name, p.category, p.seconds, p.opens
    FROM app_usage p JOIN accounts a ON a.id = p.account_id ORDER BY a.study_id, p.day, p.hour, p.position`,
  data_sources: `SELECT a.study_id, d.source_id, d.status, d.updated_at
    FROM data_sources d JOIN accounts a ON a.id = d.account_id ORDER BY a.study_id, d.source_id`,
  devices: `SELECT a.study_id, d.platform, d.manufacturer, d.model, d.os_version, d.app_version, d.first_seen_at,
      d.last_seen_at
    FROM devices d JOIN accounts a ON a.id = d.account_id ORDER BY a.study_id, d.last_seen_at`,
  wellness_days: `SELECT a.study_id, w.day, w.score, w.body, w.mind, w.digital, w.uploaded_at
    FROM wellness_days w JOIN accounts a ON a.id = w.account_id ORDER BY a.study_id, w.day`,
};

/** The SQL for one export, or an error naming the ones that exist. */
function exportSql(name) {
  if (!Object.hasOwn(EXPORTS, name)) throw new Error(`Unknown export "${name}". Try: ${Object.keys(EXPORTS).join(', ')}`);
  return EXPORTS[name];
}

/** A UsageDay's hour and app rows, in upload order. */
function usageRows(day) {
  const hours = day.hours.map(({ hour, pickups, notifications }) => ({ hour, pickups, notifications }));
  const apps = day.hours.flatMap(({ hour, apps: list }) =>
    list.map((a, position) => ({
      hour,
      position,
      app_id: a.appId,
      app_name: a.appName,
      category: a.category,
      seconds: a.seconds,
      opens: a.opens,
    })),
  );
  return { hours, apps };
}

/** Rebuilds UsageDays from usage_days, usage_hours and app_usage rows (sorted by day, hour, position). */
function toUsageDays(dayRows, hourRows, appRows) {
  const byDay = new Map(
    dayRows.map((row) => [row.day, { date: row.day, longestFocusMinutes: row.longest_focus_minutes, hours: [] }]),
  );
  const byHour = new Map();
  for (const row of hourRows) {
    const hour = { hour: row.hour, pickups: row.pickups, notifications: row.notifications, apps: [] };
    byDay.get(row.day).hours.push(hour);
    byHour.set(`${row.day} ${row.hour}`, hour);
  }
  for (const row of appRows) {
    byHour.get(`${row.day} ${row.hour}`).apps.push({
      appId: row.app_id,
      appName: row.app_name,
      category: row.category,
      seconds: row.seconds,
      opens: row.opens,
    });
  }
  return [...byDay.values()];
}

module.exports = {
  newId,
  studyIdFor,
  toAccount,
  toSession,
  toCheckIn,
  toHealthDay,
  toWellnessDay,
  toDevice,
  toScreenTimeDays,
  EXPORTS,
  exportSql,
  usageRows,
  toUsageDays,
};
