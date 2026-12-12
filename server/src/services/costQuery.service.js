// MongoDB aggregations over CostRecord. The maths on their results lives in the pure services.
import { CostRecord } from '../models/CostRecord.js';
import { HttpError } from '../utils/httpError.js';
import { addDays, daysInclusive, eachDay } from '../utils/dates.js';
import { round } from '../utils/round.js';

// Dimensions the API may group by.
export const GROUP_BY_FIELDS = ['serviceName', 'serviceCategory', 'subAccountName', 'regionId', 'chargeCategory', 'provider'];
// Label for rows with no value in the grouped field.
export const NO_VALUE = '(none)';

// A period is whole UTC days: from 00:00 on `from` to the end of `to`.
function periodMatch({ from, to }, currency) {
  const match = { chargePeriodStart: { $gte: from, $lt: addDays(to, 1) } };
  if (currency) match.currency = currency;
  return match;
}

/**
 * Costs in different currencies can't be added up. Uses the requested currency,
 * or the only one in the periods; throws 400 if there are several to choose from.
 */
export async function resolveCurrency(periods, requested) {
  if (requested) return requested;
  const currencies = await CostRecord.distinct('currency', { $or: periods.map((p) => periodMatch(p)) });
  if (currencies.length > 1) {
    currencies.sort();
    throw new HttpError(
      400,
      `The selected dates contain more than one currency (${currencies.join(', ')}); choose one with ?currency=`,
      { currencies },
    );
  }
  return currencies[0] ?? null;
}

const groupKey = (groupBy) => ({ $ifNull: [`$${groupBy}`, NO_VALUE] });

/** Total, a daily series (missing days as 0) and the top-N groups for one period. */
export async function costSummary({ from, to, groupBy = 'serviceName', top = 10, currency }) {
  const resolved = await resolveCurrency([{ from, to }], currency);
  const [result] = await CostRecord.aggregate([
    { $match: periodMatch({ from, to }, resolved) },
    {
      $facet: {
        total: [{ $group: { _id: null, cost: { $sum: '$effectiveCost' }, rows: { $sum: 1 } } }],
        daily: [
          {
            $group: {
              _id: { $dateToString: { format: '%Y-%m-%d', date: '$chargePeriodStart', timezone: 'UTC' } },
              cost: { $sum: '$effectiveCost' },
            },
          },
        ],
        groups: [{ $group: { _id: groupKey(groupBy), cost: { $sum: '$effectiveCost' } } }, { $sort: { cost: -1, _id: 1 } }],
      },
    },
  ]);

  const total = result.total[0]?.cost ?? 0;
  const dailyByDay = new Map(result.daily.map((d) => [d._id, d.cost]));
  const topGroups = result.groups.slice(0, top);
  const other = result.groups.slice(top).reduce((s, g) => s + g.cost, 0);

  return {
    from,
    to,
    days: daysInclusive(from, to),
    currency: resolved,
    groupBy,
    total: round(total),
    rows: result.total[0]?.rows ?? 0,
    daily: eachDay(from, to).map((date) => ({ date, cost: round(dailyByDay.get(date) ?? 0) })),
    top: topGroups.map((g) => ({ key: g._id, cost: round(g.cost), share: total === 0 ? null : round(g.cost / total, 6) })),
    otherCost: round(other),
    groupCount: result.groups.length,
  };
}

/**
 * Cost per group for one period, with the pricing quantity when it can be compared:
 * every row in the group has PricingQuantity and they all share one PricingUnit.
 */
export async function groupTotals({ from, to, groupBy }, currency) {
  const groups = await CostRecord.aggregate([
    { $match: periodMatch({ from, to }, currency) },
    {
      $group: {
        _id: groupKey(groupBy),
        cost: { $sum: '$effectiveCost' },
        rows: { $sum: 1 },
        quantityRows: { $sum: { $cond: [{ $eq: [{ $type: '$pricingQuantity' }, 'missing'] }, 0, 1] } },
        quantity: { $sum: { $ifNull: ['$pricingQuantity', 0] } },
        units: { $addToSet: '$pricingUnit' },
      },
    },
  ]);
  return groups.map((g) => {
    const units = g.units.filter((u) => u != null);
    const comparable = g.quantityRows === g.rows && units.length === 1;
    return { key: g._id, cost: g.cost, quantity: comparable ? g.quantity : null, unit: comparable ? units[0] : null };
  });
}
