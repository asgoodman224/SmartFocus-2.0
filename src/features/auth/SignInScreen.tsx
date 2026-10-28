import { useRef, useState } from 'react';
import { StyleSheet, View, type TextInputInstance } from 'react-native';

import { AppText, Button, Card, Screen, ScreenHeader, TextField, Toggle } from '@/components/ui';
import { useAuth } from '@/auth/AuthProvider';
import { ApiError } from '@/services';
import { useStyles, type Theme } from '@/theme';

type Mode = 'signIn' | 'signUp';

const MIN_PASSWORD_LENGTH = 8;

export default function SignInScreen() {
  const styles = useStyles(createStyles);
  const { signIn, signUp } = useAuth();
  const passwordRef = useRef<TextInputInstance>(null);

  const [mode, setMode] = useState<Mode>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailReminders, setEmailReminders] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string>();

  const isSignUp = mode === 'signUp';
  const canSubmit = email.trim() !== '' && password.length >= (isSignUp ? MIN_PASSWORD_LENGTH : 1);

  async function handleSubmit() {
    if (!canSubmit || isSubmitting) return;
    setIsSubmitting(true);
    setError(undefined);
    try {
      if (isSignUp) await signUp(email.trim(), password, { emailReminders });
      else await signIn(email.trim(), password);
      // On success the navigator switches to the tabs; this screen unmounts.
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Something went wrong. Please try again.');
      setIsSubmitting(false);
    }
  }

  function toggleMode() {
    setMode(isSignUp ? 'signIn' : 'signUp');
    setError(undefined);
  }

  return (
    <Screen>
      <ScreenHeader
        title={isSignUp ? 'Create account' : 'Sign in'}
        subtitle="SmartFocus connects your phone habits with how you feel."
      />

      <Card padding="xl">
        <View style={styles.fields}>
          <TextField
            label="Email"
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
            submitBehavior="submit"
          />
          <TextField
            ref={passwordRef}
            label="Password"
            value={password}
            onChangeText={setPassword}
            placeholder={isSignUp ? `At least ${MIN_PASSWORD_LENGTH} characters` : undefined}
            secureTextEntry
            autoCapitalize="none"
            autoComplete={isSignUp ? 'new-password' : 'current-password'}
            textContentType={isSignUp ? 'newPassword' : 'password'}
            returnKeyType="go"
            onSubmitEditing={handleSubmit}
          />
        </View>

        {isSignUp && (
          <View style={styles.optIn}>
            <View style={styles.optInText}>
              <AppText variant="body">Email me a daily reminder</AppText>
              <AppText variant="footnote" tone="secondary">
                At 8 PM if you haven't checked in. Turn it off anytime in Settings.
              </AppText>
            </View>
            <Toggle
              value={emailReminders}
              onValueChange={setEmailReminders}
              accessibilityLabel="Email me a daily check-in reminder"
            />
          </View>
        )}

        {error && (
          <AppText variant="footnote" tone="danger" accessibilityLiveRegion="polite" style={styles.error}>
            {error}
          </AppText>
        )}

        <Button
          title={isSignUp ? 'Create account' : 'Sign in'}
          onPress={handleSubmit}
          disabled={!canSubmit}
          loading={isSubmitting}
          fullWidth
          style={styles.submit}
        />
      </Card>

      <Button
        title={isSignUp ? 'Already have an account? Sign in' : 'New here? Create an account'}
        variant="ghost"
        onPress={toggleMode}
        disabled={isSubmitting}
        style={styles.toggle}
      />
    </Screen>
  );
}

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    fields: {
      gap: theme.spacing.lg,
    },
    optIn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.md,
      marginTop: theme.spacing.xl,
    },
    optInText: {
      flex: 1,
      gap: theme.spacing.xxs,
    },
    error: {
      marginTop: theme.spacing.md,
    },
    submit: {
      marginTop: theme.spacing.xl,
    },
    toggle: {
      marginTop: theme.spacing.md,
    },
  });
