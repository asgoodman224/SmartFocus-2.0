# SmartFocus API

The REST API behind the SmartFocus mobile app: Node.js and Express 5, storing data in MySQL or PostgreSQL.

It implements every endpoint the app's `src/services/smartfocusApi.ts` calls, returning the shapes in the app's `src/types/models.ts` (camelCase JSON). Errors come back as `{ "detail": "message" }`, which the app shows to users.

## Getting started

Requirements: Node.js 20+.

```sh
cd backend
npm install
cp .env.example .env      # turns on the demo account for local use
npm run dev               # restarts on file changes; `npm start` doesn't
```

The API runs on <http://localhost:3000>. Sign in to the app as `demo@smartfocus.dev` / `smartfocus-demo` to see four weeks of sample data, or create a new account.

To use it from the app, create `.env` in the app's root folder and restart `npx expo start`:

```
EXPO_PUBLIC_API_URL=http://<your-computer-LAN-IP>:3000
EXPO_PUBLIC_USE_MOCK_DATA=false
```

| Command       | What it does                      |
| ------------- | --------------------------------- |
| `npm run dev` | Run the API, restarting on changes |
| `npm start`   | Run the API                       |
| `npm test`    | Run the tests (no database needed; set `TEST_DATABASE_URL` to also test a database) |
| `npm run export` | Save every table and view as CSV, participants identified by study ID only (see [Study data](#study-data)) |
| `npm run verify -- <api url>` | Check data collection end to end against a running API, acting like a phone (see [Study data](#study-data)) |

## Storage (MySQL or PostgreSQL)

For the team's MySQL database, add the same settings as the `database-api` branch to `.env`:

```
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD='your password'
DB_NAME=smartfocus
```

Quote the password if it contains `#`. For PostgreSQL (or MySQL as a URL), set `DATABASE_URL=postgres://user:password@host:5432/smartfocus` instead, plus `DATABASE_SSL=true` for most hosted databases. On start the API creates the database if it is missing and any missing tables, from [`src/store/schema.mysql.sql`](src/store/schema.mysql.sql) or [`src/store/schema.sql`](src/store/schema.sql). They sit alongside the `database-api` tables without touching them. With no database settings, data is kept in memory and lost when the server stops.

Every row belongs to an account (`account_id`, joined to `accounts.email`):

| Table          | One row per |
| -------------- | ----------- |
| `accounts`     | Participant (study ID, email, time zone) |
| `sessions`     | Signed-in device (token hash only) |
| `check_ins`    | Check-in: mood, anxiety, energy, focus, sleep quality, kind, note, when it happened, the phone's `client_id` |
| `data_sources` | Permission status per participant (app usage, notifications, motion, sleep) |
| `usage_days`   | Local day of phone use (longest focus stretch) |
| `usage_hours`  | Hour of that day: pickups, notifications |
| `app_usage`    | App used in that hour: seconds, opens, category |
| `screen_time_reports` | iPhone Screen Time milestone: a group of apps (all apps, social, entertainment, messaging, productivity) reached N minutes that day, when it arrived, and whether the phone's background monitor or the app sent it |
| `health_days`  | Local day of health totals: sleep (minutes, bedtime, wake time), steps, exercise, distance (NULL means no data) |
| `wellness_days` | Local day: the wellness score (0–100) the app showed, and its body, mind and digital parts |
| `devices`      | Participant's phone: model, OS and app version, first and last sync |

The phone re-sends its last week on every sync, and a re-upload replaces that day's rows. Check-ins also store `local_day`, the participant's calendar day.

Two views are made for analysis and are rebuilt on every start:

| View            | One row per |
| --------------- | ----------- |
| `daily_summary` | Participant (study ID) and local day with any data: where phone use came from (`usage_source`: `android` or `ios_screen_time`), screen time in total and per category, app count, pickups, notifications, longest focus, sleep, steps, exercise, distance, check-in count and average ratings (mood, anxiety, energy, focus, sleep quality), wellness score. NULL means no data. |
| `participants`  | Participant: study ID, sign-up time, platform, last sync, phone, app version, how many days of each kind of data, first and last day. Use it to spot who has stopped syncing. |

Timestamps are UTC; join `accounts.timezone` to convert bedtimes to local time.

## Hosting on Railway

The study server runs on [Railway](https://railway.com) with its MySQL database, so it stays up around the clock at a fixed address.

1. In a Railway project, add **Database → MySQL** and a service for this repo with **Root Directory** `/backend` and **Config File** `/backend/railway.json` (start command, `/health` check, restarts).
2. On the service, set `DATABASE_URL` to `${{MySQL.MYSQL_URL}}` and `PORT` to `8080`, then **Settings → Networking → Generate Domain** on port 8080.
3. Deploys run on every push to the service's branch. The tables and views are created on start.

To browse the data in Beekeeper, open the MySQL service's **Connect** tab and use the public host, port, user and password it shows (database `railway`).

The API only talks to storage through the interface in [`src/store/index.js`](src/store/index.js). `src/store/mysqlStore.js` and `src/store/postgresStore.js` implement it, and `src/store/memoryStore.js` is the in-memory stand-in. Run the test suite against a database with `TEST_DATABASE_URL=mysql://user:password@host:3306/x npm test` (or `postgres://...`); each test uses its own temporary database or schema.

## Endpoints

Everything except sign-up, sign-in and `/health` needs `Authorization: Bearer <token>`; without a valid token the API answers 401.

| Method | Path                        | Used by                                         |
| ------ | --------------------------- | ----------------------------------------------- |
| POST   | `/v1/auth/sign-up`          | Create account: `{email, password, timezone}` → `{token, account}` |
| POST   | `/v1/auth/sign-in`          | Sign in: `{email, password, timezone?}` → `{token, account}` |
| POST   | `/v1/auth/sign-out`         | End this device's session                        |
| GET    | `/v1/me`                    | The signed-in account                            |
| PATCH  | `/v1/me`                    | Update the account's time zone                   |
| GET    | `/v1/summary/today`         | Home: today's focus score and totals             |
| GET    | `/v1/usage/daily?days=7`    | Home: screen time per day                        |
| GET    | `/v1/activity?range=day\|week\|month` | Activity                               |
| GET    | `/v1/insights?range=week\|month` | Insights, Home                              |
| GET    | `/v1/check-ins?limit=5`     | Check-In: recent history, newest `createdAt` first |
| POST   | `/v1/check-ins`             | Check-In: save (also uploads offline check-ins later) |
| GET    | `/v1/data-sources`          | Settings                                         |
| PUT    | `/v1/data-sources/{id}`     | Phone reports a permission change (Android app) |
| PUT    | `/v1/usage/days/{date}`     | Phone uploads a day of usage (Android app) |
| GET    | `/v1/health/daily?days=7`   | Sleep, steps, exercise and distance per day      |
| PUT    | `/v1/health/days/{date}`    | Phone uploads a day of health data               |
| PUT    | `/v1/wellness/days/{date}`  | Phone uploads the day's wellness score: `{score, body, mind, digital}`, each 0–100 or `null` |
| PUT    | `/v1/me/device`             | Phone reports itself on each sync: `{installId, platform, manufacturer?, model?, osVersion?, appVersion?}` |
| POST   | `/v1/screen-time/key`       | iPhone: create the key its Screen Time monitor signs reports with (revokes the previous one) → `{key}` |
| POST   | `/v1/screen-time/usage`     | iPhone: a Screen Time milestone `{group, minutes, date?}` (see below) |
| GET    | `/health`                   | Liveness check                                   |

### Usage uploads

The phone sends usage one local calendar day at a time, broken into hours:

```json
PUT /v1/usage/days/2026-09-15
{
  "longestFocusMinutes": 84,
  "hours": [
    {
      "hour": 8,
      "pickups": 6,
      "notifications": 11,
      "apps": [{ "appId": "com.instagram.android", "appName": "Instagram", "category": "social", "seconds": 540, "opens": 3 }]
    }
  ]
}
```

Each upload **replaces** that day, so the phone can re-send recent days as often as it likes and retries are safe.

### Check-ins

```json
POST /v1/check-ins
{
  "mood": 4, "energy": 3, "focus": 5,
  "note": "Slept well",
  "kind": "morning",
  "sleepQuality": 4,
  "createdAt": "2026-09-15T07:45:00-04:00"
}
```

`mood`, `energy` and `focus` (1–5) are required; the rest are optional, and `null` counts as not given. `kind` is `morning`, `midday`, `evening` or `anytime`; `sleepQuality` (1–5) answers "how did you sleep?" and `anxiety` (1–5) "how anxious do you feel?". `clientId` is a random id (8–64 letters, digits, `-` or `_`) the phone gives the check-in: sending the same one again returns the check-in already saved instead of a duplicate, so a phone can safely retry. `createdAt` is when the user checked in on the phone, with a `Z` or offset; leave it out for "now". A phone that was offline can upload check-ins later with their original time, up to 30 days back (and at most 5 minutes ahead, for clock drift); anything else is a 422. The response (201) is the saved check-in with its `id`; `note`, `kind` and `sleepQuality` are left out when not given.

### Health uploads

The phone sends health data one local calendar day at a time. Every field is optional; a missing or `null` value means "no data that day", which is kept apart from 0:

```json
PUT /v1/health/days/2026-09-15
{ "sleepMinutes": 450, "sleepStart": "2026-09-14T23:20:00-04:00", "sleepEnd": "2026-09-15T07:10:00-04:00",
  "steps": 8200, "exerciseMinutes": 35, "distanceMeters": 6100 }
```

`sleepStart` and `sleepEnd` are bedtime and wake time of the night's main sleep, with an offset. They are stored but not returned by `GET /v1/health/daily`.

All values are whole numbers: `sleepMinutes` and `exerciseMinutes` 0–1440, `steps` and `distanceMeters` (meters) 0 or more. Like usage, an upload **replaces** that day completely (204), and future dates are refused.

`GET /v1/health/daily?days=7` (1–90) returns one entry per day, oldest first and ending today, with `null` for days or values the phone hasn't sent:

```json
[
  { "date": "2026-09-14", "sleepMinutes": null, "steps": null, "exerciseMinutes": null, "distanceMeters": null },
  { "date": "2026-09-15", "sleepMinutes": 450, "steps": 8200, "exerciseMinutes": 35, "distanceMeters": 6100 }
]
```

### iPhone Screen Time

Apple doesn't give apps raw screen time. An iPhone extension is told each time a group of apps passes a milestone that day (every 15 minutes up to 4 hours, every 30 to 8 hours, then hourly to 12 hours) and posts it:

```json
POST /v1/screen-time/usage
{ "group": "total", "minutes": 45 }
```

`group` is `total` (every app), `social`, `entertainment`, `communication` or `productivity`. The extension can't set headers reliably, so it may send its key as `"key"` in the body, with any Content-Type. The app also re-sends recorded milestones with a `date` (up to 7 days back) when it opens, in case a post was lost. Each milestone is stored once; a group's minutes for a day are its highest milestone, so repeats and late arrivals are safe. A milestone without a `date` that is larger than the minutes since local midnight is counted for the day before (sent just before midnight, arrived just after).

## AI insights

The Insights tab's "What we noticed" cards are written by a free [Ollama](https://ollama.com) model. The server computes facts from the participant's own data (averages, trends, and how mood, anxiety, sleep quality, energy and focus differ on high and low days of screen time, steps or sleep); the model picks the useful ones and writes them up citing fact ids. Insights citing unknown facts, or numbers not in a cited fact, are dropped, so nothing shown is invented. Writing runs in the background (the app shows "Analyzing your data…" meanwhile), needs 3 days with data, and is cached per participant for an hour.

Set `OLLAMA_API_KEY` (from <https://ollama.com/settings/keys>) to use Ollama Cloud's free tier; `OLLAMA_MODEL` picks the model (default `gemma4:31b`). `OLLAMA_HOST` points at a self-hosted Ollama instead. With neither set, insights are off and the app says so.

## Study data

`npm run export` writes one CSV per table and view to `exports/<time>/` (ignored by git), with participants identified by study ID only: no emails or account ids. It reads the same database settings as the server. For the Railway database, run it on your computer with `EXPORT_DATABASE_URL` set to the Postgres service's public URL (`DATABASE_PUBLIC_URL` on its **Variables** tab).

`npm run verify -- https://<your api>` checks data collection end to end, acting like a phone: it creates a throwaway participant (`qa+<time>@smartfocus.test`) and uploads health days, Screen Time milestones and check-ins, including duplicates, out-of-order milestones and a delayed check-in, then reads them back and prints PASS or FAIL per check. Run it again with the same email (`npm run verify -- <url> <email>`), for example after a redeploy, to check that the data survived and that re-sending added no duplicates.

## How it's organized

```
src/
├── server.js        Starts the API (picks the store, adds the demo account)
├── app.js           Express app: CORS, sign-in check, routes, error format
├── config.js        Settings from environment / .env
├── routes/          One file per area; thin, they validate and call the rest
├── validation.js    Request shapes (zod), mirroring the app's models.ts
├── auth.js          Passwords (scrypt), tokens, sessions
├── reports.js       Summary, activity, insights and daily health calculations
├── focus.js         The focus score formula
├── time.js          Time zones and calendar days (luxon)
├── demoData.js      Sample data for the demo account
└── store/           Storage interface (index.js) and the in-memory version
test/                node:test + supertest; "now" is pinned so dates are predictable
```

## Things to know

- **Sign-in.** Passwords are hashed with scrypt. Tokens are random, and only their SHA-256 is stored, so signing out takes effect immediately. Sessions last `SESSION_DAYS` (90). Sign-in errors don't reveal whether an email is registered. Sign-up and sign-in are limited to 10 tries per email and 300 per network address every 15 minutes, in memory, so a restart resets the counts.
- **Time zones.** The app sends the phone's time zone at sign-up and sign-in. Usage and health data are stored by the user's *local* date (usage also by hour); check-ins are timestamps grouped by the account's time zone.
- **Partial days.** Today's screen time and pickups are compared with the *same hours* of the previous 7 days, not their full totals.
- **Missing days** are skipped, not treated as zero, in averages and the focus trend.
- **The focus score formula is a placeholder** (`src/focus.js`), weighted on pickups, notifications and the longest stretch without unlocking. Tune it once there's real data.
- **Written insights** (the "What we noticed" cards) aren't generated yet; the endpoint returns an empty list and the app shows its empty state.
