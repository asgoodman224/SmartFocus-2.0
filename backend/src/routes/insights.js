const express = require('express');

const { needsSupport } = require('../insightFacts');
const reports = require('../reports');
const { parse, schemas } = require('../validation');

module.exports = function insightRoutes({ store, now, requireAccount, insights }) {
  const router = express.Router();

  router.get('/', requireAccount, async (req, res) => {
    const { range = 'week' } = parse(schemas.timeRange, req.query);
    const at = now();
    const [report, written, showSupport] = await Promise.all([
      reports.insightsReport(store, req.account, at, range),
      insights.get(store, req.account, at, range),
      needsSupport(store, req.account, at),
    ]);
    // insightsStatus tells the app whether AI insights are still being written;
    // showSupportResources is true after several low-mood check-ins this week.
    res.json({ ...report, insights: written.insights, insightsStatus: written.status, showSupportResources: showSupport });
  });

  return router;
};
