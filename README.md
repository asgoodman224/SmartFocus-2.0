# SmartFocus 2.0

SmartFocus uses smartphone behavioral data (app usage, pickups, notifications) and short self check-ins to help people understand patterns in their digital habits, focus and wellbeing.

This repository currently contains the **mobile frontend** (iOS and Android), built with React Native, Expo, TypeScript and Expo Router. It talks to the SmartFocus API (Node.js and Express) on the `backend` branch; there is no mock data, so the API must be running.

## Getting started

Requirements: Node.js 20+ and the [Expo Go](https://expo.dev/go) app on your phone (or an iOS Simulator / Android Emulator).

1. Start the API (from a checkout of the `backend` branch): `cd backend && npm install && cp .env.example .env && npm start`. It runs on port 3000.
2. Nothing to configure: in development the app calls port 3000 on the computer running Expo, so it follows your IP when you change networks. To use another server, set `EXPO_PUBLIC_API_URL` in `.env` (see `.env.example`).
3. Start the app:

```sh
npm install
npx expo start
```

Sign in as `demo@smartfocus.dev` / `smartfocus-demo` for four weeks of sample data, or create an account.

Scan the QR code with Expo Go (Android) or the Camera app (iOS).

| Command             | What it does                         |
| ------------------- | ------------------------------------ |
| `npm start`         | Start the dev server                 |
| `npm run android`   | Open on a connected Android device   |
| `npm run ios`       | Open in the iOS Simulator (macOS)    |
| `npm run typecheck` | Run the TypeScript compiler          |

## Project structure

```
src/
├── app/            Routes (Expo Router). Keep these thin: they only render a screen.
│   ├── _layout.tsx         Root providers, status bar, navigation theme
│   └── (tabs)/             Bottom tabs: Home, Insights, Activity, Check-In, Settings
├── features/       One folder per screen, plus components used only by that screen
├── components/
│   ├── ui/         Design-system building blocks (AppText, Button, Card, ListRow, ...)
│   └── data/       Data display (MetricTile, BarChart, CategoryBreakdown, InsightCard)
├── theme/          Design tokens (colors, typography, spacing) and ThemeProvider
├── auth/           AuthProvider (sign-in, token in SecureStore), AppLockProvider (Face ID)
├── device/         Phone APIs: steps, reminders, haptics, Face ID, export, sync to the API
├── services/       API layer: the only code that talks to the backend
├── hooks/          useAsync (loading / error / refresh) and focus helpers
├── types/          Domain models, mirroring the future Pydantic schemas
├── constants/      Shared display metadata (e.g. usage categories)
└── utils/          Formatting helpers (durations, dates)
```

**Rule of thumb:** routes → features → components → theme. Lower layers never import from higher ones.

## Design system

Everything visual comes from `src/theme`. Don't hard-code colors, font sizes or spacing in screens.

```tsx
import { StyleSheet } from 'react-native';
import { AppText, Card } from '@/components/ui';
import { useStyles, type Theme } from '@/theme';

export function Example() {
  const styles = useStyles(createStyles);
  return (
    <Card>
      <AppText variant="headline">Title</AppText>
      <AppText variant="callout" tone="secondary" style={styles.body}>Supporting text</AppText>
    </Card>
  );
}

const createStyles = (theme: Theme) =>
  StyleSheet.create({
    body: { marginTop: theme.spacing.xs },
  });
```

- **Colors:** semantic tokens (`textSecondary`, `surface`, `primary`), with light and dark palettes. One accent color; status colors only where they carry meaning.
- **Typography:** system fonts (SF Pro / Roboto) on a fixed scale (`display`, `largeTitle`, `title`, `headline`, `body`, `callout`, `subhead`, `footnote`, `caption`). Respects OS text size up to 1.6×.
- **Spacing:** 4-pt scale (`xs` 4 … `huge` 48), 20pt screen gutter, 48pt minimum touch targets.
- **States:** wrap async content in `<AsyncContent>` to get consistent loading, empty and error (with retry) states.

## Adding a screen

1. Create `src/features/<name>/<Name>Screen.tsx` using `Screen`, `ScreenHeader` and `Section`.
2. Add a route file, e.g. `src/app/(tabs)/<name>.tsx`: `export { default } from '@/features/<name>/<Name>Screen';`
3. For a new tab, add it to the `TABS` list in `src/app/(tabs)/_layout.tsx`. For a detail screen, add a route outside `(tabs)` and navigate with `router.push`.

## Connecting the backend

All data flows through `src/services/smartfocusApi.ts`, which returns the types in `src/types/models.ts`. Requests carry `Authorization: Bearer <token>` from the signed-in session; a 401 signs the user out and returns them to the sign-in screen.

`EXPO_PUBLIC_API_URL` in `.env` sets the server. Restart `npx expo start` after changing it.

## iPhone features

All of these work in Expo Go except where noted. Code lives in `src/device/`.

| Feature | iOS API | Where |
| --- | --- | --- |
| Step counts (last 7 days, uploaded at launch and on every return to the app) | Core Motion via `expo-sensors` Pedometer | Home, Settings → Data sources |
| Daily check-in reminder (8 PM) and weekly summary (Sunday 9 AM); tapping opens the right tab | Local notifications via `expo-notifications` | Settings → Notifications |
| App lock on open and on return from background | Face ID / Touch ID via `expo-local-authentication` (Expo Go uses the passcode; Face ID needs a development build) | Settings → Privacy |
| Export data as JSON to Files, AirDrop, Mail… | Share sheet via `expo-sharing` + `expo-file-system` | Settings → Privacy |
| Haptic feedback on rating and saving a check-in | Taptic Engine via `expo-haptics` | Check-In |
| Secure session token | Keychain via `expo-secure-store` | Sign-in |
| Daily check-in **email** at 8 PM if you haven't checked in (opt-in at sign-up) | Sent by the API; see the backend README for email setup | Sign-up, Settings → Notifications |

**Not possible on iPhone:** other apps' screen time, pickups and notification counts. iOS has no API that lets an app read these and send them to a server; the app reports these sources as "Unavailable". Apple's Screen Time API (FamilyControls / DeviceActivity) can only *display* usage inside a sandboxed extension, needs Apple's Family Controls entitlement and a development build, and is not wired up.
