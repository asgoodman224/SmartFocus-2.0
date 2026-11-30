/**
 * The numbers behind AI insights.
 *
 * Everything quantitative is computed here, deterministically, from the
 * account's stored data. The model only chooses which of these facts matter
 * and explains them; it must cite fact ids, and the server drops any insight
 * that cites a fact not in this list (see aiInsights.js). That keeps every
 * number the user sees traceable to their own data.
 *
 * Comparisons use complete days only: the current period is the `length`
 * days ending yesterday, compared with the `length` days before that.
 */
const { DateTime } = require('luxon');

const { dayApps, dayStats, getUsageDays } = require('./reports');
const time = require('./time');

const PERIOD_DAYS = { day: 7, week: 7, month: 28 };
/** Fewer complete days than this in the current period and we don't generate insights. */
const MIN_DAYS_WITH_DATA = 3;
/** Each side of a high/low split needs at least this many days. */
const MIN_SPLIT_SIDE = 2;
/**
 * Smaller differences are noise in a week of data, so those comparisons are
 * left out entirely rather than handed to the model to over-interpret.
 */
const MIN_RATING_DIFFERENCE = 0.4; // points on the 1-5 check-in scale
const MIN_SCORE_DIFFERENCE = 4; // focus score points (0-100)
const LATE_HOURS = new Set([22, 23, 0, 1]);
/** A check-in mood at or below this counts as a low-mood day. */
const LOW_MOOD = 2;
/** This many low-mood days in the period shows the support card. */
const LOW_MOOD_DAYS_FOR_SUPPORT = 3;

const sum = (values) => values.reduce((total, value) => total + value, 0);
const round1 = (n) => Math.round(n * 10) / 10;
const present = (value) => value !== null && value !== undefined;

function mean(values) {
  const list = values.filter(present);
  return list.length ? sum(list) / list.length : null;
}

function formatMinutes(minutes) {
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m / 60}h`;
}

function formatPct(change) {
  const n = Math.round(change);
  return n > 0 ? `+${n}%` : `${n}%`;
}

const pctChange = (current, previous) => (previous ? ((current - previous) / previous) * 100 : null);
const hourName = (hour) => DateTime.fromObject({ hour }).toFormat('h a');

/**
 * Splits days with both values into the lower and upper half by `xKey`
 * (the middle day is left out when the count is odd).
 */
function splitByMedian(rows, xKey, yKey) {
  const pairs = rows.filter((r) => present(r[xKey]) && present(r[yKey])).sort((a, b) => a[xKey] - b[xKey]);
  const half = Math.floor(pairs.length / 2);
  if (half < MIN_SPLIT_SIDE) return null;
  const low = pairs.slice(0, half);
  const high = pairs.slice(pairs.length - half);
  return {
    n: half,
    lowMax: low.at(-1)[xKey],
    highMin: high[0][xKey],
    lowY: mean(low.map((r) => r[yKey])),
    highY: mean(high.map((r) => r[yKey])),
  };
}

/** Loads the raw rows for both periods. */
async function loadRows(store, account, now, length) {
  const today = time.localToday(account.timezone, now);
  const last = time.addDays(today, -1);
  const first = time.addDays(today, -length);
  const previousFirst = time.addDays(first, -length);

  // Usage includes iPhone Screen Time days; health has steps and sleep (sleep under the morning it ended).
  const [usageDays, healthDays] = await Promise.all([
    getUsageDays(store, account.id, previousFirst, today),
    store.getHealthDays(account.id, previousFirst, today),
  ]);
  const [start, end] = time.utcBounds(account.timezone, previousFirst, today);
  const checkIns = await store.listCheckInsBetween(account.id, start, end);

  const usageByDate = new Map(usageDays.map((day) => [day.date, day]));
  const stepsByDate = new Map(healthDays.map((day) => [day.date, day.steps]));
  const sleepByDate = new Map(healthDays.map((day) => [day.date, day.sleepMinutes]));
  const checkInsByDate = new Map();
  for (const checkIn of checkIns) {
    const date = DateTime.fromJSDate(checkIn.createdAt, { zone: account.timezone }).toISODate();
    if (!checkInsByDate.has(date)) checkInsByDate.set(date, []);
    checkInsByDate.get(date).push(checkIn);
  }

  const rows = time.dateRange(previousFirst, today).map((date) => {
    const usage = usageByDate.get(date);
    const stats = usage ? dayStats(usage) : null;
    const dayCheckIns = checkInsByDate.get(date) ?? [];
    // Older check-ins have no anxiety or sleep quality; average the ones that do.
    const rating = (key) => {
      const values = dayCheckIns.map((c) => c[key]).filter(present);
      return values.length ? round1(mean(values)) : null;
    };
    return {
      date,
      weekday: time.weekdayLabel(date),
      screenMinutes: stats ? Math.round(stats.screenSeconds / 60) : null,
      pickups: stats ? stats.pickups : null,
      notifications: stats ? stats.notifications : null,
      focusScore: stats ? stats.focusScore : null,
      longestFocusMinutes: stats ? stats.longestFocusMinutes : null,
      steps: stepsByDate.get(date) ?? null,
      sleepMinutes: sleepByDate.get(date) ?? null,
      mood: rating('mood'),
      anxiety: rating('anxiety'),
      sleepQuality: rating('sleepQuality'),
      energy: rating('energy'),
      focus: rating('focus'),
      usage: usage ?? null,
    };
  });

  return {
    today,
    first,
    last,
    previous: rows.filter((r) => r.date < first),
    current: rows.filter((r) => r.date >= first && r.date <= last),
    todayRow: rows.find((r) => r.date === today),
  };
}

function buildFacts(current, previous, periodName, previousName) {
  const facts = [];
  const add = (topic, statement) => facts.push({ id: `F${facts.length + 1}`, topic, statement });
  const daysWith = (rows, key) => rows.filter((r) => present(r[key])).length;

  // Period-over-period averages.
  const averages = [
    ['screen time', 'screenMinutes', formatMinutes, 'average daily screen time'],
    ['pickups', 'pickups', (n) => String(Math.round(n)), 'average pickups per day'],
    ['notifications', 'notifications', (n) => String(Math.round(n)), 'average notifications per day'],
    ['focus score', 'focusScore', (n) => String(Math.round(n)), 'average focus score (0-100)'],
    ['steps', 'steps', (n) => Math.round(n).toLocaleString('en-US'), 'average steps per day'],
    ['phone-free time', 'longestFocusMinutes', formatMinutes, 'average longest phone-free stretch'],
    ['sleep', 'sleepMinutes', formatMinutes, 'average sleep per night'],
    ['mood', 'mood', (n) => `${round1(n)} out of 5`, 'average check-in mood'],
    ['anxiety', 'anxiety', (n) => `${round1(n)} out of 5`, 'average self-rated anxiety (1 = calm, 5 = very anxious)'],
    ['sleep quality', 'sleepQuality', (n) => `${round1(n)} out of 5`, 'average self-rated sleep quality'],
    ['energy', 'energy', (n) => `${round1(n)} out of 5`, 'average check-in energy'],
    ['self-rated focus', 'focus', (n) => `${round1(n)} out of 5`, 'average self-rated focus'],
  ];
  // Scores and ratings change in points; everything else in percent.
  const pointKeys = new Set(['focusScore', 'mood', 'anxiety', 'sleepQuality', 'energy', 'focus']);
  const formatPoints = (key, diff) => {
    const value = key === 'focusScore' ? Math.round(diff) : round1(diff);
    return `${value >= 0 ? '+' : ''}${value} points`;
  };
  for (const [topic, key, format, label] of averages) {
    if (daysWith(current, key) < MIN_DAYS_WITH_DATA) continue;
    const now = mean(current.map((r) => r[key]));
    let statement = `${label[0].toUpperCase()}${label.slice(1)} ${periodName}: ${format(now)} (${daysWith(current, key)} days of data).`;
    if (daysWith(previous, key) >= MIN_DAYS_WITH_DATA) {
      const before = mean(previous.map((r) => r[key]));
      statement += ` ${previousName[0].toUpperCase()}${previousName.slice(1)}: ${format(before)}`;
      const diff = now - before;
      const trend = Math.abs(diff) < 1e-9 ? 'unchanged' : diff > 0 ? 'UP' : 'DOWN';
      statement += pointKeys.has(key)
        ? ` (${trend}, ${formatPoints(key, diff)}).`
        : ` (${trend}, ${formatPct(pctChange(now, before))}).`;
    }
    add(topic, statement);
  }

  // How check-in ratings differ between high and low days of each signal.
  const splits = [
    ['mood vs screen time', 'screenMinutes', 'mood', 'screen time', formatMinutes, 'mood'],
    ['mood vs pickups', 'pickups', 'mood', 'pickups', String, 'mood'],
    ['mood vs steps', 'steps', 'mood', 'steps', (n) => n.toLocaleString('en-US'), 'mood'],
    ['energy vs steps', 'steps', 'energy', 'steps', (n) => n.toLocaleString('en-US'), 'energy'],
    ['self-rated focus vs notifications', 'notifications', 'focus', 'notifications', String, 'self-rated focus'],
    ['self-rated focus vs screen time', 'screenMinutes', 'focus', 'screen time', formatMinutes, 'self-rated focus'],
    ['energy vs phone-free time', 'longestFocusMinutes', 'energy', 'phone-free time', formatMinutes, 'energy'],
    ['mood vs sleep', 'sleepMinutes', 'mood', 'sleep the night before', formatMinutes, 'mood'],
    ['energy vs sleep', 'sleepMinutes', 'energy', 'sleep the night before', formatMinutes, 'energy'],
    ['anxiety vs screen time', 'screenMinutes', 'anxiety', 'screen time', formatMinutes, 'self-rated anxiety'],
    ['anxiety vs sleep', 'sleepMinutes', 'anxiety', 'sleep the night before', formatMinutes, 'self-rated anxiety'],
    ['anxiety vs steps', 'steps', 'anxiety', 'steps', (n) => n.toLocaleString('en-US'), 'self-rated anxiety'],
    ['sleep quality vs screen time', 'screenMinutes', 'sleepQuality', 'screen time', formatMinutes, 'self-rated sleep quality'],
  ];
  for (const [topic, xKey, yKey, xLabel, format, yLabel] of splits) {
    const split = splitByMedian(current, xKey, yKey);
    if (!split) continue;
    const high = round1(split.highY);
    const low = round1(split.lowY);
    if (Math.abs(high - low) < MIN_RATING_DIFFERENCE) continue;
    // The direction is spelled out so the writer can't get it backwards.
    const direction = high > low ? 'HIGHER' : 'LOWER';
    add(
      topic,
      `${yLabel[0].toUpperCase()}${yLabel.slice(1)} was ${direction} on days with more ${xLabel} ${periodName}: ` +
        `${high} out of 5 on the ${split.n} days with the most ${xLabel} (${format(split.highMin)} or more), ` +
        `versus ${low} out of 5 on the ${split.n} days with the least (${format(split.lowMax)} or less).`,
    );
  }

  // Focus score against steps (both measured, no check-in needed).
  const focusBySteps = splitByMedian(current, 'steps', 'focusScore');
  if (focusBySteps && Math.abs(Math.round(focusBySteps.highY) - Math.round(focusBySteps.lowY)) >= MIN_SCORE_DIFFERENCE) {
    const direction = focusBySteps.highY > focusBySteps.lowY ? 'HIGHER' : 'LOWER';
    add(
      'focus score vs steps',
      `Focus score was ${direction} on days with more steps ${periodName}: ${Math.round(focusBySteps.highY)} on the ` +
        `${focusBySteps.n} days with the most steps (${focusBySteps.highMin.toLocaleString('en-US')} or more), versus ` +
        `${Math.round(focusBySteps.lowY)} on the ${focusBySteps.n} days with the fewest (${focusBySteps.lowMax.toLocaleString('en-US')} or fewer).`,
    );
  }

  // App and time-of-day patterns.
  const appTotals = (rows) => {
    const byCategory = new Map();
    const byApp = new Map();
    const byHour = new Array(24).fill(0);
    let hourly = true; // false if any day lacks hourly detail (Screen Time days)
    for (const row of rows.filter((r) => r.usage)) {
      if (row.usage.summary) hourly = false;
      for (const app of dayApps(row.usage)) {
        byCategory.set(app.category, (byCategory.get(app.category) ?? 0) + app.seconds);
        byApp.set(app.appName, (byApp.get(app.appName) ?? 0) + app.seconds);
        if (app.hour !== null) byHour[app.hour] += app.seconds;
      }
    }
    return { byCategory, byApp, byHour, hourly, total: sum([...byApp.values()]) };
  };
  const nowApps = appTotals(current);
  const beforeApps = appTotals(previous);
  const usageDayCount = daysWith(current, 'screenMinutes');
  if (nowApps.total > 0 && usageDayCount >= MIN_DAYS_WITH_DATA) {
    const [topCategory, topCategorySeconds] = [...nowApps.byCategory].sort((a, b) => b[1] - a[1])[0];
    let statement = `${topCategory[0].toUpperCase()}${topCategory.slice(1)} apps were the largest category ${periodName}: ${Math.round((topCategorySeconds / nowApps.total) * 100)}% of screen time.`;
    if (beforeApps.total > 0) {
      const share = Math.round(((beforeApps.byCategory.get(topCategory) ?? 0) / beforeApps.total) * 100);
      statement += ` ${previousName[0].toUpperCase()}${previousName.slice(1)}: ${share}%.`;
    }
    add('app categories', statement);

    const [topApp, topAppSeconds] = [...nowApps.byApp].sort((a, b) => b[1] - a[1])[0];
    let appStatement = `Most-used app ${periodName}: ${topApp}, ${formatMinutes(topAppSeconds / 60 / usageDayCount)} per day on average.`;
    const beforeDays = daysWith(previous, 'screenMinutes');
    if (beforeApps.byApp.has(topApp) && beforeDays >= MIN_DAYS_WITH_DATA) {
      appStatement += ` ${previousName[0].toUpperCase()}${previousName.slice(1)}: ${formatMinutes(beforeApps.byApp.get(topApp) / 60 / beforeDays)} per day.`;
    }
    add('top app', appStatement);
  }
  // Time-of-day facts need hourly detail for every day.
  if (nowApps.total > 0 && nowApps.hourly && usageDayCount >= MIN_DAYS_WITH_DATA) {
    const peakHour = nowApps.byHour.indexOf(Math.max(...nowApps.byHour));
    add(
      'peak hour',
      `The busiest hour for phone use ${periodName} was ${hourName(peakHour)}–${hourName((peakHour + 1) % 24)}, with ${Math.round((nowApps.byHour[peakHour] / nowApps.total) * 100)}% of screen time.`,
    );

    const lateSeconds = sum(nowApps.byHour.filter((_, hour) => LATE_HOURS.has(hour)));
    add('late-night use', `${Math.round((lateSeconds / nowApps.total) * 100)}% of screen time ${periodName} was between 10 PM and 2 AM.`);
  }

  // Weekday pattern (needs repeats, so month view only in practice).
  const byWeekday = new Map();
  for (const row of current.filter((r) => present(r.focusScore))) {
    if (!byWeekday.has(row.weekday)) byWeekday.set(row.weekday, []);
    byWeekday.get(row.weekday).push(row.focusScore);
  }
  const weekdays = [...byWeekday].filter(([, scores]) => scores.length >= 2).map(([day, scores]) => [day, mean(scores)]);
  if (weekdays.length >= 4) {
    weekdays.sort((a, b) => b[1] - a[1]);
    const [bestDay, best] = weekdays[0];
    const [worstDay, worst] = weekdays.at(-1);
    add(
      'weekday focus',
      `Average focus score by weekday ${periodName}: highest on ${bestDay}s (${Math.round(best)}), lowest on ${worstDay}s (${Math.round(worst)}).`,
    );
  }

  // Check-in habit and low-mood days.
  const checkInDays = daysWith(current, 'mood');
  if (checkInDays > 0) {
    add('check-ins', `Checked in on ${checkInDays} of ${current.length} days ${periodName}.`);
    add('low-mood days', `Mood was ${LOW_MOOD} or lower on ${lowMoodDays(current)} of ${checkInDays} check-in days ${periodName}.`);
  }

  return facts;
}

function lowMoodDays(rows) {
  return rows.filter((r) => present(r.mood) && r.mood <= LOW_MOOD).length;
}

/**
 * True when recent check-ins show several low-mood days, so the app shows
 * where to find support. Decided here, not by the model, so it's predictable.
 */
async function needsSupport(store, account, now) {
  const today = time.localToday(account.timezone, now);
  const first = time.addDays(today, -6);
  const [start, end] = time.utcBounds(account.timezone, first, today);
  const byDate = new Map();
  for (const checkIn of await store.listCheckInsBetween(account.id, start, end)) {
    const date = DateTime.fromJSDate(checkIn.createdAt, { zone: account.timezone }).toISODate();
    byDate.set(date, [...(byDate.get(date) ?? []), checkIn.mood]);
  }
  const rows = [...byDate.values()].map((moods) => ({ mood: mean(moods) }));
  return lowMoodDays(rows) >= LOW_MOOD_DAYS_FOR_SUPPORT;
}

/**
 * The data an insight request is built from, or null when there isn't enough
 * yet. `days` is the current period plus today (marked partial).
 */
async function buildInsightData(store, account, now, range) {
  const length = PERIOD_DAYS[range] ?? 7;
  const { current, previous, todayRow, first, last } = await loadRows(store, account, now, length);
  const daysWithData = current.filter(
    (r) => present(r.screenMinutes) || present(r.steps) || present(r.mood) || present(r.sleepMinutes),
  ).length;
  if (daysWithData < MIN_DAYS_WITH_DATA) return null;

  const periodName = length === 7 ? 'in the last 7 days' : `in the last ${length} days`;
  const previousName = length === 7 ? 'the 7 days before' : `the ${length} days before`;
  const facts = buildFacts(current, previous, periodName, previousName);
  if (facts.length === 0) return null;

  const strip = ({ usage, ...row }) => row;
  return {
    period: { first, last, days: length },
    facts,
    days: [...current.map(strip), { ...strip(todayRow), partial: true }],
  };
}

module.exports = { buildInsightData, needsSupport, MIN_DAYS_WITH_DATA, LOW_MOOD_DAYS_FOR_SUPPORT };
