/**
 * Focus score: a 0–100 summary of how fragmented a day's phone use was.
 *
 * PLACEHOLDER FORMULA. It is deliberately simple and transparent so it can be
 * replaced once there is real data to calibrate against. Every place that
 * needs a score calls `focusScore`, so changing it here changes it everywhere.
 *
 * Three parts, each scaled 0–1 and weighted:
 *   - Pickups (40):        fewer is better; 0 pickups → full marks, 150+ → none.
 *   - Notifications (20):  fewer is better; 0 → full marks, 300+ → none.
 *   - Longest focus (40):  the longest stretch without unlocking the phone;
 *                          90+ minutes → full marks.
 */

const PICKUPS = { weight: 40, ceiling: 150 };
const NOTIFICATIONS = { weight: 20, ceiling: 300 };
const LONGEST_FOCUS = { weight: 40, targetMinutes: 90 };

const clamp01 = (value) => Math.max(0, Math.min(1, value));

function focusScore({ pickups, notifications, longestFocusMinutes }) {
  // iPhone Screen Time reports no pickups, so there is no score for those days.
  if (pickups === null || pickups === undefined) return null;
  const parts = [[PICKUPS.weight, clamp01(1 - pickups / PICKUPS.ceiling)]];
  if (notifications !== null && notifications !== undefined) {
    parts.push([NOTIFICATIONS.weight, clamp01(1 - notifications / NOTIFICATIONS.ceiling)]);
  }
  if (longestFocusMinutes !== null && longestFocusMinutes !== undefined) {
    parts.push([LONGEST_FOCUS.weight, clamp01(longestFocusMinutes / LONGEST_FOCUS.targetMinutes)]);
  }
  // Unknown parts are left out and the rest rescaled to 0-100.
  const weight = parts.reduce((total, [w]) => total + w, 0);
  const earned = parts.reduce((total, [w, value]) => total + w * value, 0);
  return Math.round((earned / weight) * 100);
}

module.exports = { focusScore };
