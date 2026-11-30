import { useEffect, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { AppText, Button, Card, ListGroup, ListRow, Section } from '@/components/ui';
import {
  getDataCollectionStatus,
  isDataCollectionOn,
  turnOnDataCollection,
  type DataCollectionStatus,
} from '@/device/dataCollection';
import { syncDeviceData } from '@/device/deviceSync';
import { haptics } from '@/device/haptics';
import { trackGroup } from '@/device/screenTime';
import { AppPicker } from '@/features/screen-time/AppPicker';
import { ApiError } from '@/services';
import { useStyles, type Theme } from '@/theme';

/**
 * Turns on everything SmartFocus collects with one button, and hides itself
 * once it's all on. Apple shows its own prompt for each kind of data.
 */
export function DataCollectionCard() {
  const styles = useStyles(createStyles);
  const [status, setStatus] = useState<DataCollectionStatus | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [isPicking, setIsPicking] = useState(false);
  const [triedOnce, setTriedOnce] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    void getDataCollectionStatus()
      .then(setStatus)
      .catch(() => {});
  }, []);

  if (!status || isDataCollectionOn(status)) return null;

  async function turnOn() {
    setIsWorking(true);
    setError(undefined);
    try {
      const next = await turnOnDataCollection();
      setStatus(next);
      setTriedOnce(true);
      if (next.needsAppChoice) setIsPicking(true);
      else void syncDeviceData();
    } finally {
      setIsWorking(false);
    }
  }

  async function saveApps(selection: string) {
    try {
      await trackGroup('total', selection);
      haptics.success();
      setIsPicking(false);
      setStatus(await getDataCollectionStatus());
      void syncDeviceData();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not start Screen Time. Please try again.');
      setIsPicking(false);
    }
  }

  const items = [
    {
      on: status.health,
      title: 'Steps and sleep',
      subtitle: 'From Apple Health',
    },
    {
      on: status.screenTime,
      title: 'Screen time',
      subtitle: "All apps, from Apple's Screen Time",
    },
    {
      on: status.reminder,
      title: 'Daily check-in reminder',
      subtitle: '8:00 PM, for the daily survey',
    },
  ];
  const startedBefore = items.some((item) => item.on);

  return (
    <Section>
      <View style={styles.stack}>
        <Card padding="xl">
          <AppText variant="headline">Turn on data collection</AppText>
          <AppText variant="callout" tone="secondary" style={styles.paragraph}>
            One tap sets up everything SmartFocus collects for the study. iOS asks you to confirm each kind of data.
            When the app list opens, tap All Apps & Categories, then Save.
          </AppText>
          <Button
            title={startedBefore ? 'Finish setup' : 'Turn on data collection'}
            icon="shield-checkmark-outline"
            onPress={turnOn}
            loading={isWorking}
            fullWidth
            style={styles.button}
          />
          {triedOnce && !status.needsAppChoice && (
            <>
              <AppText variant="footnote" tone="secondary" style={styles.paragraph}>
                Something is still off, probably because "Don't Allow" was tapped. Turn it on in the Settings app
                (Privacy & Security → Health, or Screen Time), then come back.
              </AppText>
              <Button title="Open Settings" variant="ghost" onPress={() => void Linking.openSettings()} fullWidth />
            </>
          )}
          {error && (
            <AppText variant="footnote" tone="danger" style={styles.paragraph}>
              {error}
            </AppText>
          )}
        </Card>

        <ListGroup>
          {items.map((item) => (
            <ListRow
              key={item.title}
              icon={item.on ? 'checkmark-circle' : 'ellipse-outline'}
              iconTone={item.on ? 'success' : 'neutral'}
              title={item.title}
              subtitle={item.subtitle}
              value={item.on ? 'On' : undefined}
            />
          ))}
        </ListGroup>

        {isPicking && (
          <AppPicker
            group="total"
            hint="Tap All Apps & Categories at the top, then Save. This counts your total screen time."
            onCancel={() => setIsPicking(false)}
            onSave={saveApps}
          />
        )}
      </View>
    </Section>
  );
}

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    stack: { gap: theme.spacing.md },
    paragraph: { marginTop: theme.spacing.sm },
    button: { marginTop: theme.spacing.lg },
  });
