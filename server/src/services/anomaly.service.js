// Daily cost spikes per service.
//
// detectAnomalies() is pure: it takes one service's daily costs and returns the
// flagged days. The harness (scripts/anomaly-harness.js) calls the same function.
// The rest of this file reads the series from MongoDB and stores the results.
import { Anomaly } from '../models/Anomaly.js';
import { CostRecord } from '../models/CostRecord.js';
import { HttpError } from '../utils/httpError.js';
import { addDays, dayKey, eachDay, parseDay } from '../utils/dates.js';
import { mad as madOf, median as medianOf } from '../utils/stats.js';
import { round } from '../utils/round.js';

export const DEFAULTS = Object.freeze({
  threshold: 3.5, // robust z-score above which a day is flagged (Rule A)
  window: 14, // days of history each day is compared with
  minHistory: 7, // fewer prior days than this: no baseline yet, skip
  fallbackPct: 0.5, // Rule B: flag when 50% over a flat (MAD = 0) median
  dollarFloor: 10, // never flag a day less than $10 above its median
});

// 0.6745 makes MAD comparable to a standard deviation for normally distributed data.
const MAD_SCALE = 0.6745;

/**
 * @param {number[]} costs one service's cost per day, oldest first, one entry per
 *   calendar day with no gaps (days without spend are 0)
 * @returns {{ index, actualCost, median, mad, robustZ, pctOverMedian, method, severity }[]}
 *
 * For each day with at least `minHistory` prior days, take the previous `window` days:
 * - Rule A (MAD > 0):  robustZ = 0.6745 * (x - median) / MAD; flag if robustZ > threshold.
 * - Rule B (MAD = 0, median > 0): flag if (x - median) / median > fallbackPct.
 * - Rule B (MAD = 0, median <= 0): flag as new spend.
 * Every rule also needs x - median > dollarFloor, so only increases are flagged.
 * Severity is "high" when x is at least twice the median (or the median is <= 0).
 */
export function detectAnomalies(costs, options = {}) {
  const { threshold, window, minHistory, fallbackPct, dollarFloor } = { ...DEFAULTS, ...options };
  const found = [];

  for (let i = minHistory; i < costs.length; i += 1) {
    const history = costs.slice(Math.max(0, i - window), i);
    const x = costs[i];
    const median = medianOf(history);
    const diff = x - median;
    if (!(diff > dollarFloor)) continue;

    const mad = madOf(history, median);
    const pctOverMedian = median > 0 ? diff / median : null;
    let method;
    let robustZ = null;

    if (mad > 0) {
      robustZ = (MAD_SCALE * diff) / mad;
      if (robustZ <= threshold) continue;
      method = 'robust_z';
    } else if (median > 0) {
      if (pctOverMedian <= fallbackPct) continue;
      method = 'pct_over_median';
    } else {
      method = 'new_spend';
    }

    found.push({
      index: i,
      actualCost: round(x),
      median: round(median),
      mad: round(mad),
      robustZ: robustZ === null ? null : round(robustZ, 4),
      pctOverMedian: pctOverMedian === null ? null : round(pctOverMedian, 4),
      method,
      severity: median <= 0 || x >= 2 * median ? 'high' : 'medium',
    });
  }
  return found;
}

/**
 * Daily cost per service in one currency, as gap-free series: each service runs from
 * its first to its last day with spend in the range, and missing days are 0.
 */
export async function dailySeriesByService({ from, to, currency }) {
  const rows = await CostRecord.aggregate([
    { $match: { currency, chargePeriodStart: { $gte: from, $lt: addDays(to, 1) } } },
    {
      $group: {
        _id: {
          key: { $ifNull: ['$serviceName', '(none)'] },
          day: { $dateToString: { format: '%Y-%m-%d', date: '$chargePeriodStart', timezone: 'UTC' } },
        },
        cost: { $sum: '$effectiveCost' },
      },
    },
  ]);

  const byKey = new Map();
  for (const { _id, cost } of rows) {
    if (!byKey.has(_id.key)) byKey.set(_id.key, new Map());
    byKey.get(_id.key).set(_id.day, cost);
  }

  return [...byKey].map(([key, costByDay]) => {
    const days = [...costByDay.keys()].sort();
    const dates = eachDay(parseDay(days[0]), parseDay(days.at(-1)));
    return { key, dates, costs: dates.map((d) => costByDay.get(d) ?? 0) };
  });
}

/**
 * Runs detection for the days an import covers and upserts the results, one per
 * (date, dimension, key), so running it again changes nothing. The 14 days before the
 * import are read too, so its first days have a baseline when earlier data exists.
 * Returns the number of anomalies found in the import's period.
 */
export async function runAnomalyDetection(importDoc, options = {}) {
  const { _id: importId, currency, periodStart, periodEnd } = importDoc;
  if (!currency || !periodStart || !periodEnd) return 0;

  const window = options.window ?? DEFAULTS.window;
  const fromDay = parseDay(dayKey(periodStart));
  const toDay = parseDay(dayKey(periodEnd));
  const series = await dailySeriesByService({ from: addDays(fromDay, -window), to: toDay, currency });

  const ops = [];
  for (const { key, dates, costs } of series) {
    for (const a of detectAnomalies(costs, options)) {
      const date = parseDay(dates[a.index]);
      if (date < fromDay) continue; // belongs to an earlier import's period
      const { index, ...fields } = a;
      ops.push({
        updateOne: {
          filter: { date, dimension: 'serviceName', key },
          update: { $set: { ...fields, importId } },
          upsert: true,
        },
      });
    }
  }
  if (ops.length > 0) await Anomaly.bulkWrite(ops);
  return ops.length;
}

/** Read-only list, newest first. */
export async function listAnomalies({ from, to, key, severity, limit = 200 }) {
  const filter = {};
  if (from || to) {
    filter.date = {};
    if (from) filter.date.$gte = from;
    if (to) filter.date.$lt = addDays(to, 1);
  }
  if (key) filter.key = key;
  if (severity) filter.severity = severity;
  if (from && to && from > to) throw new HttpError(400, 'from must not be after to');
  return Anomaly.find(filter).sort({ date: -1, key: 1 }).limit(limit).lean();
}
