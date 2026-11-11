import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, Modal, StyleSheet, View } from 'react-native';

import { AppText, Button, Card, ListGroup, ListRow, Screen, Section } from '@/components/ui';
import { syncDeviceData } from '@/device/deviceSync';
import { haptics } from '@/device/haptics';
import {
  describeSelection,
  getScreenTimeAccess,
  getSelection,
  isTracking,
  requestScreenTimeAccess,
  SCREEN_TIME_GROUPS,
  screenTimeSupported,
  selectionView,
  stopTrackingGroup,
  trackGroup,
  type ScreenTimeAccess,
} from '@/device/screenTime';
import { ApiError } from '@/services';
import { useStyles, type Theme } from '@/theme';
import type { ScreenTimeGroup } from '@/types/models';

/**
 * Sets up real Screen Time through Apple's Screen Time API: the user allows
 * access once, then picks which apps count toward each group.
 */
export default function ScreenTimeSetupScreen() {
  const styles = useStyles(createStyles);
  const router = useRouter();
  const [access, setAccess] = useState<ScreenTimeAccess>(() => getScreenTimeAccess());
  const [isAsking, setIsAsking] = useState(false);
  const [editing, setEditing] = useState<ScreenTimeGroup | null>(null);
  const [error, setError] = useState<string>();
  // Bumped after a change so rows re-read tracking state from the native side.
  const [, setVersion] = useState(0);

  if (access === 'unavailable') {
    return (
      <Screen>
        <Section>
          <Card padding="xl">
            <AppText variant="headline">Needs the SmartFocus app</AppText>
            <AppText variant="callout" tone="secondary" style={styles.paragraph}>
              {screenTimeSupported
                ? 'This build of SmartFocus was made before Screen Time was added. Install a new development build to use it.'
                : 'Real Screen Time uses Apple\'s Screen Time API, which only works in the SmartFocus build on an iPhone, not in Expo Go.'}
            </AppText>
            <AppText variant="callout" tone="secondary" style={styles.paragraph}>
              Until then, Shortcuts can track the apps you choose.
            </AppText>
            <Button
              title="Track apps with Shortcuts"
              icon="flash-outline"
              variant="secondary"
              onPress={() => router.replace('/shortcuts-setup')}
              style={styles.button}
            />
          </Card>
        </Section>
      </Screen>
    );
  }

  async function allow() {
    setIsAsking(true);
    setError(undefined);
    try {
      setAccess(await requestScreenTimeAccess());
    } catch {
      setError('Screen Time access was not allowed. Please try again.');
    } finally {
      setIsAsking(false);
    }
  }

  async function save(group: ScreenTimeGroup, selection: string) {
    setError(undefined);
    try {
      await trackGroup(group, selection);
      haptics.success();
      setEditing(null);
      setVersion((v) => v + 1);
      void syncDeviceData();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not start tracking. Please try again.');
    }
  }

  function stop(group: ScreenTimeGroup) {
    stopTrackingGroup(group);
    setEditing(null);
    setVersion((v) => v + 1);
  }

  return (
    <Screen>
      <Section>
        <Card padding="xl">
          <AppText variant="headline">Real Screen Time</AppText>
          <AppText variant="callout" tone="secondary" style={styles.paragraph}>
            SmartFocus uses Apple's Screen Time API to see how long you spend in the apps you choose. iOS tells
            SmartFocus each time a group passes 15 minutes, 30 minutes and so on, so times are rounded down to
            the last step. Apple doesn't share pickups or notifications with apps.
          </AppText>
        </Card>
      </Section>

      {access !== 'approved' ? (
        <Section title="1. Allow Screen Time access">
          <Card padding="xl">
            <AppText variant="callout" tone="secondary">
              {access === 'denied'
                ? 'Screen Time access is off. Allow it again, or turn it on in Settings → Screen Time → Apps With Screen Time Access.'
                : 'iOS asks you to confirm with Face ID or your passcode. Your usage stays on your phone and your own SmartFocus server.'}
            </AppText>
            <Button title="Allow Screen Time access" icon="hourglass-outline" onPress={allow} loading={isAsking} fullWidth style={styles.button} />
            {access === 'denied' && (
              <Button
                title="Open Settings"
                variant="ghost"
                onPress={() => void Linking.openSettings()}
                fullWidth
                style={styles.button}
              />
            )}
          </Card>
        </Section>
      ) : (
        <Section
          title="Apps to track"
          description="Start with All apps for your total. Tracking keeps running in the background, even when SmartFocus is closed."
        >
          <ListGroup>
            {SCREEN_TIME_GROUPS.map((group) => {
              const selection = getSelection(group.id);
              const tracking = isTracking(group.id);
              return (
                <ListRow
                  key={group.id}
                  icon={tracking ? 'checkmark-circle' : 'add-circle-outline'}
                  iconTone={tracking ? 'success' : 'accent'}
                  title={group.title}
                  subtitle={tracking && selection ? describeSelection(selection) : group.hint}
                  value={tracking ? 'Tracking' : undefined}
                  showChevron
                  onPress={() => setEditing(group.id)}
                />
              );
            })}
          </ListGroup>
        </Section>
      )}

      {error && (
        <Section>
          <AppText variant="footnote" tone="danger">
            {error}
          </AppText>
        </Section>
      )}

      {editing && (
        <AppPicker
          group={editing}
          onCancel={() => setEditing(null)}
          onSave={(selection) => save(editing, selection)}
          onStop={isTracking(editing) ? () => stop(editing) : undefined}
        />
      )}
    </Screen>
  );
}

/** Apple's app picker in a sheet, with Save and Cancel. */
function AppPicker({
  group,
  onCancel,
  onSave,
  onStop,
}: {
  group: ScreenTimeGroup;
  onCancel: () => void;
  onSave: (selection: string) => Promise<void>;
  onStop?: () => void;
}) {
  const styles = useStyles(createStyles);
  const SelectionView = selectionView();
  const meta = SCREEN_TIME_GROUPS.find((g) => g.id === group)!;
  const [selection, setSelection] = useState<string | null>(() => getSelection(group));
  const [isSaving, setIsSaving] = useState(false);

  async function save() {
    if (!selection) return;
    setIsSaving(true);
    try {
      await onSave(selection);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onCancel}>
      <View style={styles.sheet}>
        <View style={styles.sheetHeader}>
          <Button title="Cancel" variant="ghost" size="sm" onPress={onCancel} />
          <AppText variant="bodyStrong">{meta.title}</AppText>
          <Button title="Save" size="sm" onPress={save} loading={isSaving} disabled={!selection} />
        </View>
        <AppText variant="footnote" tone="secondary" style={styles.sheetHint}>
          {meta.hint}
        </AppText>
        <View style={styles.picker}>
          {/* Apple's picker can fail to load; this shows through if it does. */}
          <View style={styles.pickerFallback}>
            <AppText variant="callout" tone="tertiary" style={styles.center}>
              Loading your apps… If this stays empty, tap Cancel and try again.
            </AppText>
          </View>
          {SelectionView && (
            <SelectionView
              style={StyleSheet.absoluteFill}
              familyActivitySelection={selection}
              onSelectionChange={(event) => setSelection(event.nativeEvent.familyActivitySelection)}
            />
          )}
        </View>
        {onStop && (
          <Button title="Stop tracking" variant="destructive" onPress={onStop} fullWidth style={styles.stop} />
        )}
      </View>
    </Modal>
  );
}

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    paragraph: { marginTop: theme.spacing.sm },
    button: { marginTop: theme.spacing.lg },
    sheet: { flex: 1, backgroundColor: theme.colors.background },
    sheetHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: theme.spacing.md,
      paddingTop: theme.spacing.md,
    },
    sheetHint: { paddingHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.sm },
    picker: { flex: 1 },
    pickerFallback: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: theme.spacing.xl },
    center: { textAlign: 'center' },
    stop: { margin: theme.spacing.lg },
  });
