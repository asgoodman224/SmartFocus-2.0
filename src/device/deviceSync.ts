import { api } from '@/services';
import type { DataSourceId, DataSourceStatus } from '@/types/models';

import { isHealthConnected } from './healthConnection';
import { healthKitSupported, readHealthSleep, readHealthSteps } from './healthkit';
import { getMotionStatus, readDailySteps } from './motion';
import { syncScreenTime } from './screenTime';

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
  // Apple Health (in the SmartFocus build) gives 30 days of steps and sleep;
  // otherwise steps come from the motion sensor (7 days, no sleep).
  const health = await isHealthConnected();
  const motion: DataSourceStatus = health ? 'connected' : await getMotionStatus();
  const sleep: DataSourceStatus = health ? 'connected' : healthKitSupported ? 'notConnected' : 'unavailable';
  // App usage comes from Screen Time and Shortcuts, which the API marks as
  // connected when usage arrives.
  const statuses: Partial<Record<DataSourceId, DataSourceStatus>> = { motion, sleep };
  await Promise.all(
    Object.entries(statuses).map(([id, status]) => api.setDataSourceStatus(id as DataSourceId, status)),
  );

  // Screen Time posts its own milestones; this re-sends any that didn't arrive.
  const screenTime = syncScreenTime().catch(() => {});

  if (health) {
    const [steps, nights] = await Promise.all([readHealthSteps(), readHealthSleep()]);
    await Promise.all([
      ...steps.map(({ date, steps: count }) => api.uploadStepsDay(date, count)),
      ...nights.map(({ date, minutesAsleep }) => api.uploadSleepDay(date, minutesAsleep)),
    ]);
  } else if (motion === 'connected') {
    const days = await readDailySteps();
    await Promise.all(days.map(({ date, steps }) => api.uploadStepsDay(date, steps)));
  }
  await screenTime;
}
