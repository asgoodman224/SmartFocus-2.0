import { useEffect } from 'react';
import { AppState, StyleSheet, View } from 'react-native';

import { useAppLock } from '@/auth/AppLockProvider';
import { AppText, Button, Icon } from '@/components/ui';
import { useStyles, useTheme, type Theme } from '@/theme';

/** Covers the app until the user unlocks with Face ID / Touch ID. */
export function LockScreen() {
  const { colors } = useTheme();
  const styles = useStyles(createStyles);
  const { support, unlock } = useAppLock();

  // Prompt right away, and again each time the app comes to the front.
  useEffect(() => {
    if (AppState.currentState === 'active') void unlock();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void unlock();
    });
    return () => subscription.remove();
  }, [unlock]);

  return (
    <View style={styles.container} accessibilityViewIsModal>
      <Icon name="lock-closed-outline" size={48} color={colors.textSecondary} />
      <AppText variant="title" align="center" style={styles.title}>
        SmartFocus is locked
      </AppText>
      <AppText variant="callout" tone="secondary" align="center">
        Use {support?.label ?? 'Face ID'} to see your data.
      </AppText>
      <Button title={`Unlock with ${support?.label ?? 'Face ID'}`} onPress={unlock} style={styles.button} />
    </View>
  );
}

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    container: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      alignItems: 'center',
      justifyContent: 'center',
      padding: theme.layout.screenGutter,
      gap: theme.spacing.sm,
      backgroundColor: theme.colors.background,
    },
    title: {
      marginTop: theme.spacing.lg,
    },
    button: {
      marginTop: theme.spacing.xl,
      alignSelf: 'stretch',
    },
  });
