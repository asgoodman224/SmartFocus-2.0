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
  /** Null when unknown (Screen Time screenshots don't show it). */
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
export interface DailyStepsPoint {
  date: string;
  /** Null for days the phone didn't report. */
  steps: number | null;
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
  /** Null when unknown (Screen Time screenshots don't show opens per app). */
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
  insightsStatus: InsightsStatus;
  /** True after several low-mood check-ins this week: show where to find support. */
  showSupportResources: boolean;
}

export type Rating = 1 | 2 | 3 | 4 | 5;

export interface CheckIn {
  id: string;
  createdAt: string;
  mood: Rating;
  energy: Rating;
  focus: Rating;
  note?: string;
}

/** POST /v1/check-ins request body. */
export type CheckInCreate = Omit<CheckIn, 'id' | 'createdAt'>;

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
  email: string;
  /** IANA time zone, e.g. "America/New_York". Reports use the user's local days. */
  timezone: string;
  /** Daily check-in reminder email, sent in the evening if there's no check-in yet. */
  emailReminders: boolean;
}

/** PATCH /v1/me request body. */
export type AccountUpdate = Partial<Pick<Account, 'timezone' | 'emailReminders'>>;

/** POST /v1/auth/sign-in and /v1/auth/sign-up request body. */
export interface Credentials {
  email: string;
  password: string;
  timezone: string;
  /** Sign-up only. */
  emailReminders?: boolean;
}

export interface AuthResponse {
  token: string;
  account: Account;
}

/** POST /v1/screen-time/read: numbers read from Screen Time screenshots, for review. */
export interface ScreenTimeReading {
  isScreenTime: boolean;
  period: 'day' | 'week' | 'unknown';
  dayLabel: string | null;
  date: string | null;
  totalMinutes: number | null;
  pickups: number | null;
  notifications: number | null;
  apps: { name: string; minutes: number; category: UsageCategory }[];
  /** Anything unclear or inconsistent, to show the user. */
  notes: string[];
}

/** PUT /v1/screen-time/days/{date}: a reviewed Screen Time day. */
export interface ScreenTimeDay {
  totalMinutes: number;
  pickups: number | null;
  notifications: number | null;
  apps: { name: string; minutes: number; category: UsageCategory }[];
}

export interface ScreenshotImage {
  mediaType: 'image/jpeg';
  /** base64 */
  data: string;
}
