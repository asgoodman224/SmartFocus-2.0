import { Tabs, useRouter, type Href } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { Icon, type IconName } from '@/components/ui';
import { syncDeviceData } from '@/device/deviceSync';
import { onReminderOpened } from '@/device/reminders';
import { useTheme } from '@/theme';

/**
 * Bottom tabs. `name` must match a file in this folder (index.tsx is Home).
 * To add a tab: create the route file, then add an entry here.
 */
const TABS: { name: string; title: string; icon: IconName; selectedIcon: IconName }[] = [
  { name: 'index', title: 'Home', icon: 'home-outline', selectedIcon: 'home' },
  { name: 'insights', title: 'Insights', icon: 'bulb-outline', selectedIcon: 'bulb' },
  { name: 'activity', title: 'Activity', icon: 'bar-chart-outline', selectedIcon: 'bar-chart' },
  { name: 'check-in', title: 'Check-In', icon: 'checkmark-circle-outline', selectedIcon: 'checkmark-circle' },
  { name: 'settings', title: 'Settings', icon: 'settings-outline', selectedIcon: 'settings' },
];

export default function TabLayout() {
  const { colors } = useTheme();
  const router = useRouter();

  // Report what this phone can share and upload recent steps, at launch and
  // whenever the app comes back to the foreground.
  useEffect(() => {
    const sync = () => void syncDeviceData().catch(() => {});
    sync();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });
    return () => subscription.remove();
  }, []);

  // Tapping a reminder opens the screen it points to.
  useEffect(() => onReminderOpened((url) => router.navigate(url as Href)), [router]);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textTertiary,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '500',
        },
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      {TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.title,
            tabBarIcon: ({ color, focused }) => (
              <Icon name={focused ? tab.selectedIcon : tab.icon} size={24} color={color} />
            ),
          }}
        />
      ))}
    </Tabs>
  );
}
