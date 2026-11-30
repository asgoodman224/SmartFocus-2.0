import { useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';

import { AppText, Button } from '@/components/ui';
import { getSelection, SCREEN_TIME_GROUPS, selectionView } from '@/device/screenTime';
import { useStyles, type Theme } from '@/theme';
import type { ScreenTimeGroup } from '@/types/models';

/** Apple's app picker in a sheet, with Save and Cancel. */
export function AppPicker({
  group,
  hint,
  onCancel,
  onSave,
  onStop,
}: {
  group: ScreenTimeGroup;
  /** Shown above the picker; defaults to the group's hint. */
  hint?: string;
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
          {hint ?? meta.hint}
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
    sheet: { flex: 1, backgroundColor: theme.colors.background },
    sheetHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: theme.spacing.md,
      paddingTop: theme.spacing.md,
    },
    sheetHint: {
      paddingHorizontal: theme.spacing.lg,
      paddingVertical: theme.spacing.sm,
    },
    picker: { flex: 1 },
    pickerFallback: {
      ...StyleSheet.absoluteFill,
      alignItems: 'center',
      justifyContent: 'center',
      padding: theme.spacing.xl,
    },
    center: { textAlign: 'center' },
    stop: { margin: theme.spacing.lg },
  });
