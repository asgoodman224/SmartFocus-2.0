/**
 * Domain models shared across the app.
 *
 * These mirror the response shapes the SmartFocus API (Express) returns.
 *
 * Dates are ISO 8601 strings: `YYYY-MM-DD` for dates, full timestamps for
 * date-times.
 */

export type UsageCategory = 'productivity' | 'communication' | 'social' | 'entertainment' | 'other';

export type TimeRange = 'day' | 'week' | 'month';

/** GET /v1/summary/today */
export interface DailySummary {
  date: string;
  /** 0–100, from pickups, notifications and the longest phone-free stretch. Null without pickups data. */
  focusScore: number | null;
  /** Points compared with yesterday. */
  focusScoreChange: number;
  screenTimeMinutes: number;
  /** Percent compared with the 7-day average. Negative means less. */
  screenTimeChangePct: number;
  /** Null when the data source can't see it (e.g. Shortcuts tracking). */
  pickups: number | null;
  pickupsChangePct: number;
  notifications: number | null;
  /** Null when unknown (the Screen Time API doesn't report it). */
  longestFocusMinutes: number | null;
  /** Steps counted by the phone today, or null if it hasn't reported any. */
  steps: number | null;
  /** Minutes asleep last night from Apple Health, or null if not reported. */
  sleepMinutes: number | null;
  hasCheckedInToday: boolean;
}

export interface DailyUsagePoint {
  date: string;
  screenTimeMinutes: number;
}

/** GET /v1/motion/daily?days= */
/** GET /v1/health/daily: one local day from Apple Health (null = no data that day). */
export interface DailyHealthPoint {
  date: string;
  steps: number | null;
  sleepMinutes: number | null;
  exerciseMinutes: number | null;
  distanceMeters: number | null;
}

/** PUT /v1/health/days/{date}: one local day's health totals. Replaces the whole day. */
export interface HealthDayUpload {
  steps: number | null;
  /** Minutes asleep the night that ended on this morning. */
  sleepMinutes: number | null;
  /** Bedtime and wake time of that night, ISO 8601. */
  sleepStart: string | null;
  sleepEnd: string | null;
}

/** PUT /v1/me/device: the phone, reported on every sync. */
export interface DeviceReport {
  installId: string;
  platform: 'ios';
  manufacturer: string;
  model: string;
  osVersion: string;
  appVersion: string | null;
}

export interface CategoryUsage {
  category: UsageCategory;
  minutes: number;
}

export interface AppUsage {
  id: string;
  appName: string;
  category: UsageCategory;
  minutes: number;
  /** Null when unknown (the Screen Time API doesn't report opens). */
  opens: number | null;
}

/** One bar in a usage timeline: an hour (day view) or a day (week view). */
export interface UsageBucket {
  key: string;
  label: string;
  minutes: number;
}

/** GET /v1/activity?range= */
export interface ActivityReport {
  range: TimeRange;
  totalMinutes: number;
  dailyAverageMinutes: number;
  pickups: number | null;
  notifications: number | null;
  timeline: UsageBucket[];
  categories: CategoryUsage[];
  topApps: AppUsage[];
}

export type InsightKind = 'wellbeing' | 'pattern' | 'correlation' | 'milestone' | 'suggestion';

export interface Insight {
  id: string;
  kind: InsightKind;
  title: string;
  body: string;
  createdAt: string;
  /** Optional headline number, e.g. "38%". */
  metricValue?: string;
  metricLabel?: string;
}

export interface ScorePoint {
  key: string;
  label: string;
  value: number;
}

/**
 * Whether the AI-written insights are ready: `generating` while the API is
 * still writing them (check back shortly), `notEnoughData` with under 3 days
 * of data, `unavailable` when the AI service can't be reached.
 */
export type InsightsStatus = 'ready' | 'generating' | 'notEnoughData' | 'unavailable';

/** GET /v1/insights?range= */
export interface InsightsReport {
  range: TimeRange;
  averageFocusScore: number;
  focusScoreChange: number;
  /** Average of mood check-ins (1–5), or null with no check-ins. */
  averageMood: number | null;
  checkInCount: number;
  focusTrend: ScorePoint[];
  /** Written by AI from the user's own data; every number comes from computed facts. */
  insights: Insight[];
  /** Absent until the study server writes insights (the AI phase). */
  insightsStatus?: InsightsStatus;
  /** True after several low-mood check-ins this week: show where to find support. */
  showSupportResources?: boolean;
}

export type Rating = 1 | 2 | 3 | 4 | 5;

export interface CheckIn {
  id: string;
  createdAt: string;
  mood: Rating;
  /** 1 = calm, 5 = very anxious. */
  anxiety?: Rating;
  /** How well they slept last night. */
  sleepQuality?: Rating;
  energy: Rating;
  focus: Rating;
  note?: string;
  /** The phone's id for this check-in; the API saves each one only once. */
  clientId?: string;
}

/** The daily survey's answers. */
export interface CheckInAnswers {
  mood: Rating;
  anxiety: Rating;
  sleepQuality: Rating;
  energy: Rating;
  focus: Rating;
  note?: string;
}

/** POST /v1/check-ins request body. `createdAt` is when it was made (it may upload later). */
export type CheckInCreate = CheckInAnswers & { clientId?: string; createdAt?: string };

export type DataSourceStatus = 'connected' | 'notConnected' | 'unavailable';

/** GET /v1/data-sources: which phone signals the user has granted. */
export type DataSourceId = 'appUsage' | 'notifications' | 'motion' | 'sleep';

export interface DataSource {
  id: DataSourceId;
  label: string;
  description: string;
  status: DataSourceStatus;
}

/** GET /v1/me */
export interface Account {
  id: string;
  /** The participant's code in the research data, e.g. "SF-3F9A2C". */
  studyId: string;
  email: string;
  /** IANA time zone, e.g. "America/New_York". Reports use the user's local days. */
  timezone: string;
}

/** PATCH /v1/me request body. */
export type AccountUpdate = Pick<Account, 'timezone'>;

/** POST /v1/auth/sign-in and /v1/auth/sign-up request body. */
export interface Credentials {
  email: string;
  password: string;
  timezone: string;
}

export interface AuthResponse {
  token: string;
  account: Account;
}

/** An app group tracked with the Screen Time API; `total` is every app. */
export type ScreenTimeGroup = 'total' | 'social' | 'entertainment' | 'communication' | 'productivity';

/** POST /v1/screen-time/usage: a group of apps reached `minutes` on `date` (default today). */
export interface ScreenTimeMilestone {
  group: ScreenTimeGroup;
  minutes: number;
  date?: string;
}
