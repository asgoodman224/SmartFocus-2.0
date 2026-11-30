/**
 * In-memory implementation of the store (see ./index.js for the contract).
 * For development and tests only: everything is lost when the server stops.
 */
const { randomUUID } = require('node:crypto');

const { EmailTakenError } = require('./index');
const { studyIdFor } = require('./rows');

const newId = () => randomUUID().replaceAll('-', '');
// Callers get copies, so they can't change stored data by accident.
const copy = (value) => (value == null ? null : structuredClone(value));

function createMemoryStore() {
  const accounts = new Map();
  const sessions = new Map();
  const checkIns = new Map(); // accountId → CheckIn[]
  const dataSources = new Map(); // accountId → { sourceId: status }
  const usageDays = new Map(); // accountId → Map(date → UsageDay)
  const healthDays = new Map(); // accountId → Map(date → HealthDay)
  const wellnessDays = new Map(); // accountId → Map(date → WellnessDay)
  const devices = new Map(); // accountId → Map(installId → Device)
  const screenTimeReports = new Map(); // accountId → Map("date group minutes" → report)

  const listFor = (map, accountId, empty) => {
    if (!map.has(accountId)) map.set(accountId, empty());
    return map.get(accountId);
  };

  return {
    async getAccount(accountId) {
      return copy(accounts.get(accountId));
    },

    async getAccountByEmail(email) {
      return copy([...accounts.values()].find((account) => account.email === email));
    },

    async createAccount({ email, passwordHash, timezone, id = newId() }) {
      if ([...accounts.values()].some((account) => account.email === email)) {
        throw new EmailTakenError(email);
      }
      const account = { id, studyId: studyIdFor(id), email, passwordHash, timezone, screenTimeTokenHash: null };
      accounts.set(id, account);
      return copy(account);
    },

    async updateAccount(accountId, changes) {
      const account = accounts.get(accountId);
      if (!account) throw new Error(`No account ${accountId}`);
      if (changes.passwordHash !== undefined) account.passwordHash = changes.passwordHash;
      if (changes.timezone !== undefined) account.timezone = changes.timezone;
      if (changes.screenTimeTokenHash !== undefined) account.screenTimeTokenHash = changes.screenTimeTokenHash;
      return copy(account);
    },

    async createSession(session) {
      sessions.set(session.tokenHash, copy(session));
    },

    async getSession(tokenHash) {
      return copy(sessions.get(tokenHash));
    },

    async deleteSession(tokenHash) {
      sessions.delete(tokenHash);
    },

    async createCheckIn(accountId, fields) {
      const { localDay, ...rest } = fields; // stored for analysis only, never returned
      const list = listFor(checkIns, accountId, () => []);
      // A check-in the phone already sent (same clientId) is returned, not saved again.
      const existing = rest.clientId != null && list.find((c) => c.clientId === rest.clientId);
      if (existing) return copy(existing);
      const checkIn = { id: newId(), ...rest };
      // Optional fields are left out rather than stored as empty.
      if (!checkIn.note) delete checkIn.note;
      for (const key of ['kind', 'sleepQuality', 'anxiety', 'clientId']) {
        if (checkIn[key] == null) delete checkIn[key];
      }
      list.push(checkIn);
      return copy(checkIn);
    },

    async listCheckIns(accountId, limit) {
      const all = listFor(checkIns, accountId, () => []);
      return copy([...all].sort((a, b) => b.createdAt - a.createdAt).slice(0, limit));
    },

    async listCheckInsBetween(accountId, start, end) {
      const all = listFor(checkIns, accountId, () => []);
      return copy(all.filter((c) => c.createdAt >= start && c.createdAt < end));
    },

    async getDataSourceStatuses(accountId) {
      return copy(listFor(dataSources, accountId, () => ({})));
    },

    async setDataSourceStatus(accountId, sourceId, status) {
      listFor(dataSources, accountId, () => ({}))[sourceId] = status;
    },

    async replaceUsageDay(accountId, day) {
      listFor(usageDays, accountId, () => new Map()).set(day.date, copy(day));
    },

    async getUsageDays(accountId, firstDate, lastDate) {
      const days = listFor(usageDays, accountId, () => new Map());
      return copy([...days.values()].filter((d) => d.date >= firstDate && d.date <= lastDate));
    },

    async addScreenTimeReport(accountId, { date, group, minutes, sentBy }) {
      const reports = listFor(screenTimeReports, accountId, () => new Map());
      const key = `${date} ${group} ${minutes}`;
      if (!reports.has(key)) reports.set(key, { date, group, minutes, sentBy, receivedAt: new Date() });
    },

    async getScreenTimeDays(accountId, firstDate, lastDate) {
      const byDay = new Map();
      for (const { date, group, minutes } of listFor(screenTimeReports, accountId, () => new Map()).values()) {
        if (date < firstDate || date > lastDate) continue;
        if (!byDay.has(date)) byDay.set(date, { date, groups: {} });
        const groups = byDay.get(date).groups;
        groups[group] = Math.max(groups[group] ?? 0, minutes);
      }
      return [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
    },

    async exportRows() {
      throw new Error('Exports need a database: set DATABASE_URL.');
    },

    async replaceHealthDay(accountId, day) {
      listFor(healthDays, accountId, () => new Map()).set(day.date, copy({ sleepStart: null, sleepEnd: null, ...day }));
    },

    async getHealthDays(accountId, firstDate, lastDate) {
      const days = listFor(healthDays, accountId, () => new Map());
      return copy([...days.values()].filter((d) => d.date >= firstDate && d.date <= lastDate));
    },

    async replaceWellnessDay(accountId, day) {
      listFor(wellnessDays, accountId, () => new Map()).set(day.date, copy(day));
    },

    async getWellnessDays(accountId, firstDate, lastDate) {
      const days = listFor(wellnessDays, accountId, () => new Map());
      return copy([...days.values()].filter((d) => d.date >= firstDate && d.date <= lastDate));
    },

    async saveDevice(accountId, device) {
      const list = listFor(devices, accountId, () => new Map());
      const now = new Date();
      const firstSeenAt = list.get(device.installId)?.firstSeenAt ?? now;
      const blank = { manufacturer: null, model: null, osVersion: null, appVersion: null };
      list.set(device.installId, { ...blank, ...copy(device), firstSeenAt, lastSeenAt: now });
    },

    async listDevices(accountId) {
      const list = listFor(devices, accountId, () => new Map());
      return copy([...list.values()].sort((a, b) => b.lastSeenAt - a.lastSeenAt));
    },
  };
}

module.exports = { createMemoryStore };
