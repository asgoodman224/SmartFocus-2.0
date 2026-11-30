import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { api } from '@/services';
import { randomId } from '@/utils/randomId';

const INSTALL_ID_KEY = 'smartfocus.installId';

/** A random id for this install of the app, created once. */
async function installId(): Promise<string> {
  const saved = await SecureStore.getItemAsync(INSTALL_ID_KEY).catch(() => null);
  if (saved) return saved;
  const id = randomId('ios-install');
  await SecureStore.setItemAsync(INSTALL_ID_KEY, id);
  return id;
}

/**
 * Tells the API which phone this is on every sync, so the research team can
 * see when each participant's phone last synced. Never sends the phone's name.
 */
export async function reportDevice(): Promise<void> {
  if (Platform.OS !== 'ios') return;
  const { interfaceIdiom } = Platform.constants as { interfaceIdiom?: string };
  await api.reportDevice({
    installId: await installId(),
    platform: 'ios',
    manufacturer: 'Apple',
    model: interfaceIdiom === 'pad' ? 'iPad' : 'iPhone',
    osVersion: `iOS ${Platform.Version}`,
    appVersion: Constants.expoConfig?.version ?? null,
  });
}
