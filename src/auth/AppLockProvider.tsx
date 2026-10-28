import * as SecureStore from 'expo-secure-store';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, Platform } from 'react-native';

import { authenticate, getBiometricSupport, type BiometricSupport } from '@/device/biometrics';

const SETTING_KEY = 'smartfocus.appLock';

interface AppLockContextValue {
  support: BiometricSupport | null;
  enabled: boolean;
  /** True while the lock screen should cover the app. */
  locked: boolean;
  unlock: () => Promise<void>;
  /** Asks for Face ID / Touch ID first, so only the owner can change it. */
  setEnabled: (enabled: boolean) => Promise<void>;
}

const AppLockContext = createContext<AppLockContextValue | null>(null);

/**
 * Optional lock that asks for Face ID / Touch ID when the app opens and
 * whenever it comes back from the background.
 */
export function AppLockProvider({ children }: { children: ReactNode }) {
  const [support, setSupport] = useState<BiometricSupport | null>(null);
  const [enabled, setEnabledState] = useState(false);
  const [locked, setLocked] = useState(false);
  const enabledRef = useRef(false);
  const isAuthenticating = useRef(false);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    (async () => {
      const [currentSupport, saved] = await Promise.all([
        getBiometricSupport(),
        SecureStore.getItemAsync(SETTING_KEY).catch(() => null),
      ]);
      setSupport(currentSupport);
      const isOn = saved === 'true' && currentSupport.available;
      enabledRef.current = isOn;
      setEnabledState(isOn);
      setLocked(isOn);
    })();
  }, []);

  // 'background' only: the Face ID prompt itself makes the app 'inactive'.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background' && enabledRef.current) setLocked(true);
    });
    return () => subscription.remove();
  }, []);

  const unlock = useCallback(async () => {
    if (isAuthenticating.current) return;
    isAuthenticating.current = true;
    try {
      if (await authenticate('Unlock SmartFocus')) setLocked(false);
    } finally {
      isAuthenticating.current = false;
    }
  }, []);

  const setEnabled = useCallback(async (next: boolean) => {
    const label = support?.label ?? 'Face ID';
    if (!(await authenticate(next ? `Turn on ${label}` : `Turn off ${label}`))) return;
    await SecureStore.setItemAsync(SETTING_KEY, String(next));
    enabledRef.current = next;
    setEnabledState(next);
  }, [support]);

  const value = useMemo(
    () => ({ support, enabled, locked, unlock, setEnabled }),
    [support, enabled, locked, unlock, setEnabled],
  );

  return <AppLockContext.Provider value={value}>{children}</AppLockContext.Provider>;
}

export function useAppLock(): AppLockContextValue {
  const context = useContext(AppLockContext);
  if (!context) throw new Error('useAppLock must be used inside <AppLockProvider>');
  return context;
}
