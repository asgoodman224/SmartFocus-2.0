import Constants from 'expo-constants';
import { useEffect, useState } from 'react';
import { Alert, Linking, Platform } from 'react-native';

import {
  AsyncContent,
  ListGroup,
  ListRow,
  Screen,
  ScreenHeader,
  Section,
  SegmentedControl,
  Tag,
  Toggle,
  type IconName,
  type SegmentOption,
} from '@/components/ui';
import { useAppLock } from '@/auth/AppLockProvider';
import { useAuth } from '@/auth/AuthProvider';
import { onDeviceDataSynced, syncDeviceData } from '@/device/deviceSync';
import { exportMyData, exportSupported } from '@/device/exportData';
import { connectHealth } from '@/device/healthConnection';
import { healthKitSupported } from '@/device/healthkit';
import { requestMotionAccess } from '@/device/motion';
import {
  getReminderState,
  remindersSupported,
  setReminder,
  type ReminderId,
  type ReminderState,
} from '@/device/reminders';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/services';
import { API_BASE_URL } from '@/services/config';
import { useThemePreference, type ThemePreference, type Tone } from '@/theme';
import type { DataSource, DataSourceStatus } from '@/types/models';

const APPEARANCE_OPTIONS: SegmentOption<ThemePreference>[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const DATA_SOURCE_ICONS: Record<DataSource['id'], IconName> = {
  appUsage: 'phone-portrait-outline',
  notifications: 'notifications-outline',
  motion: 'walk-outline',
  sleep: 'moon-outline',
};

const STATUS_TAGS: Record<DataSourceStatus, { label: string; tone: Tone }> = {
  connected: { label: 'On', tone: 'success' },
  notConnected: { label: 'Off', tone: 'neutral' },
  unavailable: { label: 'Unavailable', tone: 'neutral' },
};

// TODO: replace this alert once the API can delete an account's data.
function showNotAvailableYet(feature: string) {
  Alert.alert(feature, 'This is not available yet.');
}

/** For permissions iOS won't ask about again: only the Settings app can change them. */
function showOpenSettings(title: string, message: string) {
  Alert.alert(title, message, [
    { text: 'Not now', style: 'cancel' },
    { text: 'Open Settings', onPress: () => void Linking.openSettings() },
  ]);
}

/** Apple Health covers steps and sleep; it needs the SmartFocus build, not Expo Go. */
async function connectAppleHealth(onConnected: () => void) {
  if (!(await connectHealth())) {
    Alert.alert('Apple Health unavailable', "This iPhone doesn't have Apple Health data available.");
    return;
  }
  await syncDeviceData().catch(() => {});
  onConnected();
}

function canConnect(source: DataSource): boolean {
  if (Platform.OS !== 'ios' || source.status === 'connected') return false;
  if (source.id === 'sleep') return healthKitSupported;
  return source.id === 'motion' && (healthKitSupported || source.status === 'notConnected');
}

async function connectMotion(onConnected: () => void) {
  const { status, canAskAgain } = await requestMotionAccess();
  if (status === 'connected') {
    await syncDeviceData().catch(() => {});
    onConnected();
  } else if (status === 'notConnected' && !canAskAgain) {
    showOpenSettings(
      'Allow Motion & Fitness',
      'To count your steps, turn on Motion & Fitness for Expo Go / SmartFocus in Settings.',
    );
  }
}

function confirmDeleteData() {
  Alert.alert(
    'Delete all data?',
    'This permanently removes your usage history, check-ins and insights. It cannot be undone.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => showNotAvailableYet('Delete data') },
    ],
  );
}

function confirmSignOut(signOut: () => Promise<void>) {
  // Alert has no buttons on web, so sign out directly there.
  if (Platform.OS === 'web') return void signOut();
  Alert.alert('Sign out?', undefined, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
  ]);
}

export default function SettingsScreen() {
  const { preference, setPreference } = useThemePreference();
  const { account, signOut, updateAccount } = useAuth();
  const [isSavingEmail, setIsSavingEmail] = useState(false);
  const appLock = useAppLock();
  const dataSources = useAsync(() => api.getDataSources());
  const { revalidate: revalidateSources } = dataSources;
  const [reminders, setReminders] = useState<ReminderState>({ dailyCheckIn: false, weeklySummary: false });
  const [isExporting, setIsExporting] = useState(false);

  // Statuses change when the phone syncs (e.g. after allowing Motion & Fitness).
  useEffect(() => onDeviceDataSynced(revalidateSources), [revalidateSources]);

  useEffect(() => {
    if (remindersSupported) void getReminderState().then(setReminders).catch(() => {});
  }, []);

  async function toggleReminder(id: ReminderId, enabled: boolean) {
    setReminders((current) => ({ ...current, [id]: enabled }));
    const result = await setReminder(id, enabled).catch(() => 'failed' as const);
    if (result === 'enabled' || result === 'disabled') return;
    setReminders((current) => ({ ...current, [id]: !enabled }));
    if (result === 'denied') {
      showOpenSettings('Allow notifications', 'To get reminders, turn on notifications for SmartFocus in Settings.');
    }
  }

  async function toggleEmailReminder(enabled: boolean) {
    setIsSavingEmail(true);
    try {
      await updateAccount({ emailReminders: enabled });
    } catch (caught) {
      Alert.alert('Could not save', caught instanceof Error ? caught.message : 'Please try again.');
    } finally {
      setIsSavingEmail(false);
    }
  }

  async function handleExport() {
    setIsExporting(true);
    try {
      await exportMyData();
    } catch (caught) {
      Alert.alert('Export failed', caught instanceof Error ? caught.message : 'Please try again.');
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <Screen onRefresh={dataSources.refresh} refreshing={dataSources.isRefreshing}>
      <ScreenHeader title="Settings" />

      <Section title="Account">
        <ListGroup>
          <ListRow icon="person-circle-outline" title={account?.email ?? 'Signed in'} subtitle={account?.timezone} />
          <ListRow
            icon="log-out-outline"
            title="Sign out"
            destructive
            onPress={() => confirmSignOut(signOut)}
          />
        </ListGroup>
      </Section>

      <Section title="Appearance">
        <SegmentedControl
          options={APPEARANCE_OPTIONS}
          value={preference}
          onChange={setPreference}
          accessibilityLabel="Appearance"
        />
      </Section>

      <Section
        title="Data sources"
        description={
          Platform.OS === 'ios'
            ? 'SmartFocus only reads the signals you turn on. App usage comes from Screen Time imports and Shortcuts (Activity tab).'
            : 'SmartFocus only reads the signals you turn on.'
        }
      >
        <AsyncContent state={dataSources}>
          {(sources) => (
            <ListGroup>
              {sources.map((source) => (
                <ListRow
                  key={source.id}
                  icon={DATA_SOURCE_ICONS[source.id]}
                  title={source.label}
                  subtitle={source.description}
                  trailing={<Tag {...STATUS_TAGS[source.status]} />}
                  onPress={
                    canConnect(source)
                      ? () =>
                          void (healthKitSupported
                            ? connectAppleHealth(revalidateSources)
                            : connectMotion(revalidateSources))
                      : undefined
                  }
                  showChevron={canConnect(source)}
                />
              ))}
            </ListGroup>
          )}
        </AsyncContent>
      </Section>

      <Section title="Notifications">
        <ListGroup>
          <ListRow
            icon="mail-outline"
            title="Email reminder"
            subtitle={`8:00 PM if you haven't checked in${account ? `, to ${account.email}` : ''}`}
            trailing={
              <Toggle
                value={account?.emailReminders ?? false}
                onValueChange={(on) => void toggleEmailReminder(on)}
                disabled={!account || isSavingEmail}
                accessibilityLabel="Daily email reminder"
              />
            }
          />
          <ListRow
            icon="alarm-outline"
            title="Phone reminder"
            subtitle="Every day at 8:00 PM"
            trailing={
              <Toggle
                value={reminders.dailyCheckIn}
                onValueChange={(on) => void toggleReminder('dailyCheckIn', on)}
                disabled={!remindersSupported}
                accessibilityLabel="Phone reminder"
              />
            }
          />
          <ListRow
            icon="calendar-outline"
            title="Weekly summary"
            subtitle="Sundays at 9:00 AM"
            trailing={
              <Toggle
                value={reminders.weeklySummary}
                onValueChange={(on) => void toggleReminder('weeklySummary', on)}
                disabled={!remindersSupported}
                accessibilityLabel="Weekly summary"
              />
            }
          />
        </ListGroup>
      </Section>

      <Section title="Privacy">
        <ListGroup>
          {appLock.support && (
            <ListRow
              icon="finger-print-outline"
              title={`Require ${appLock.support.label}`}
              subtitle={
                appLock.support.available
                  ? 'When opening SmartFocus'
                  : `Set up ${appLock.support.label} or a passcode in Settings first`
              }
              trailing={
                <Toggle
                  value={appLock.enabled}
                  onValueChange={(on) => void appLock.setEnabled(on)}
                  disabled={!appLock.support.available}
                  accessibilityLabel={`Require ${appLock.support.label}`}
                />
              }
            />
          )}
          <ListRow
            icon="download-outline"
            title={isExporting ? 'Preparing export…' : 'Export my data'}
            subtitle={exportSupported ? undefined : 'Available in the iPhone and Android app'}
            showChevron={exportSupported}
            onPress={exportSupported && !isExporting ? () => void handleExport() : undefined}
          />
          <ListRow icon="trash-outline" title="Delete my data" destructive onPress={confirmDeleteData} />
        </ListGroup>
      </Section>

      <Section title="About">
        <ListGroup inset="text">
          <ListRow title="Version" value={Constants.expoConfig?.version ?? '–'} />
          <ListRow title="Server" value={API_BASE_URL.replace(/^https?:\/\//, '')} />
        </ListGroup>
      </Section>
    </Screen>
  );
}
