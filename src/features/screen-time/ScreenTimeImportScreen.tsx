import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { CATEGORY_META } from '@/constants/categories';
import { AppText, Button, Card, Divider, Screen, Section, TextField, Touchable } from '@/components/ui';
import { localDateString, startOfLocalDay } from '@/device/dates';
import { haptics } from '@/device/haptics';
import { api, ApiError } from '@/services';
import { useStyles, useTheme, type Theme } from '@/theme';
import type { ScreenTimeReading, UsageCategory } from '@/types/models';

import { MAX_SCREENSHOTS, pickScreenshots } from './prepareScreenshots';

type Stage = 'pick' | 'reading' | 'review';

interface DraftApp {
  name: string;
  minutes: string;
  category: UsageCategory;
}

interface Draft {
  date: string;
  totalMinutes: string;
  pickups: string;
  notifications: string;
  apps: DraftApp[];
  notes: string[];
}

const toText = (value: number | null) => (value === null ? '' : String(value));
/** Whole number from a text field; '' → null, anything else invalid → undefined. */
function parseCount(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  return /^\d+$/.test(trimmed) ? Number(trimmed) : undefined;
}

function draftFrom(reading: ScreenTimeReading): Draft {
  return {
    date: reading.date ?? localDateString(new Date()),
    totalMinutes: toText(reading.totalMinutes),
    pickups: toText(reading.pickups),
    notifications: toText(reading.notifications),
    apps: reading.apps.map((app) => ({ name: app.name, minutes: String(app.minutes), category: app.category })),
    notes: reading.notes,
  };
}

function shiftDate(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return localDateString(new Date(y, m - 1, d + days));
}

function dateLabel(date: string): string {
  const today = localDateString(new Date());
  if (date === today) return 'Today';
  if (date === localDateString(startOfLocalDay(1))) return 'Yesterday';
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}

/**
 * Import a day of real Screen Time from screenshots: the AI reads them, the
 * user checks and corrects the numbers, then they're saved.
 */
export default function ScreenTimeImportScreen() {
  const router = useRouter();
  const styles = useStyles(createStyles);
  const { colors } = useTheme();
  const [stage, setStage] = useState<Stage>('pick');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string>();
  const [isSaving, setIsSaving] = useState(false);

  async function handlePick() {
    setError(undefined);
    try {
      const images = await pickScreenshots();
      if (!images) return;
      setStage('reading');
      setDraft(draftFrom(await api.readScreenTime(images)));
      setStage('review');
    } catch (caught) {
      setStage('pick');
      setError(caught instanceof ApiError ? caught.message : "The screenshots couldn't be read. Please try again.");
    }
  }

  async function handleSave() {
    if (!draft) return;
    const totalMinutes = parseCount(draft.totalMinutes);
    const pickups = parseCount(draft.pickups);
    const notifications = parseCount(draft.notifications);
    const apps = draft.apps.map((app) => ({ ...app, minutes: parseCount(app.minutes) }));
    if (totalMinutes === null || totalMinutes === undefined) {
      setError('Enter the total screen time in minutes.');
      return;
    }
    if (pickups === undefined || notifications === undefined || apps.some((a) => a.minutes == null || !a.name.trim())) {
      setError('Use whole numbers only, and give every app a name and minutes.');
      return;
    }

    setIsSaving(true);
    setError(undefined);
    try {
      await api.saveScreenTimeDay(draft.date, {
        totalMinutes,
        pickups,
        notifications,
        apps: apps.map((a) => ({ name: a.name.trim(), category: a.category, minutes: a.minutes as number })),
      });
      haptics.success();
      router.back();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not save. Please try again.');
      setIsSaving(false);
    }
  }

  const update = (changes: Partial<Draft>) => setDraft((current) => (current ? { ...current, ...changes } : current));
  const updateApp = (index: number, changes: Partial<DraftApp>) =>
    update({ apps: draft!.apps.map((app, i) => (i === index ? { ...app, ...changes } : app)) });
  const today = localDateString(new Date());

  return (
    <Screen>
      {stage === 'pick' && (
        <>
          <Section>
            <Card padding="xl">
              <AppText variant="headline">Import real Screen Time</AppText>
              <AppText variant="callout" tone="secondary" style={styles.paragraph}>
                iPhone doesn't let apps read Screen Time directly, so SmartFocus reads it from screenshots instead.
              </AppText>
              <View style={styles.steps}>
                {[
                  'Open Settings → Screen Time → See All App & Website Activity.',
                  'Make sure the Day tab is selected and pick the day.',
                  'Take a screenshot, then scroll and screenshot the Most Used apps, Pickups and Notifications.',
                  `Choose up to ${MAX_SCREENSHOTS} screenshots below. You'll check the numbers before saving.`,
                ].map((step, index) => (
                  <View key={step} style={styles.step}>
                    <AppText variant="bodyStrong" tone="accent">
                      {index + 1}
                    </AppText>
                    <AppText variant="callout" style={styles.stepText}>
                      {step}
                    </AppText>
                  </View>
                ))}
              </View>
              <Button title="Choose screenshots" icon="images-outline" onPress={handlePick} fullWidth />
            </Card>
          </Section>
          {error && (
            <AppText variant="footnote" tone="danger" accessibilityLiveRegion="polite">
              {error}
            </AppText>
          )}
        </>
      )}

      {stage === 'reading' && (
        <View style={styles.reading} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.primary} />
          <AppText variant="headline">Reading your screenshots…</AppText>
          <AppText variant="callout" tone="secondary" align="center">
            This can take a minute or two. Keep the app open.
          </AppText>
        </View>
      )}

      {stage === 'review' && draft && (
        <>
          <Section title="Check the numbers" description="Fix anything the screenshot didn't show correctly.">
            <Card padding="xl">
              <AppText variant="subhead" tone="secondary">
                Day
              </AppText>
              <View style={styles.dateRow}>
                <Button
                  title="Earlier"
                  size="sm"
                  variant="secondary"
                  icon="chevron-back"
                  onPress={() => update({ date: shiftDate(draft.date, -1) })}
                />
                <AppText variant="bodyStrong" style={styles.dateText} align="center">
                  {dateLabel(draft.date)}
                </AppText>
                <Button
                  title="Later"
                  size="sm"
                  variant="secondary"
                  icon="chevron-forward"
                  disabled={draft.date >= today}
                  onPress={() => update({ date: shiftDate(draft.date, 1) })}
                />
              </View>

              <Divider style={styles.divider} />
              <View style={styles.fields}>
                <TextField
                  label="Total screen time (minutes)"
                  value={draft.totalMinutes}
                  onChangeText={(totalMinutes) => update({ totalMinutes })}
                  keyboardType="number-pad"
                />
                <TextField
                  label="Pickups (leave blank if not shown)"
                  value={draft.pickups}
                  onChangeText={(pickups) => update({ pickups })}
                  keyboardType="number-pad"
                />
                <TextField
                  label="Notifications (leave blank if not shown)"
                  value={draft.notifications}
                  onChangeText={(notifications) => update({ notifications })}
                  keyboardType="number-pad"
                />
              </View>
            </Card>
          </Section>

          <Section title="Most used apps" description="Minutes per app.">
            <Card padding="xl">
              {draft.apps.length === 0 && (
                <AppText variant="callout" tone="secondary">
                  No apps were found. You can still save the totals.
                </AppText>
              )}
              {draft.apps.map((app, index) => (
                <View key={`${index}-${app.name}`}>
                  {index > 0 && <Divider style={styles.appDivider} />}
                  <View style={styles.appRow}>
                    <View style={styles.appName}>
                      <AppText variant="bodyStrong" numberOfLines={1}>
                        {app.name}
                      </AppText>
                      <AppText variant="footnote" tone="tertiary">
                        {CATEGORY_META[app.category].label}
                      </AppText>
                    </View>
                    <View style={styles.appMinutes}>
                      <TextField
                        label="Min"
                        value={app.minutes}
                        onChangeText={(minutes) => updateApp(index, { minutes })}
                        keyboardType="number-pad"
                      />
                    </View>
                    <Touchable
                      onPress={() => update({ apps: draft.apps.filter((_, i) => i !== index) })}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${app.name}`}
                      style={styles.remove}
                    >
                      <AppText variant="bodyStrong" tone="danger">
                        ✕
                      </AppText>
                    </Touchable>
                  </View>
                </View>
              ))}
            </Card>
          </Section>

          {draft.notes.length > 0 && (
            <Section title="Worth checking">
              <Card variant="muted">
                {draft.notes.map((note) => (
                  <AppText key={note} variant="callout" tone="secondary">
                    • {note}
                  </AppText>
                ))}
              </Card>
            </Section>
          )}

          {error && (
            <AppText variant="footnote" tone="danger" accessibilityLiveRegion="polite" style={styles.error}>
              {error}
            </AppText>
          )}
          <Button title="Save this day" onPress={handleSave} loading={isSaving} fullWidth />
          <Button
            title="Choose different screenshots"
            variant="ghost"
            onPress={() => {
              setDraft(null);
              setStage('pick');
            }}
            style={styles.secondary}
          />
        </>
      )}
    </Screen>
  );
}

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    paragraph: { marginTop: theme.spacing.sm },
    steps: { gap: theme.spacing.md, marginVertical: theme.spacing.xl },
    step: { flexDirection: 'row', gap: theme.spacing.md },
    stepText: { flex: 1 },
    reading: { alignItems: 'center', gap: theme.spacing.md, paddingVertical: theme.spacing.huge },
    dateRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, marginTop: theme.spacing.sm },
    dateText: { flex: 1 },
    divider: { marginVertical: theme.spacing.lg },
    fields: { gap: theme.spacing.lg },
    appDivider: { marginVertical: theme.spacing.md },
    appRow: { flexDirection: 'row', alignItems: 'flex-end', gap: theme.spacing.md },
    appName: { flex: 1, paddingBottom: theme.spacing.sm },
    appMinutes: { width: 80 },
    remove: {
      minWidth: theme.layout.minTouchTarget,
      minHeight: theme.layout.minTouchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    error: { marginBottom: theme.spacing.md },
    secondary: { marginTop: theme.spacing.sm },
  });
