import * as SecureStore from 'expo-secure-store';

import { healthKitSupported, requestHealthAccess } from './healthkit';

const KEY = 'smartfocus.appleHealthConnected';

/** Whether the user has connected Apple Health on this phone. */
export async function isHealthConnected(): Promise<boolean> {
  if (!healthKitSupported) return false;
  return (await SecureStore.getItemAsync(KEY).catch(() => null)) === 'true';
}

/** Shows the Apple Health permission sheet and remembers the choice. */
export async function connectHealth(): Promise<boolean> {
  if (!(await requestHealthAccess())) return false;
  await SecureStore.setItemAsync(KEY, 'true');
  return true;
}
