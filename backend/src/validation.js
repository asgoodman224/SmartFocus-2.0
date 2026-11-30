/**
 * Request shapes. Field names match the mobile app's `src/types/models.ts`.
 */
const { z } = require('zod');

const { isValidTimeZone } = require('./time');

/** An error with an HTTP status; the app's error handler turns it into `{ detail }`. */
class HttpError extends Error {
  constructor(status, detail, headers = {}) {
    super(detail);
    this.status = status;
    this.headers = headers;
  }
}

/** Validates `data` against `schema`, or throws a 422 with a readable message. */
function parse(schema, data) {
  const result = schema.safeParse(data ?? {});
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const where = issue.path.length ? `${issue.path.join('.')}: ` : '';
  throw new HttpError(422, `${where}${issue.message}`);
}

const int = (min, max) => {
  let schema = z.number().int().min(min);
  return max === undefined ? schema : schema.max(max);
};
const queryInt = (min, max, fallback) => z.coerce.number().int().min(min).max(max).default(fallback);
const unique = (key) => (items) => new Set(items.map((item) => item[key])).size === items.length;

const timezone = z.string().refine(isValidTimeZone, 'must be an IANA time zone name, e.g. America/New_York');
// Lowercased so "Sam@Example.com" and "sam@example.com" are the same account.
const email = z.string().trim().pipe(z.email('must be a valid email address')).transform((e) => e.toLowerCase());
const rating = int(1, 5);
// The phone may send null for "not given"; either way the field is left out.
const optional = (schema) => schema.nullish().transform((value) => value ?? undefined);
// Health values are null when the phone has no data for that day.
const healthValue = (min, max) => int(min, max).nullish().transform((value) => value ?? null);
const score = int(0, 100).nullish().transform((value) => value ?? null);
const optionalText = (max) => z.string().trim().max(max).nullish().transform((value) => value || null);
const timestamp = z.iso
  .datetime({ offset: true, message: 'must be an ISO 8601 date-time with an offset, e.g. 2026-09-15T08:30:00-04:00' })
  .transform((iso) => new Date(iso));

const schemas = {
  signUp: z.object({ email, password: z.string().min(8).max(128), timezone }),
  signIn: z.object({ email, password: z.string().max(128), timezone: timezone.optional() }),
  accountUpdate: z.object({ timezone }),

  checkInCreate: z.object({
    mood: rating,
    energy: rating,
    focus: rating,
    note: z
      .string()
      .max(280)
      .nullish()
      .transform((note) => note?.trim() || undefined),
    // When it happened on the phone, which may upload it later (offline).
    // The route checks it against the current time; the default is now.
    createdAt: optional(
      z.iso
        .datetime({ offset: true, message: 'must be an ISO 8601 date-time with an offset, e.g. 2026-09-15T08:30:00-04:00' })
        .transform((iso) => new Date(iso)),
    ),
    kind: optional(z.enum(['morning', 'midday', 'evening', 'anytime'])),
    sleepQuality: optional(rating),
    anxiety: optional(rating),
    // A random id from the phone. Sending the same one again returns the
    // check-in already saved, so retries never make duplicates.
    clientId: optional(z.string().regex(/^[\w-]{8,64}$/, 'must be 8-64 letters, digits, - or _')),
  }),
  checkInList: z.object({ limit: queryInt(1, 100, 5) }),

  dataSourceId: z.enum(['appUsage', 'notifications', 'motion', 'sleep']),
  dataSourceUpdate: z.object({ status: z.enum(['connected', 'notConnected', 'unavailable']) }),

  isoDate: z.iso.date(),
  timeRange: z.object({ range: z.enum(['day', 'week', 'month']).optional() }),
  dailyUsage: z.object({ days: queryInt(1, 90, 7) }),
  dailyHealth: z.object({ days: queryInt(1, 90, 7) }),

  healthDayUpload: z.object({
    sleepMinutes: healthValue(0, 1440),
    sleepStart: timestamp.nullish().transform((value) => value ?? null),
    sleepEnd: timestamp.nullish().transform((value) => value ?? null),
    steps: healthValue(0),
    exerciseMinutes: healthValue(0, 1440),
    distanceMeters: healthValue(0),
  }),

  screenTimeUsage: z.object({
    group: z.enum(['total', 'social', 'entertainment', 'communication', 'productivity']),
    minutes: int(0, 1440),
    // Set when the app re-sends a recorded milestone; the monitor sends none.
    date: z.iso.date().optional(),
  }),

  wellnessDayUpload: z.object({
    score: score,
    body: score,
    mind: score,
    digital: score,
  }),

  deviceUpdate: z.object({
    installId: z.string().min(8).max(64),
    platform: z.enum(['android', 'ios']),
    manufacturer: optionalText(64),
    model: optionalText(64),
    osVersion: optionalText(32),
    appVersion: optionalText(32),
  }),

  usageDayUpload: z.object({
    longestFocusMinutes: int(0, 1440),
    hours: z
      .array(
        z.object({
          hour: int(0, 23),
          pickups: int(0),
          notifications: int(0),
          apps: z
            .array(
              z.object({
                appId: z.string().min(1).max(255),
                appName: z.string().min(1).max(255),
                category: z.enum(['productivity', 'communication', 'social', 'entertainment', 'other']),
                seconds: int(0, 3600),
                opens: int(0),
              }),
            )
            .default([])
            .refine(unique('appId'), 'each appId may appear only once per hour'),
        }),
      )
      .max(24)
      .refine(unique('hour'), 'each hour may appear only once'),
  }),
};

module.exports = { HttpError, parse, schemas };
