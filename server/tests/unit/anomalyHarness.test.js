import { describe, expect, it } from 'vitest';
import { buildDataset, HARNESS_DEFAULTS, runHarness } from '../../scripts/anomaly-harness.js';
import { mulberry32 } from '../../src/utils/random.js';

const report = runHarness({ seed: 42 });
const at = (threshold) => report.results.find((r) => r.threshold === threshold);

describe('seeded random numbers', () => {
  it('repeat for the same seed and differ between seeds', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const c = mulberry32(43);
    const first = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(first);
    expect([c(), c(), c()]).not.toEqual(first);
    expect(first.every((v) => v >= 0 && v < 1)).toBe(true);
  });
});

describe('anomaly harness (seed 42)', () => {
  it('is deterministic', () => {
    expect(runHarness({ seed: 42 })).toEqual(report);
  });

  it('builds the planned dataset', () => {
    const dataset = buildDataset({ ...HARNESS_DEFAULTS, seed: 42 });
    expect(dataset).toHaveLength(20);
    expect(dataset.filter((s) => s.flat)).toHaveLength(3);
    for (const s of dataset) {
      expect(s.costs).toHaveLength(120);
      expect(s.baseline).toBeGreaterThanOrEqual(20);
      expect(s.baseline).toBeLessThanOrEqual(500);
      for (const day of s.spikes.keys()) expect(day).toBeGreaterThanOrEqual(14);
    }
    // 5% of the 106 eligible days = 5 spikes per series; sizes rotate 1.5x, 2x, 3x.
    expect(report.spikes).toEqual({ total: 100, byMultiplier: { 1.5: 34, 2: 33, 3: 33 } });
  });

  it('reports every threshold, with rates between 0 and 1', () => {
    expect(report.results.map((r) => r.threshold)).toEqual([2.5, 3, 3.5, 4, 5]);
    for (const r of report.results) {
      expect(r.tp + r.fn).toBe(100);
      for (const v of [r.precision, r.recall, ...Object.values(r.recallByMultiplier)]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });

  it('recall never rises as the threshold rises', () => {
    for (let i = 1; i < report.results.length; i += 1) {
      expect(report.results[i].recall).toBeLessThanOrEqual(report.results[i - 1].recall);
    }
  });

  it('at the default threshold 3.5, catches 3x spikes and keeps false alarms low', () => {
    expect(at(3.5).recallByMultiplier[3]).toBeGreaterThanOrEqual(0.95);
    expect(at(3.5).precision).toBeGreaterThanOrEqual(0.8);
  });
});
