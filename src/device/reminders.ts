import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

/**
 * Local notifications scheduled on the phone (no push server needed). Each
 * reminder uses a fixed identifier, so whether it's scheduled is the setting:
 * nothing else needs to be stored.
 */
const REMINDERS = {
  dailyCheckIn: {
    identifier: 'daily-check-in',
    content: {
      title: 'Time for your check-in',
      body: 'How are you feeling today? It takes 30 seconds.',
      data: { url: '/check-in' },
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: 20, minute: 0 },
  },
  weeklySummary: {
    identifier: 'weekly-summary',
    content: {
      title: 'Your week in focus',
      body: 'See how your phone habits and mood changed this week.',
      data: { url: '/insights' },
    },
    // Weekdays run 1–7 starting on Sunday.
    trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday: 1, hour: 9, minute: 0 },
  },
} satisfies Record<string, Notifications.NotificationRequestInput & { identifier: string }>;

export type ReminderId = keyof typeof REMINDERS;
export type ReminderState = Record<ReminderId, boolean>;

export const remindersSupported = Platform.OS !== 'web';

export async function getReminderState(): Promise<ReminderState> {
  const scheduled = remindersSupported ? await Notifications.getAllScheduledNotificationsAsync() : [];
  const ids = new Set(scheduled.map((request) => request.identifier));
  return {
    dailyCheckIn: ids.has(REMINDERS.dailyCheckIn.identifier),
    weeklySummary: ids.has(REMINDERS.weeklySummary.identifier),
  };
}

export type ReminderResult = 'enabled' | 'disabled' | 'denied';

/** Turns a reminder on (asking for notification permission if needed) or off. */
export async function setReminder(id: ReminderId, enabled: boolean): Promise<ReminderResult> {
  const reminder = REMINDERS[id];
  if (!enabled) {
    await Notifications.cancelScheduledNotificationAsync(reminder.identifier);
    return 'disabled';
  }
  if (!(await ensurePermission())) return 'denied';
  // Scheduling with the same identifier replaces the old one.
  await Notifications.scheduleNotificationAsync(reminder);
  return 'enabled';
}

async function ensurePermission(): Promise<boolean> {
  const isAllowed = (p: Notifications.NotificationPermissionsStatus) =>
    p.granted || p.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;

  const current = await Notifications.getPermissionsAsync();
  if (isAllowed(current)) return true;
  if (!current.canAskAgain) return false;
  return isAllowed(await Notifications.requestPermissionsAsync());
}

/** Show reminders as banners even while the app is open. Call once at startup. */
export function configureNotificationPresentation() {
  if (!remindersSupported) return;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

/**
 * Calls `onOpen` with the screen a tapped reminder points to, including the
 * tap that launched the app. Returns an unsubscribe function.
 */
export function onReminderOpened(onOpen: (url: string) => void): () => void {
  if (!remindersSupported) return () => {};

  const handle = (response: Notifications.NotificationResponse | null) => {
    const url = response?.notification.request.content.data?.url;
    if (typeof url === 'string') onOpen(url);
  };
  void Notifications.getLastNotificationResponseAsync().then((response) => {
    handle(response);
    // So the same tap doesn't navigate again on the next launch.
    void Notifications.clearLastNotificationResponseAsync();
  });
  const subscription = Notifications.addNotificationResponseReceivedListener(handle);
  return () => subscription.remove();
}
