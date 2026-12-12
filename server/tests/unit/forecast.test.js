import { describe, expect, it } from 'vitest';
import { projectMonthEnd } from '../../src/services/forecast.service.js';
import { monthBounds } from '../../src/utils/dates.js';

const base = { monthToDate: 1000, recentDaily: [100, 100, 100, 100, 100, 100, 100], daysElapsed: 10, daysInMonth: 30 };

describe('projectMonthEnd', () => {
  it('adds the recent daily average for each remaining day', () => {
    // 1000 + 100 * 20 = 3000
    expect(projectMonthEnd({ ...base, budgetAmount: 5000 })).toEqual({
      monthToDate: 1000,
      avgDaily: 100,
      daysElapsed: 10,
      daysRemaining: 20,
      projected: 3000,
      monthToDatePct: 20,
      projectedPct: 60,
      remaining: 2000,
      status: 'ok',
    });
  });

  it.each([
    [3751, 'ok'], // 79.98%
    [3750, 'at_risk'], // exactly 80%
    [3000, 'at_risk'], // exactly 100%
    [2999, 'over'], // 100.03%
  ])('with a budget of %d the status is %s', (budgetAmount, status) => {
    expect(projectMonthEnd({ ...base, budgetAmount }).status).toBe(status);
  });

  it('uses the budget’s own alert threshold', () => {
    expect(projectMonthEnd({ ...base, budgetAmount: 5000, alertThresholdPct: 50 }).status).toBe('at_risk');
  });

  it('projects the actual spend once the month is over', () => {
    const r = projectMonthEnd({ ...base, daysElapsed: 30, budgetAmount: 900 });
    expect(r).toMatchObject({ daysRemaining: 0, projected: 1000, status: 'over', remaining: -100 });
  });

  it('treats no recent data as a zero run rate', () => {
    expect(projectMonthEnd({ ...base, recentDaily: [], budgetAmount: 5000 })).toMatchObject({ avgDaily: 0, projected: 1000 });
  });
});

describe('monthBounds', () => {
  it('knows month lengths, including leap years', () => {
    expect(monthBounds('2024-02').days).toBe(29);
    expect(monthBounds('2023-02').days).toBe(28);
    expect(monthBounds('2024-09')).toEqual({
      start: new Date('2024-09-01T00:00:00Z'),
      end: new Date('2024-09-30T00:00:00Z'),
      days: 30,
    });
    expect(monthBounds('2024-13')).toBeNull();
    expect(monthBounds('Sept')).toBeNull();
  });
});
