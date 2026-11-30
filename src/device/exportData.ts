import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { api } from '@/services';

import { localDateString } from './dates';

export const exportSupported = Platform.OS !== 'web';

/**
 * Collects the account's data from the API into a JSON file and opens the
 * share sheet (Save to Files, AirDrop, Mail, ...).
 */
export async function exportMyData(): Promise<void> {
  const [account, checkIns, activity, insights, dataSources, health] = await Promise.all([
    api.getMe(),
    api.getRecentCheckIns(100),
    api.getActivityReport('month'),
    api.getInsightsReport('month'),
    api.getDataSources(),
    api.getDailyHealth(28),
  ]);
  const contents = {
    exportedAt: new Date().toISOString(),
    account,
    checkIns,
    activity,
    insights,
    health,
    dataSources,
  };

  const file = new File(Paths.cache, `smartfocus-export-${localDateString(new Date())}.json`);
  if (file.exists) file.delete();
  file.create();
  await file.write(JSON.stringify(contents, null, 2));

  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/json',
    UTI: 'public.json',
    dialogTitle: 'Export SmartFocus data',
  });
}
