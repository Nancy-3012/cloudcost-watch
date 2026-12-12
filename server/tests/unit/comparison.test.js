import { describe, expect, it } from 'vitest';
import { compareGroups, volumeRateSplit } from '../../src/services/comparison.service.js';
import { daysInclusive, eachDay, parseDay } from '../../src/utils/dates.js';

const g = (key, cost, quantity = null, unit = null) => ({ key, cost, quantity, unit });

describe('volumeRateSplit', () => {
  it('splits a change into volume and rate that add up to the change', () => {
    // 100 h at $1 -> 120 h at $1.10: cost 100 -> 132
    const split = volumeRateSplit(g('EC2', 100, 100, 'Hours'), g('EC2', 132, 120, 'Hours'));
    expect(split.volume).toBeCloseTo(20, 10); // 20 more hours at the old $1
    expect(split.rate).toBeCloseTo(12, 10); // $0.10 more on 120 hours
    expect(split.volume + split.rate).toBeCloseTo(32, 10);
    expect(split).toMatchObject({ unit: 'Hours', baseUnitPrice: 1, currentUnitPrice: 1.1 });
  });

  it('is pure rate when usage is flat and pure volume when price is flat', () => {
    expect(volumeRateSplit(g('a', 10, 10, 'GB'), g('a', 15, 10, 'GB'))).toMatchObject({ volume: 0, rate: 5 });
    expect(volumeRateSplit(g('a', 10, 10, 'GB'), g('a', 15, 15, 'GB'))).toMatchObject({ volume: 5, rate: 0 });
  });

  it('returns null when quantities cannot be compared', () => {
    expect(volumeRateSplit(g('a', 10, 10, 'GB'), g('a', 15, 10, 'Hours'))).toBeNull(); // different units
    expect(volumeRateSplit(g('a', 10, null), g('a', 15, 10, 'GB'))).toBeNull(); // missing quantity
    expect(volumeRateSplit(g('a', 10, 0, 'GB'), g('a', 15, 10, 'GB'))).toBeNull(); // zero quantity
    expect(volumeRateSplit(undefined, g('a', 15, 10, 'GB'))).toBeNull(); // new group
  });
});

describe('compareGroups', () => {
  const base = [g('S3', 100), g('EC2', 200), g('RDS', 50), g('Old', 30)];
  const current = [g('S3', 160), g('EC2', 180), g('RDS', 50), g('New', 5)];
  const result = compareGroups(base, current, { baseDays: 30, currentDays: 30 });

  it('tags each group and sorts by size of change', () => {
    expect(result.drivers.map((d) => [d.key, d.status, d.delta])).toEqual([
      ['S3', 'increased', 60],
      ['Old', 'removed', -30],
      ['EC2', 'decreased', -20],
      ['New', 'new', 5],
      ['RDS', 'unchanged', 0],
    ]);
  });

  it('gives a null percentage for new groups and a real one otherwise', () => {
    const byKey = Object.fromEntries(result.drivers.map((d) => [d.key, d]));
    expect(byKey.New.pctChange).toBeNull();
    expect(byKey.S3.pctChange).toBeCloseTo(0.6, 10);
    expect(byKey.Old.pctChange).toBe(-1);
  });

  it('drivers add up to the total change', () => {
    expect(result.change.delta).toBe(15);
    expect(result.drivers.reduce((s, d) => s + d.delta, 0) + result.otherDelta).toBeCloseTo(result.change.delta, 10);
    expect(result.base.total).toBe(380);
    expect(result.current.total).toBe(395);
  });

  it('lists only the top N and sums the rest into otherDelta', () => {
    const small = compareGroups(base, current, { baseDays: 30, currentDays: 30, top: 2 });
    expect(small.drivers.map((d) => d.key)).toEqual(['S3', 'Old']);
    expect(small.otherDelta).toBe(-15);
    expect(small.driverCount).toBe(5);
  });

  it('compares daily averages when periods differ in length', () => {
    // Same $10/day, but the base period has 31 days and the current one 29.
    const r = compareGroups([g('RDS', 310)], [g('RDS', 290)], { baseDays: 31, currentDays: 29 });
    expect(r.drivers[0]).toMatchObject({ status: 'decreased', delta: -20, dailyAvg: { base: 10, current: 10, delta: 0 } });
    expect(r.change.dailyAvgDelta).toBe(0);
    expect(r.change.dailyAvgPctChange).toBe(0);
  });

  it('handles an empty base period', () => {
    const r = compareGroups([], [g('S3', 10)], { baseDays: 7, currentDays: 7 });
    expect(r.change).toMatchObject({ delta: 10, pctChange: null });
    expect(r.drivers[0].status).toBe('new');
  });
});

describe('dates', () => {
  it('parses real days only', () => {
    expect(parseDay('2024-09-01').toISOString()).toBe('2024-09-01T00:00:00.000Z');
    expect(parseDay('2024-02-30')).toBeNull();
    expect(parseDay('09/01/2024')).toBeNull();
  });

  it('counts and lists days inclusively', () => {
    expect(daysInclusive(parseDay('2024-08-01'), parseDay('2024-08-31'))).toBe(31);
    expect(eachDay(parseDay('2024-08-30'), parseDay('2024-09-02'))).toEqual([
      '2024-08-30',
      '2024-08-31',
      '2024-09-01',
      '2024-09-02',
    ]);
  });
});
