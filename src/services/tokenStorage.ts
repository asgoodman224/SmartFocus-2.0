import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const KEY = 'smartfocus.sessionToken';

/**
 * Keeps the sign-in token between launches: in the Keychain / Keystore on
 * phones, and in localStorage on web (SecureStore has no web support).
 */
export const tokenStorage = {
  async get(): Promise<string | null> {
    if (Platform.OS === 'web') return globalThis.localStorage?.getItem(KEY) ?? null;
    return SecureStore.getItemAsync(KEY);
  },
  async set(token: string): Promise<void> {
    if (Platform.OS === 'web') return globalThis.localStorage?.setItem(KEY, token);
    await SecureStore.setItemAsync(KEY, token);
  },
  async clear(): Promise<void> {
    if (Platform.OS === 'web') return globalThis.localStorage?.removeItem(KEY);
    await SecureStore.deleteItemAsync(KEY);
  },
};
