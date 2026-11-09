import type {
  Account,
  AccountUpdate,
  ActivityReport,
  AuthResponse,
  CheckIn,
  CheckInCreate,
  Credentials,
  DailyStepsPoint,
  DailySummary,
  DailyUsagePoint,
  DataSource,
  DataSourceId,
  DataSourceStatus,
  InsightsReport,
  ScreenshotImage,
  ScreenTimeDay,
  ScreenTimeReading,
  TimeRange,
} from '@/types/models';

import { request } from './http';

/**
 * Every backend call the app makes goes through this file.
 *
 * Screens import these functions and never call `fetch` directly. The
 * responses match the types in `src/types/models.ts`.
 */

export function signIn(credentials: Credentials): Promise<AuthResponse> {
  return request('/v1/auth/sign-in', { method: 'POST', body: JSON.stringify(credentials) });
}

export function signUp(credentials: Credentials): Promise<AuthResponse> {
  return request('/v1/auth/sign-up', { method: 'POST', body: JSON.stringify(credentials) });
}

export function signOut(): Promise<void> {
  return request('/v1/auth/sign-out', { method: 'POST' });
}

export function getMe(): Promise<Account> {
  return request('/v1/me');
}

export function updateMe(changes: AccountUpdate): Promise<Account> {
  return request('/v1/me', { method: 'PATCH', body: JSON.stringify(changes) });
}

export function getDailySummary(): Promise<DailySummary> {
  return request('/v1/summary/today');
}

export function getWeeklyScreenTime(): Promise<DailyUsagePoint[]> {
  return request('/v1/usage/daily?days=7');
}

export function getDailySteps(days = 7): Promise<DailyStepsPoint[]> {
  return request(`/v1/motion/daily?days=${days}`);
}

/** Uploads one local day's step count (`date` is YYYY-MM-DD). Replaces any earlier upload. */
export function uploadStepsDay(date: string, steps: number): Promise<void> {
  return request(`/v1/motion/days/${date}`, { method: 'PUT', body: JSON.stringify({ steps }) });
}

/** Uploads one night's sleep (`date` = the morning it ended). Replaces any earlier upload. */
export function uploadSleepDay(date: string, minutesAsleep: number): Promise<void> {
  return request(`/v1/sleep/days/${date}`, { method: 'PUT', body: JSON.stringify({ minutesAsleep }) });
}

export function getActivityReport(range: TimeRange): Promise<ActivityReport> {
  return request(`/v1/activity?range=${range}`);
}

export function getInsightsReport(range: TimeRange): Promise<InsightsReport> {
  return request(`/v1/insights?range=${range}`);
}

export function getRecentCheckIns(limit = 5): Promise<CheckIn[]> {
  return request(`/v1/check-ins?limit=${limit}`);
}

export function createCheckIn(payload: CheckInCreate): Promise<CheckIn> {
  return request('/v1/check-ins', { method: 'POST', body: JSON.stringify(payload) });
}

export function getDataSources(): Promise<DataSource[]> {
  return request('/v1/data-sources');
}

/** Reports whether this phone can provide a signal and the user has allowed it. */
export function setDataSourceStatus(id: DataSourceId, status: DataSourceStatus): Promise<DataSource> {
  return request(`/v1/data-sources/${id}`, { method: 'PUT', body: JSON.stringify({ status }) });
}

/** Reads Screen Time screenshots with AI. Nothing is saved; review, then saveScreenTimeDay. */
export function readScreenTime(images: ScreenshotImage[]): Promise<ScreenTimeReading> {
  return request('/v1/screen-time/read', { method: 'POST', body: JSON.stringify({ images }) });
}

/** Saves a reviewed Screen Time day (`date` is YYYY-MM-DD), replacing that day's usage. */
export function saveScreenTimeDay(date: string, day: ScreenTimeDay): Promise<void> {
  return request(`/v1/screen-time/days/${date}`, { method: 'PUT', body: JSON.stringify(day) });
}

/** Creates the key for Shortcuts automations. A new key replaces the old one. */
export function createAutomationKey(): Promise<{ key: string }> {
  return request('/v1/automation-key', { method: 'POST' });
}
