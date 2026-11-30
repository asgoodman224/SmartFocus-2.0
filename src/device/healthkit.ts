import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';

import { localDateString, startOfLocalDay } from './dates';

type HealthKitModule = typeof import('@kingstinct/react-native-healthkit');

const STEPS = 'HKQuantityTypeIdentifierStepCount';
const SLEEP = 'HKCategoryTypeIdentifierSleepAnalysis';
/** Sleep-analysis values that mean asleep (unspecified, core, deep, REM); not in bed or awake. */
const ASLEEP_VALUES = new Set([1, 3, 4, 5]);

/** How far back to read Apple Health on each sync. */
export const HEALTH_HISTORY_DAYS = 30;

/**
 * Apple Health needs native code that Expo Go doesn't include, so it's only
 * available in the SmartFocus development or App Store build on an iPhone.
 */
export const healthKitSupported =
  Platform.OS === 'ios' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

let module: HealthKitModule | null | undefined;

/** The HealthKit module, loaded on first use so Expo Go never touches it. */
function healthKit(): HealthKitModule | null {
  if (module !== undefined) return module;
  if (!healthKitSupported) return (module = null);
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    module = require('@kingstinct/react-native-healthkit') as HealthKitModule;
  } catch {
    module = null;
  }
  return module;
}

export function isHealthAvailable(): boolean {
  const hk = healthKit();
  return Boolean(hk?.isHealthDataAvailable());
}

/**
 * Shows the Apple Health permission sheet (only the first time; after that
 * iOS remembers the answer). Returns false if Health isn't available.
 *
 * iOS never tells apps whether reading was denied: a denied type just returns
 * no data. So "asked" is the most we can know.
 */
export async function requestHealthAccess(): Promise<boolean> {
  const hk = healthKit();
  if (!hk || !hk.isHealthDataAvailable()) return false;
  await hk.requestAuthorization({ toRead: [STEPS, SLEEP] });
  return true;
}

/** Steps per local day, oldest first, for the last `days` days (today counts up to now). */
export async function readHealthSteps(days = HEALTH_HISTORY_DAYS): Promise<{ date: string; steps: number }[]> {
  const hk = healthKit();
  if (!hk) return [];
  const start = startOfLocalDay(days - 1);
  const results = await hk.queryStatisticsCollectionForQuantity(STEPS, ['cumulativeSum'], start, { day: 1 }, {
    filter: { date: { startDate: start, endDate: new Date() } },
    unit: 'count',
  });
  return results
    .filter((r) => r.startDate && r.sumQuantity)
    .map((r) => ({ date: localDateString(r.startDate!), steps: Math.round(r.sumQuantity!.quantity) }));
}

/**
 * Minutes asleep per night for the last `days` nights, keyed by the local
 * date the night ended (the morning). Overlapping samples from iPhone and
 * Apple Watch are merged so time isn't counted twice.
 */
export async function readHealthSleep(days = HEALTH_HISTORY_DAYS): Promise<
  { date: string; minutesAsleep: number; start: string; end: string }[]
> {
  const hk = healthKit();
  if (!hk) return [];
  // Start the evening before the first morning, so that night is complete.
  const start = new Date(startOfLocalDay(days).getTime() + 18 * 3600e3);
  const samples = await hk.queryCategorySamples(SLEEP, {
    limit: 0,
    ascending: true,
    filter: { date: { startDate: start, endDate: new Date() } },
  });

  const intervalsByNight = new Map<string, [number, number][]>();
  for (const sample of samples) {
    if (!ASLEEP_VALUES.has(Number(sample.value))) continue;
    const begin = new Date(sample.startDate).getTime();
    const end = new Date(sample.endDate).getTime();
    // A night belongs to the morning it ends: sleep ending after 6 PM counts toward the next day.
    const endDate = new Date(end);
    const night = endDate.getHours() >= 18 ? localDateString(new Date(end + 12 * 3600e3)) : localDateString(endDate);
    if (!intervalsByNight.has(night)) intervalsByNight.set(night, []);
    intervalsByNight.get(night)!.push([begin, end]);
  }

  return [...intervalsByNight]
    .map(([date, intervals]) => {
      intervals.sort((a, b) => a[0] - b[0]);
      let total = 0;
      let [curStart, curEnd] = intervals[0];
      for (const [begin, end] of intervals.slice(1)) {
        if (begin <= curEnd) curEnd = Math.max(curEnd, end);
        else {
          total += curEnd - curStart;
          [curStart, curEnd] = [begin, end];
        }
      }
      total += curEnd - curStart;
      return {
        date,
        minutesAsleep: Math.min(1440, Math.round(total / 60000)),
        // Bedtime and wake time: the night's first and last asleep moments.
        start: new Date(intervals[0][0]).toISOString(),
        end: new Date(Math.max(...intervals.map(([, end]) => end))).toISOString(),
      };
    })
    .filter((night) => night.date <= localDateString(new Date()))
    .sort((a, b) => a.date.localeCompare(b.date));
}
