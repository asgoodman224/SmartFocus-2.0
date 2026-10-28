import { Pedometer } from 'expo-sensors';
import { Platform } from 'react-native';

import type { DataSourceStatus } from '@/types/models';

import { localDateString, startOfLocalDay } from './dates';

/** iOS keeps 7 days of step history; older requests return nothing. */
export const STEP_HISTORY_DAYS = 7;

/**
 * Steps come from the iPhone's motion coprocessor (Core Motion). Only iOS can
 * read past step counts; Android only reports steps while the app is open,
 * so it's treated as unavailable until Health Connect is added.
 */
const isSupportedPlatform = Platform.OS === 'ios';

export async function getMotionStatus(): Promise<DataSourceStatus> {
  if (!isSupportedPlatform || !(await Pedometer.isAvailableAsync())) return 'unavailable';
  const { granted } = await Pedometer.getPermissionsAsync();
  return granted ? 'connected' : 'notConnected';
}

export interface MotionAccessResult {
  status: DataSourceStatus;
  /** False when iOS won't show the prompt again; the user must use the Settings app. */
  canAskAgain: boolean;
}

/** Shows the iOS "Motion & Fitness" permission prompt (only the first time). */
export async function requestMotionAccess(): Promise<MotionAccessResult> {
  if (!isSupportedPlatform || !(await Pedometer.isAvailableAsync())) {
    return { status: 'unavailable', canAskAgain: false };
  }
  const { granted, canAskAgain } = await Pedometer.requestPermissionsAsync();
  return { status: granted ? 'connected' : 'notConnected', canAskAgain };
}

/** Steps for each of the last `days` local days, oldest first. Today counts up to now. */
export async function readDailySteps(days = STEP_HISTORY_DAYS): Promise<{ date: string; steps: number }[]> {
  const now = new Date();
  const results = [];
  for (let daysAgo = days - 1; daysAgo >= 0; daysAgo--) {
    const start = startOfLocalDay(daysAgo, now);
    const end = daysAgo === 0 ? now : startOfLocalDay(daysAgo - 1, now);
    const { steps } = await Pedometer.getStepCountAsync(start, end);
    results.push({ date: localDateString(start), steps });
  }
  return results;
}
