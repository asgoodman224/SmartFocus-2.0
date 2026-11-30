import { connectHealth, isHealthConnected } from './healthConnection';
import { healthKitSupported } from './healthkit';
import { getMotionStatus, requestMotionAccess } from './motion';
import { getReminderState, remindersSupported, setReminder } from './reminders';
import { getScreenTimeAccess, isScreenTimeAvailable, isTracking, requestScreenTimeAccess } from './screenTime';

/**
 * Everything SmartFocus collects for the study, turned on from one button.
 * Apple requires a separate prompt for each kind of data (Apple Health,
 * Screen Time, notifications), so the button runs them back to back; then
 * the user picks "All Apps & Categories" once in Apple's app picker.
 */

export interface DataCollectionStatus {
  /** Steps and sleep from Apple Health (or steps from the motion sensor). */
  health: boolean;
  /** Screen Time is tracking all apps. True where this build has no Screen Time, as there's nothing to do. */
  screenTime: boolean;
  /** Screen Time is allowed but no apps are chosen yet: show Apple's app picker next. */
  needsAppChoice: boolean;
  /** The daily check-in reminder is on. */
  reminder: boolean;
}

export async function getDataCollectionStatus(): Promise<DataCollectionStatus> {
  const health = healthKitSupported ? await isHealthConnected() : (await getMotionStatus()) !== 'notConnected';
  const available = isScreenTimeAvailable();
  const approved = available && getScreenTimeAccess() === 'approved';
  const tracking = approved && isTracking('total');
  const reminder = !remindersSupported || (await getReminderState().catch(() => null))?.dailyCheckIn === true;
  return {
    health,
    screenTime: !available || tracking,
    needsAppChoice: approved && !tracking,
    reminder,
  };
}

export const isDataCollectionOn = (status: DataCollectionStatus) =>
  status.health && status.screenTime && status.reminder;

/**
 * Shows Apple's permission prompts one after another, skipping any already
 * granted. "Don't Allow" on one moves on to the next. Returns the new
 * status; when `needsAppChoice` is true, show the app picker next.
 */
export async function turnOnDataCollection(): Promise<DataCollectionStatus> {
  const before = await getDataCollectionStatus();
  if (!before.health) {
    await (healthKitSupported ? connectHealth() : requestMotionAccess()).catch(() => null);
  }
  if (isScreenTimeAvailable() && getScreenTimeAccess() !== 'approved') {
    await requestScreenTimeAccess().catch(() => null);
  }
  if (!before.reminder) await setReminder('dailyCheckIn', true).catch(() => null);
  return getDataCollectionStatus();
}
