import { DarkTheme, DefaultTheme, Stack, ThemeProvider as NavigationThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useMemo } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AppLockProvider, useAppLock } from '@/auth/AppLockProvider';
import { AuthProvider, useAuth } from '@/auth/AuthProvider';
import { configureNotificationPresentation } from '@/device/reminders';
import { LockScreen } from '@/features/lock/LockScreen';
import { ThemeProvider, useTheme } from '@/theme';

configureNotificationPresentation();

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AuthProvider>
          <AppLockProvider>
            <RootNavigator />
          </AppLockProvider>
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

function RootNavigator() {
  const { scheme, colors } = useTheme();
  const { status } = useAuth();
  const { locked } = useAppLock();

  // Feeds our palette to the navigator so its backgrounds (and screen
  // transitions) match the app instead of flashing white in dark mode.
  const navigationTheme = useMemo(() => {
    const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: colors.primary,
        background: colors.background,
        card: colors.surface,
        text: colors.textPrimary,
        border: colors.border,
      },
    };
  }, [scheme, colors]);

  // Wait for the saved session before choosing a screen, so signed-in users
  // don't see the sign-in screen flash at launch.
  if (status === 'restoring') {
    return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  }

  const isSignedIn = status === 'signedIn';

  return (
    <NavigationThemeProvider value={navigationTheme}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
        <Stack.Protected guard={isSignedIn}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen
            name="screen-time-import"
            options={{ headerShown: true, title: 'Import Screen Time', presentation: 'modal' }}
          />
          <Stack.Screen
            name="shortcuts-setup"
            options={{ headerShown: true, title: 'Track apps with Shortcuts', presentation: 'modal' }}
          />
        </Stack.Protected>
        <Stack.Protected guard={!isSignedIn}>
          <Stack.Screen name="sign-in" />
        </Stack.Protected>
      </Stack>
      {isSignedIn && locked && <LockScreen />}
    </NavigationThemeProvider>
  );
}
