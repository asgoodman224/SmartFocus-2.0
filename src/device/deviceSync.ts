import { api } from '@/services';
import type { DataSourceId, DataSourceStatus, HealthDayUpload } from '@/types/models';

import { uploadPendingCheckIns } from './checkInQueue';
import { reportDevice } from './deviceInfo';
import { isHealthConnected } from './healthConnection';
import { healthKitSupported, readHealthSleep, readHealthSteps } from './healthkit';
import { getMotionStatus, readDailySteps } from './motion';
import { screenTimeStatus, syncScreenTime } from './screenTime';

const NO_HEALTH_DATA: HealthDayUpload = { steps: null, sleepMinutes: null, sleepStart: null, sleepEnd: null };

type Listener = () => void;
const listeners = new Set<Listener>();
let inFlight: Promise<void> | null = null;

/**
 * Reports this phone and what it can provide, then uploads waiting check-ins,
 * recent steps and sleep, and Screen Time. Runs at launch and whenever the
 * app returns to the foreground. Every upload is safe to repeat, so a sync
 * that fails part-way is completed by the next one. Concurrent calls share one run.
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
  // App usage comes from Screen Time; reporting it shows the team when access is turned off.
  const appUsage = screenTimeStatus();
  const statuses: Partial<Record<DataSourceId, DataSourceStatus>> = { motion, sleep, ...(appUsage && { appUsage }) };
  await Promise.all([
    reportDevice().catch(() => {}),
    uploadPendingCheckIns().catch(() => 0),
    ...Object.entries(statuses).map(([id, status]) => api.setDataSourceStatus(id as DataSourceId, status)),
  ]);

  // Screen Time posts its own milestones; this re-sends any that didn't arrive.
  const screenTime = syncScreenTime().catch(() => {});

  // One upload per day with steps and sleep together: an upload replaces the whole day.
  const days = new Map<string, HealthDayUpload>();
  const day = (date: string) => days.get(date) ?? days.set(date, { ...NO_HEALTH_DATA }).get(date)!;
  if (health) {
    const [steps, nights] = await Promise.all([readHealthSteps(), readHealthSleep()]);
    for (const { date, steps: count } of steps) day(date).steps = count;
    for (const { date, minutesAsleep, start, end } of nights) {
      Object.assign(day(date), { sleepMinutes: minutesAsleep, sleepStart: start, sleepEnd: end });
    }
  } else if (motion === 'connected') {
    for (const { date, steps } of await readDailySteps()) day(date).steps = steps;
  }
  await Promise.all([...days].map(([date, upload]) => api.uploadHealthDay(date, upload)));
  await screenTime;
}
