import { costSummary, groupTotals, resolveCurrency } from '../services/costQuery.service.js';
import { compareGroups } from '../services/comparison.service.js';
import { dayKey, daysInclusive } from '../utils/dates.js';

const period = (from, to) => ({ from: dayKey(from), to: dayKey(to), days: daysInclusive(from, to) });

export async function summaryHandler(req, res) {
  const summary = await costSummary(req.validated.query);
  res.json({ ...summary, from: dayKey(summary.from), to: dayKey(summary.to) });
}

export async function compareHandler(req, res) {
  const { baseFrom, baseTo, curFrom, curTo, groupBy, top, currency } = req.validated.query;
  const basePeriod = { from: baseFrom, to: baseTo, groupBy };
  const currentPeriod = { from: curFrom, to: curTo, groupBy };

  const resolved = await resolveCurrency([basePeriod, currentPeriod], currency);
  const [baseGroups, currentGroups] = await Promise.all([
    groupTotals(basePeriod, resolved),
    groupTotals(currentPeriod, resolved),
  ]);
  const result = compareGroups(baseGroups, currentGroups, {
    baseDays: daysInclusive(baseFrom, baseTo),
    currentDays: daysInclusive(curFrom, curTo),
    top,
  });

  res.json({
    groupBy,
    currency: resolved,
    basePeriod: period(baseFrom, baseTo),
    currentPeriod: period(curFrom, curTo),
    ...result,
  });
}
