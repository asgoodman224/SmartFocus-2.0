const express = require('express');

const auth = require('../auth');
const time = require('../time');
const { HttpError, parse, schemas } = require('../validation');

/** How far back the app may re-send Screen Time milestones. */
const RESEND_DAYS = 7;

/**
 * The iPhone's Screen Time monitor sends a fixed request that may arrive
 * without headers, so its JSON body is parsed whatever the Content-Type and
 * its key may come in the body instead of the Authorization header.
 */
const parseAnyJson = express.json({ limit: '1kb', type: () => true });
function monitorRequest(req, res, next) {
  parseAnyJson(req, res, (err) => {
    if (err) return next(err);
    const key = req.body?.key;
    if (!req.get('authorization') && typeof key === 'string') req.headers.authorization = `Bearer ${key}`;
    next();
  });
}

/**
 * The local day a milestone without a date belongs to. The monitor can't
 * date its reports, and one sent just before midnight may arrive just after:
 * more minutes than have passed since midnight can only be yesterday's.
 */
function milestoneDay(timezone, now, minutes) {
  const local = time.localNow(timezone, now);
  const minutesToday = local.hour * 60 + local.minute;
  const today = local.toISODate();
  return minutes > minutesToday + 1 ? time.addDays(today, -1) : today;
}

/**
 * iPhone Screen Time (Apple's Device Activity API). Apple never gives apps
 * raw usage: a monitor extension on the phone is told when a group of apps
 * passes a milestone (15 min, 30 min, ...) and posts it here. The app also
 * re-sends recorded milestones when it opens, in case a post was lost.
 */
module.exports = function screenTimeRoutes({ store, now, requireAccount }) {
  const router = express.Router();

  /** One milestone: `group` reached `minutes` today, or on `date` when the app re-sends it. */
  router.post('/usage', monitorRequest, requireAccount, async (req, res) => {
    const { group, minutes, date: sentDate } = parse(schemas.screenTimeUsage, req.body);
    const { timezone } = req.account;
    const today = time.localToday(timezone, now());
    const date = sentDate ?? milestoneDay(timezone, now(), minutes);
    if (date > today) throw new HttpError(422, 'Date is in the future.');
    if (date < time.addDays(today, -RESEND_DAYS)) {
      throw new HttpError(422, `Only the last ${RESEND_DAYS} days can be sent.`);
    }
    await store.addScreenTimeReport(req.account.id, { date, group, minutes, sentBy: sentDate ? 'app' : 'monitor' });
    await store.setDataSourceStatus(req.account.id, 'appUsage', 'connected');
    res.status(204).end();
  });

  /**
   * Creates the key the phone's Screen Time monitor sends as its bearer token
   * (it runs outside the app, without the sign-in). A new key revokes the old one.
   */
  router.post('/key', requireAccount, async (req, res) => {
    if (req.account.screenTimeTokenHash) await store.deleteSession(req.account.screenTimeTokenHash);
    const { token, tokenHash } = await auth.startLongLivedSession(store, req.account, now());
    await store.updateAccount(req.account.id, { screenTimeTokenHash: tokenHash });
    res.status(201).json({ key: token });
  });

  return router;
};
