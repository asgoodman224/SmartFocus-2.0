import Constants from 'expo-constants';

/**
 * API configuration.
 *
 * In development the API is assumed to run on the same computer as the Expo
 * dev server, on port 3000, so the app follows your computer's current IP
 * address automatically. Set EXPO_PUBLIC_API_URL in `.env` to use another
 * server, e.g.
 *
 *   EXPO_PUBLIC_API_URL=https://api.smartfocus.app
 */

/** The dev server's host as the phone sees it, e.g. "192.168.1.20". */
function devServerHost(): string | undefined {
  return Constants.expoConfig?.hostUri?.split(':')[0];
}

export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_URL || `http://${devServerHost() ?? 'localhost'}:3000`
).replace(/\/+$/, '');
