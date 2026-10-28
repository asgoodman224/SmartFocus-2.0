import { Platform } from 'react-native';

import { api } from '@/services';
import type { DataSourceId, DataSourceStatus } from '@/types/models';

import { getMotionStatus, readDailySteps } from './motion';

type Listener = () => void;
const listeners = new Set<Listener>();
let inFlight: Promise<void> | null = null;

/**
 * Tells the API what this phone can provide, then uploads recent steps.
 * Runs at launch and whenever the app returns to the foreground. Concurrent
 * calls share one run.
 */
export function syncDeviceData(): Promise<void> {
  inFlight ??= run().finally(() => {
    inFlight = null;
    listeners.forEach((listener) => listener());
  });
  return inFlight;
}

/** Called after each sync, so screens can reload data that may have changed. */
export function onDeviceDataSynced(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function run() {
  const motion = await getMotionStatus();
  const statuses: Partial<Record<DataSourceId, DataSourceStatus>> = { motion };
  if (Platform.OS === 'ios') {
    // iOS gives apps no access to other apps' usage, pickups or notifications.
    statuses.appUsage = 'unavailable';
    statuses.notifications = 'unavailable';
  }
  await Promise.all(
    Object.entries(statuses).map(([id, status]) => api.setDataSourceStatus(id as DataSourceId, status)),
  );

  if (motion === 'connected') {
    const days = await readDailySteps();
    await Promise.all(days.map(({ date, steps }) => api.uploadStepsDay(date, steps)));
  }
}
