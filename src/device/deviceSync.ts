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
  // App usage and notifications come from Screen Time imports and Shortcuts,
  // which the API marks as connected when they arrive.
  const statuses: Partial<Record<DataSourceId, DataSourceStatus>> = { motion };
  await Promise.all(
    Object.entries(statuses).map(([id, status]) => api.setDataSourceStatus(id as DataSourceId, status)),
  );

  if (motion === 'connected') {
    const days = await readDailySteps();
    await Promise.all(days.map(({ date, steps }) => api.uploadStepsDay(date, steps)));
  }
}
