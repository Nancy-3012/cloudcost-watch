import { Budget } from '../models/Budget.js';
import { CostRecord } from '../models/CostRecord.js';
import { HttpError } from '../utils/httpError.js';
import { addDays, dayKey, daysInclusive, eachDay, monthBounds } from '../utils/dates.js';
import { projectMonthEnd } from './forecast.service.js';

export const RUN_RATE_DAYS = 7;

export function listBudgets() {
  return Budget.find().sort({ name: 1, _id: 1 }).lean();
}

export async function createBudget(fields) {
  const doc = await Budget.create(normalise(fields));
  return doc.toObject();
}

// Load, change and save, so the model's "scopeValue unless total" check runs.
export async function updateBudget(id, fields) {
  const doc = await Budget.findById(id);
  if (!doc) throw new HttpError(404, `Budget ${id} not found`);
  doc.set(normalise(fields));
  await doc.save();
  return doc.toObject();
}

export async function deleteBudget(id) {
  const result = await Budget.deleteOne({ _id: id });
  if (result.deletedCount === 0) throw new HttpError(404, `Budget ${id} not found`);
}

// A "total" budget has no scope value; drop one if sent.
function normalise(fields) {
  return fields.scopeType === 'total' ? { ...fields, scopeValue: undefined } : fields;
}

function scopeFilter({ scopeType, scopeValue }) {
  if (scopeType === 'service') return { serviceName: scopeValue };
  if (scopeType === 'subAccount') return { subAccountName: scopeValue };
  return {};
}

async function dailyCosts(match) {
  const rows = await CostRecord.aggregate([
    { $match: match },
    {
      $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: '$chargePeriodStart', timezone: 'UTC' } },
        cost: { $sum: '$effectiveCost' },
      },
    },
  ]);
  return new Map(rows.map((r) => [r._id, r.cost]));
}

// Latest and earliest day with any cost in this currency (within `range` for the latest).
async function dataDays(currency, range) {
  const [latest] = await CostRecord.find({ currency, chargePeriodStart: { $gte: range.start, $lt: addDays(range.end, 1) } })
    .sort({ chargePeriodStart: -1 })
    .limit(1)
    .select('chargePeriodStart')
    .lean();
  const [earliest] = await CostRecord.find({ currency }).sort({ chargePeriodStart: 1 }).limit(1).select('chargePeriodStart').lean();
  const toDay = (r) => (r ? new Date(`${dayKey(r.chargePeriodStart)}T00:00:00Z`) : null);
  return { latest: toDay(latest), earliest: toDay(earliest) };
}

/**
 * Month-end projection for every budget.
 *
 * "As of" is the day the projection is made from. Imported bills are historical, so by
 * default it is the last day of the month that has data in the budget's currency;
 * `asOf` overrides it. The run rate is the average of the 7 days ending on that day
 * (days without rows count as $0), but never reaching back before the first day of data.
 */
export async function forecastBudgets({ month, asOf }) {
  const bounds = monthBounds(month);
  if (asOf && (asOf < bounds.start || asOf > bounds.end)) {
    throw new HttpError(400, `asOf must fall within ${month}`);
  }

  const budgets = await listBudgets();
  const daysCache = new Map();
  const results = [];

  for (const budget of budgets) {
    if (!daysCache.has(budget.currency)) daysCache.set(budget.currency, await dataDays(budget.currency, bounds));
    const { latest, earliest } = daysCache.get(budget.currency);
    const asOfDay = asOf ?? latest;

    if (!asOfDay || !earliest || earliest > asOfDay) {
      results.push({ budget, month, asOf: null, daysInMonth: bounds.days, status: 'no_data' });
      continue;
    }

    const runRateStart = [addDays(asOfDay, -(RUN_RATE_DAYS - 1)), earliest].reduce((a, b) => (a > b ? a : b));
    const from = runRateStart < bounds.start ? runRateStart : bounds.start;
    const costByDay = await dailyCosts({
      currency: budget.currency,
      ...scopeFilter(budget),
      chargePeriodStart: { $gte: from, $lt: addDays(asOfDay, 1) },
    });

    const cost = (d) => costByDay.get(d) ?? 0;
    const monthToDate = eachDay(bounds.start, asOfDay).reduce((s, d) => s + cost(d), 0);
    const recentDaily = eachDay(runRateStart, asOfDay).map(cost);

    results.push({
      budget,
      month,
      asOf: dayKey(asOfDay),
      daysInMonth: bounds.days,
      runRateDays: recentDaily.length,
      ...projectMonthEnd({
        monthToDate,
        recentDaily,
        daysElapsed: daysInclusive(bounds.start, asOfDay),
        daysInMonth: bounds.days,
        budgetAmount: budget.amount,
        alertThresholdPct: budget.alertThresholdPct,
      }),
    });
  }
  return { month, budgets: results };
}
