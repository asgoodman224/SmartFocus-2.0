/**
 * API configuration.
 *
 * The URL comes from `.env` using Expo's EXPO_PUBLIC_ prefix, e.g.
 *
 *   EXPO_PUBLIC_API_URL=http://192.168.1.20:3000
 *
 * On a physical phone, `localhost` is the phone itself. Use your computer's
 * LAN IP address to reach the API running on your machine.
 */

export const API_BASE_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
