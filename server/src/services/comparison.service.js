// "Why did cost change?" Pure functions over per-group totals; no database access.
//
// A group is { key, cost, quantity, unit }. quantity is null when it can't be
// compared (some rows lack PricingQuantity, or the group mixes units).
import { round } from '../utils/round.js';

const EPSILON = 0.005; // below half a cent counts as unchanged

/**
 * Splits a group's change into "we used more" (volume) and "it got pricier" (rate).
 *   volume = (q2 - q1) * p1
 *   rate   = (p2 - p1) * q2
 * volume + rate equals the cost change exactly. Returns null when the two
 * periods' quantities can't be compared.
 */
export function volumeRateSplit(base, current) {
  if (!base || !current) return null;
  const { quantity: q1, cost: c1 } = base;
  const { quantity: q2, cost: c2 } = current;
  if (q1 == null || q2 == null || q1 === 0 || q2 === 0) return null;
  if (!base.unit || base.unit !== current.unit) return null;
  const p1 = c1 / q1;
  const p2 = c2 / q2;
  return {
    unit: base.unit,
    baseQuantity: q1,
    currentQuantity: q2,
    baseUnitPrice: round(p1, 10),
    currentUnitPrice: round(p2, 10),
    volume: round((q2 - q1) * p1),
    rate: round((p2 - p1) * q2),
  };
}

function status(baseCost, currentCost, delta, inBase, inCurrent) {
  if (!inBase) return 'new';
  if (!inCurrent) return 'removed';
  if (Math.abs(delta) < EPSILON) return 'unchanged';
  return delta > 0 ? 'increased' : 'decreased';
}

const pct = (delta, base) => (base === 0 ? null : delta / Math.abs(base));

/**
 * Compares two periods' group totals.
 * Drivers are sorted by size of change; only the top `top` are listed and the
 * rest are summed into otherDelta, so drivers' deltas + otherDelta = total change.
 * Daily averages are included because periods may differ in length.
 */
export function compareGroups(baseGroups, currentGroups, { baseDays, currentDays, top = 10 }) {
  const baseByKey = new Map(baseGroups.map((g) => [g.key, g]));
  const currentByKey = new Map(currentGroups.map((g) => [g.key, g]));
  const keys = [...new Set([...baseByKey.keys(), ...currentByKey.keys()])];

  const drivers = keys.map((key) => {
    const b = baseByKey.get(key);
    const c = currentByKey.get(key);
    const baseCost = b?.cost ?? 0;
    const currentCost = c?.cost ?? 0;
    const delta = currentCost - baseCost;
    const baseAvg = baseCost / baseDays;
    const currentAvg = currentCost / currentDays;
    return {
      key,
      status: status(baseCost, currentCost, delta, Boolean(b), Boolean(c)),
      base: round(baseCost),
      current: round(currentCost),
      delta: round(delta),
      pctChange: round(pct(delta, baseCost), 6),
      dailyAvg: { base: round(baseAvg), current: round(currentAvg), delta: round(currentAvg - baseAvg) },
      split: volumeRateSplit(b, c),
    };
  });
  drivers.sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta) || String(x.key).localeCompare(String(y.key)));

  const baseTotal = baseGroups.reduce((s, g) => s + g.cost, 0);
  const currentTotal = currentGroups.reduce((s, g) => s + g.cost, 0);
  const totalDelta = currentTotal - baseTotal;
  const listed = drivers.slice(0, top);
  const otherDelta = drivers.slice(top).reduce((s, d) => s + d.delta, 0);
  const baseAvg = baseTotal / baseDays;
  const currentAvg = currentTotal / currentDays;

  return {
    base: { total: round(baseTotal), days: baseDays, dailyAvg: round(baseAvg) },
    current: { total: round(currentTotal), days: currentDays, dailyAvg: round(currentAvg) },
    change: {
      delta: round(totalDelta),
      pctChange: round(pct(totalDelta, baseTotal), 6),
      dailyAvgDelta: round(currentAvg - baseAvg),
      dailyAvgPctChange: round(pct(currentAvg - baseAvg, baseAvg), 6),
    },
    drivers: listed,
    otherDelta: round(otherDelta),
    driverCount: drivers.length,
  };
}
