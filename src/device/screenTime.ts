import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { api } from '@/services';
import { API_BASE_URL } from '@/services/config';
import type { DataSourceStatus, ScreenTimeGroup } from '@/types/models';

import { localDateString, startOfLocalDay } from './dates';

type DeviceActivityModule = typeof import('react-native-device-activity');

/**
 * Real Screen Time through Apple's Screen Time API (Family Controls and
 * Device Activity).
 *
 * Apple never gives apps the raw minutes. Instead, a monitor extension that
 * iOS runs in the background is told each time a group of apps passes a
 * usage milestone (15 min, 30 min, ...). For every milestone the extension
 * posts `{group, minutes}` to the API, and the library records when it
 * happened, so the app re-sends recorded milestones each time it opens in
 * case a post didn't get through. Minutes are therefore accurate to the
 * milestone step: 15 minutes up to 4 hours, then 30, then 60.
 */

/** Groups the user can track, in display order. `total` is meant to be every app. */
export const SCREEN_TIME_GROUPS: { id: ScreenTimeGroup; title: string; hint: string }[] = [
  { id: 'total', title: 'All apps', hint: 'Choose "All Apps & Categories" for your total screen time.' },
  { id: 'social', title: 'Social apps', hint: 'For example Instagram, TikTok, Snapchat.' },
  { id: 'entertainment', title: 'Entertainment apps', hint: 'For example YouTube, Netflix, games.' },
  { id: 'communication', title: 'Messaging apps', hint: 'For example Messages, WhatsApp, Discord.' },
  { id: 'productivity', title: 'Productivity apps', hint: 'For example Notes, Docs, Canvas.' },
];

/** Usage milestones in minutes: every 15 to 4 h, every 30 to 8 h, then hourly to 12 h. */
const MILESTONES = [
  ...Array.from({ length: 16 }, (_, i) => (i + 1) * 15),
  ...Array.from({ length: 8 }, (_, i) => 240 + (i + 1) * 30),
  ...Array.from({ length: 4 }, (_, i) => 480 + (i + 1) * 60),
];
/** How many days back recorded milestones are re-sent. */
const RESEND_DAYS = 7;

const KEY_STORAGE = 'smartfocus.screenTimeKey';
/** The API address the monitor was set up with, to re-point it if that changes. */
const URL_STORAGE = 'smartfocus.screenTimeApiUrl';

// Activity and selection names can't contain "_": the library splits stored event keys on it.
const activityName = (group: ScreenTimeGroup) => `smartfocus-${group}`;
const selectionId = (group: ScreenTimeGroup) => `smartfocus-${group}`;
const eventName = (minutes: number) => `m${minutes}`;

/**
 * The Screen Time API needs native code that Expo Go doesn't include, so it's
 * only available in the SmartFocus development or App Store build on an iPhone.
 */
export const screenTimeSupported =
  Platform.OS === 'ios' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

let module: DeviceActivityModule | null | undefined;

/** The Device Activity module, loaded on first use so Expo Go never touches it. */
function deviceActivity(): DeviceActivityModule | null {
  if (module !== undefined) return module;
  if (!screenTimeSupported) return (module = null);
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const loaded = require('react-native-device-activity') as DeviceActivityModule;
    // A build made before the library was added has no native side.
    module = loaded.isAvailable() ? loaded : null;
  } catch {
    module = null;
  }
  return module;
}

/** The library's app picker view, or null where Screen Time isn't available. */
export function selectionView(): DeviceActivityModule['DeviceActivitySelectionView'] | null {
  return deviceActivity()?.DeviceActivitySelectionView ?? null;
}

export function isScreenTimeAvailable(): boolean {
  return deviceActivity() !== null;
}

export type ScreenTimeAccess = 'approved' | 'denied' | 'notDetermined' | 'unavailable';

export function getScreenTimeAccess(): ScreenTimeAccess {
  const da = deviceActivity();
  if (!da) return 'unavailable';
  const status = da.getAuthorizationStatus();
  if (status === da.AuthorizationStatus.approved) return 'approved';
  if (status === da.AuthorizationStatus.denied) return 'denied';
  return 'notDetermined';
}

/** Shows iOS's Screen Time permission prompt (Face ID / passcode) and returns the result. */
export async function requestScreenTimeAccess(): Promise<ScreenTimeAccess> {
  const da = deviceActivity();
  if (!da) return 'unavailable';
  await da.requestAuthorization('individual');
  // The status can lag behind the user's answer for a moment.
  await da.pollAuthorizationStatus({});
  return getScreenTimeAccess();
}

/** The apps the user picked for a group (an opaque token), or null. */
export function getSelection(group: ScreenTimeGroup): string | null {
  return deviceActivity()?.getFamilyActivitySelectionId(selectionId(group)) ?? null;
}

/** How many apps, categories and websites a selection holds, for display. */
export function describeSelection(selection: string): string {
  const meta = deviceActivity()?.activitySelectionMetadata({ activitySelectionToken: selection });
  if (!meta) return 'Apps chosen';
  const parts = [
    meta.categoryCount && `${meta.categoryCount} ${meta.categoryCount === 1 ? 'category' : 'categories'}`,
    meta.applicationCount && `${meta.applicationCount} ${meta.applicationCount === 1 ? 'app' : 'apps'}`,
    meta.webDomainCount && `${meta.webDomainCount} ${meta.webDomainCount === 1 ? 'website' : 'websites'}`,
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : 'Nothing chosen';
}

/**
 * App usage status for the API: connected while Screen Time is allowed and
 * tracking, notConnected otherwise (including when access was turned off in
 * iOS Settings), or null where this build has no Screen Time.
 */
export function screenTimeStatus(): DataSourceStatus | null {
  if (!deviceActivity()) return null;
  return getScreenTimeAccess() === 'approved' && trackedGroups().length > 0 ? 'connected' : 'notConnected';
}

export function isTracking(group: ScreenTimeGroup): boolean {
  return deviceActivity()?.getActivities().includes(activityName(group)) ?? false;
}

function trackedGroups(): ScreenTimeGroup[] {
  return SCREEN_TIME_GROUPS.map((g) => g.id).filter(isTracking);
}

/** The key the monitor extension signs its posts with; created on first use. */
async function screenTimeKey(): Promise<string> {
  const saved = await SecureStore.getItemAsync(KEY_STORAGE).catch(() => null);
  if (saved) return saved;
  const { key } = await api.createScreenTimeKey();
  await SecureStore.setItemAsync(KEY_STORAGE, key);
  return key;
}

/** Starts (or restarts) daily monitoring of `group` with the apps in `selection`. */
async function monitor(da: DeviceActivityModule, group: ScreenTimeGroup, selection: string, key: string) {
  const name = activityName(group);
  const url = `${API_BASE_URL}/v1/screen-time/usage`;
  for (const minutes of MILESTONES) {
    da.configureActions({
      activityName: name,
      callbackName: 'eventDidReachThreshold',
      eventName: eventName(minutes),
      actions: [
        {
          type: 'sendHttpRequest',
          url,
          // The native side reads `httpMethod`. The key also goes in the body,
          // because the native side can drop headers on a fresh request.
          options: {
            httpMethod: 'POST',
            headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
            body: { group, minutes, key },
          } as never,
        },
      ],
    });
  }
  await da.startMonitoring(
    name,
    { intervalStart: { hour: 0, minute: 0, second: 0 }, intervalEnd: { hour: 23, minute: 59, second: 59 }, repeats: true },
    MILESTONES.map((minutes) => ({
      eventName: eventName(minutes),
      familyActivitySelection: selection,
      threshold: { hour: Math.floor(minutes / 60), minute: minutes % 60 },
      // Count today's usage from midnight, not from when tracking started.
      includesPastActivity: true,
    })),
  );
}

/** Saves the apps for `group` and starts tracking them. */
export async function trackGroup(group: ScreenTimeGroup, selection: string): Promise<void> {
  const da = deviceActivity();
  if (!da) throw new Error('Screen Time is not available in this build.');
  da.setFamilyActivitySelectionId({ id: selectionId(group), familyActivitySelection: selection });
  await monitor(da, group, selection, await screenTimeKey());
  await SecureStore.setItemAsync(URL_STORAGE, API_BASE_URL);
}

export function stopTrackingGroup(group: ScreenTimeGroup): void {
  const da = deviceActivity();
  if (!da) return;
  da.stopMonitoring([activityName(group)]);
  da.cleanUpAfterActivity(activityName(group));
}

/**
 * Stops all tracking and forgets the key, so another account signing in on
 * this phone never receives this account's usage. App choices are kept.
 */
export async function stopAllScreenTime(): Promise<void> {
  if (deviceActivity()) trackedGroups().forEach(stopTrackingGroup);
  await SecureStore.deleteItemAsync(KEY_STORAGE).catch(() => {});
}

/** The highest milestone each group reached on each recent day, from the library's record. */
function recordedMilestones(da: DeviceActivityModule, now = new Date()) {
  const oldest = startOfLocalDay(RESEND_DAYS, now).getTime();
  const best = new Map<string, { group: ScreenTimeGroup; minutes: number; date: string }>();
  for (const event of da.getEvents()) {
    if (event.callbackName !== 'eventDidReachThreshold') continue;
    const group = SCREEN_TIME_GROUPS.find((g) => activityName(g.id) === event.activityName)?.id;
    const minutes = Number(/^m(\d+)$/.exec(event.eventName ?? '')?.[1]);
    if (!group || !minutes || event.lastCalledAt.getTime() < oldest) continue;
    const date = localDateString(event.lastCalledAt);
    const id = `${date}|${group}`;
    if ((best.get(id)?.minutes ?? 0) < minutes) best.set(id, { group, minutes, date });
  }
  return [...best.values()];
}

/**
 * Part of every device sync: re-points the monitor if the API address
 * changed, then re-sends recorded milestones (the API keeps the highest).
 */
export async function syncScreenTime(): Promise<void> {
  const da = deviceActivity();
  if (!da || getScreenTimeAccess() !== 'approved') return;
  const groups = trackedGroups();
  if (groups.length === 0) return;

  const savedUrl = await SecureStore.getItemAsync(URL_STORAGE).catch(() => null);
  const savedKey = await SecureStore.getItemAsync(KEY_STORAGE).catch(() => null);
  if (savedUrl !== API_BASE_URL || !savedKey) {
    const key = await screenTimeKey();
    for (const group of groups) {
      const selection = getSelection(group);
      if (selection) await monitor(da, group, selection, key);
    }
    await SecureStore.setItemAsync(URL_STORAGE, API_BASE_URL);
  }

  await Promise.all(recordedMilestones(da).map((milestone) => api.sendScreenTimeUsage(milestone)));
}
