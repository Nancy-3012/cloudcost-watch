// Month-end projection against a budget. Pure: no database access.
import { round } from '../utils/round.js';

/**
 * projected = monthToDate + average of the recent daily costs * days left in the month
 *
 * Status compares projected spend with the budget:
 *   ok       below alertThresholdPct of the budget
 *   at_risk  from alertThresholdPct up to 100%
 *   over     above 100%
 *
 * @param {object} input
 * @param {number} input.monthToDate  cost from the 1st up to and including the as-of day
 * @param {number[]} input.recentDaily  daily costs used for the run rate (normally the last 7 days)
 * @param {number} input.daysElapsed  days from the 1st to the as-of day, inclusive
 * @param {number} input.daysInMonth
 * @param {number} input.budgetAmount
 * @param {number} [input.alertThresholdPct=80]
 */
export function projectMonthEnd({ monthToDate, recentDaily, daysElapsed, daysInMonth, budgetAmount, alertThresholdPct = 80 }) {
  const avgDaily = recentDaily.length === 0 ? 0 : recentDaily.reduce((s, v) => s + v, 0) / recentDaily.length;
  const daysRemaining = Math.max(0, daysInMonth - daysElapsed);
  const projected = monthToDate + avgDaily * daysRemaining;
  const projectedPct = (projected / budgetAmount) * 100;

  let status = 'ok';
  if (projectedPct > 100) status = 'over';
  else if (projectedPct >= alertThresholdPct) status = 'at_risk';

  return {
    monthToDate: round(monthToDate),
    avgDaily: round(avgDaily),
    daysElapsed,
    daysRemaining,
    projected: round(projected),
    monthToDatePct: round((monthToDate / budgetAmount) * 100, 2),
    projectedPct: round(projectedPct, 2),
    remaining: round(budgetAmount - projected),
    status,
  };
}
