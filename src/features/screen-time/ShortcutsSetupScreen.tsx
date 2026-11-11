import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText, Button, Card, Divider, Screen, Section } from '@/components/ui';
import { haptics } from '@/device/haptics';
import { api, ApiError } from '@/services';
import { API_BASE_URL } from '@/services/config';
import { useStyles, type Theme } from '@/theme';

const EVENTS_URL = `${API_BASE_URL}/v1/app-events`;

const STEPS = [
  'Open the Shortcuts app → Automation → + → App.',
  'Choose one app (for example Instagram), select "Is Opened" only, and choose "Run Immediately". Turn off "Notify When Run".',
  'Tap "New Blank Automation", add the action "Get Contents of URL", and paste the address below as the URL.',
  'Tap the arrow next to the action. Set Method to POST.',
  'Under Headers, add a header named Authorization with the value below.',
  'Set Request Body to JSON and add two text fields: app = the app\'s name (e.g. Instagram), event = opened.',
  'Make a second automation for the same app with "Is Closed" and event = closed.',
  'Repeat for each app you want tracked. Long-press an automation to duplicate it.',
];

/** Copies `value` and briefly shows "Copied" on the button. */
function CopyRow({ label, value }: { label: string; value: string }) {
  const styles = useStyles(createStyles);
  const [copied, setCopied] = useState(false);
  return (
    <View style={styles.copyRow}>
      <AppText variant="subhead" tone="secondary">
        {label}
      </AppText>
      <AppText variant="callout" selectable style={styles.value}>
        {value}
      </AppText>
      <Button
        title={copied ? 'Copied' : 'Copy'}
        icon={copied ? 'checkmark' : 'copy-outline'}
        size="sm"
        variant="secondary"
        onPress={async () => {
          await Clipboard.setStringAsync(value);
          haptics.selection();
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
        style={styles.copyButton}
      />
    </View>
  );
}

/**
 * Sets up iPhone Shortcuts automations that report when chosen apps open and
 * close, giving SmartFocus real, automatic usage for those apps.
 */
export default function ShortcutsSetupScreen() {
  const styles = useStyles(createStyles);
  const [key, setKey] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string>();

  async function createKey() {
    setIsCreating(true);
    setError(undefined);
    try {
      setKey((await api.createAutomationKey()).key);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not create a key. Please try again.');
    } finally {
      setIsCreating(false);
    }
  }

  return (
    <Screen>
      <Section>
        <Card padding="xl">
          <AppText variant="headline">Track apps automatically</AppText>
          <AppText variant="callout" tone="secondary" style={styles.paragraph}>
            iPhone's Shortcuts app can tell SmartFocus each time an app you choose opens or closes. That gives real,
            automatic time and opens for those apps. It can't see pickups or notifications. Days tracked with
            Screen Time use Screen Time instead.
          </AppText>
        </Card>
      </Section>

      <Section title="1. Your automation key" description="Only you should see this. Making a new key turns off the old one.">
        <Card padding="xl">
          {key ? (
            <>
              <CopyRow label="Address (URL)" value={EVENTS_URL} />
              <Divider style={styles.divider} />
              <CopyRow label="Authorization header value" value={`Bearer ${key}`} />
            </>
          ) : (
            <Button
              title="Create automation key"
              icon="key-outline"
              onPress={createKey}
              loading={isCreating}
              fullWidth
            />
          )}
          {error && (
            <AppText variant="footnote" tone="danger" style={styles.paragraph}>
              {error}
            </AppText>
          )}
          <AppText variant="footnote" tone="tertiary" style={styles.paragraph}>
            Your phone must be able to reach this address. While the server runs on your computer, that means
            the same Wi-Fi network.
          </AppText>
        </Card>
      </Section>

      <Section title="2. Set up the automations">
        <Card padding="xl">
          <View style={styles.steps}>
            {STEPS.map((step, index) => (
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
        </Card>
      </Section>
    </Screen>
  );
}

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    paragraph: { marginTop: theme.spacing.sm },
    divider: { marginVertical: theme.spacing.lg },
    copyRow: { gap: theme.spacing.xs },
    value: { fontFamily: 'Menlo', fontSize: 13 },
    copyButton: { alignSelf: 'flex-start', marginTop: theme.spacing.xs },
    steps: { gap: theme.spacing.md },
    step: { flexDirection: 'row', gap: theme.spacing.md },
    stepText: { flex: 1 },
  });
