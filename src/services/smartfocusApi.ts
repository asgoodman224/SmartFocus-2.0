import type {
  Account,
  AccountUpdate,
  ActivityReport,
  AuthResponse,
  CheckIn,
  CheckInCreate,
  Credentials,
  DailyHealthPoint,
  DailySummary,
  DailyUsagePoint,
  DataSource,
  DataSourceId,
  DataSourceStatus,
  DeviceReport,
  HealthDayUpload,
  InsightsReport,
  ScreenTimeMilestone,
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

/** Steps and sleep per day for the last `days` days, oldest first. */
export function getDailyHealth(days = 7): Promise<DailyHealthPoint[]> {
  return request(`/v1/health/daily?days=${days}`);
}

/** Uploads one local day's steps and sleep (`date` is YYYY-MM-DD). Replaces any earlier upload. */
export function uploadHealthDay(date: string, day: HealthDayUpload): Promise<void> {
  return request(`/v1/health/days/${date}`, { method: 'PUT', body: JSON.stringify(day) });
}

/** Reports this phone (model, iOS and app version), which also records the sync time. */
export function reportDevice(device: DeviceReport): Promise<void> {
  return request('/v1/me/device', { method: 'PUT', body: JSON.stringify(device) });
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

/** Sends a Screen Time milestone. The API keeps the highest minutes per group and day. */
export function sendScreenTimeUsage(milestone: ScreenTimeMilestone): Promise<void> {
  return request('/v1/screen-time/usage', { method: 'POST', body: JSON.stringify(milestone) });
}

/** Creates the key the Screen Time monitor signs its posts with. A new key replaces the old one. */
export function createScreenTimeKey(): Promise<{ key: string }> {
  return request('/v1/screen-time/key', { method: 'POST' });
}
