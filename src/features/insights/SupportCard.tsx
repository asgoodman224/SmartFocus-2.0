import { Linking, Platform, StyleSheet, View } from 'react-native';

import { AppText, Button, Card, IconBadge } from '@/components/ui';
import { useStyles, type Theme } from '@/theme';

/**
 * Shown when several recent check-ins had a low mood (the API decides, not
 * the AI). Points to real people rather than giving advice.
 */
export function SupportCard() {
  const styles = useStyles(createStyles);

  return (
    <Card padding="xl">
      <View style={styles.header}>
        <IconBadge name="heart-outline" tone="accent" />
        <AppText variant="headline" style={styles.title}>
          Been feeling low lately?
        </AppText>
      </View>
      <AppText variant="callout" tone="secondary" style={styles.body}>
        Your mood has been low on several days this week. You don't have to handle it alone: talking with
        someone you trust, or a counselor, can help.
      </AppText>
      <AppText variant="callout" tone="secondary" style={styles.body}>
        In the US and Canada, call or text 988 any time to reach a trained counselor. If you're in danger, call
        your local emergency number.
      </AppText>
      <View style={styles.actions}>
        {Platform.OS !== 'web' && (
          <Button title="Call or text 988" icon="call-outline" onPress={() => void Linking.openURL('tel:988')} />
        )}
        <Button
          title="Find support near you"
          variant="secondary"
          onPress={() => void Linking.openURL('https://findahelpline.com')}
        />
      </View>
    </Card>
  );
}

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.md,
    },
    title: {
      flex: 1,
    },
    body: {
      marginTop: theme.spacing.md,
    },
    actions: {
      marginTop: theme.spacing.lg,
      gap: theme.spacing.sm,
    },
  });
