import { describe, expect, it } from 'vitest';
import { DEFAULTS, detectAnomalies } from '../../src/services/anomaly.service.js';
import { mad, median } from '../../src/utils/stats.js';

// A noisy ~$100/day series: median 100, MAD 2.
const NOISY = [100, 103, 98, 104, 99, 102, 97, 100, 103, 98, 104, 99, 102, 97];
const flat = (value, days) => Array(days).fill(value);

describe('stats', () => {
  it('median handles odd, even and unsorted input', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });

  it('MAD is the median distance from the median', () => {
    expect(mad([1, 2, 3, 4, 100])).toBe(1); // the outlier barely moves it
    expect(mad(flat(75, 5))).toBe(0);
    expect(median(NOISY)).toBe(100);
    expect(mad(NOISY)).toBe(2);
  });
});

describe('detectAnomalies', () => {
  it('uses the planned defaults', () => {
    expect(DEFAULTS).toEqual({ threshold: 3.5, window: 14, minHistory: 7, fallbackPct: 0.5, dollarFloor: 10 });
  });

  describe('Rule A: robust z-score when MAD > 0', () => {
    it('flags a spike, reporting the baseline and z-score', () => {
      // 0.6745 * (200 - 100) / 2 = 33.725
      expect(detectAnomalies([...NOISY, 200])).toEqual([
        {
          index: 14,
          actualCost: 200,
          median: 100,
          mad: 2,
          robustZ: 33.725,
          pctOverMedian: 1,
          method: 'robust_z',
          severity: 'high',
        },
      ]);
    });

    it('does not flag at or below the threshold', () => {
      // Both are over the $10 floor, so only the threshold decides:
      // z = 0.6745 * 10.5 / 2 = 3.54 -> flagged; z = 0.6745 * 10.3 / 2 = 3.47 -> not flagged
      expect(detectAnomalies([...NOISY, 110.5])).toHaveLength(1);
      expect(detectAnomalies([...NOISY, 110.5])[0].severity).toBe('medium');
      expect(detectAnomalies([...NOISY, 110.3])).toHaveLength(0);
    });

    it('needs the spike to be more than $10 above the median', () => {
      // Tiny service: median 1, MAD 0.1; $9 above is a huge z but under the dollar floor.
      const tiny = [1, 1.1, 0.9, 1, 1.1, 0.9, 1, 1.1, 0.9, 1];
      expect(detectAnomalies([...tiny, 10])).toEqual([]);
      expect(detectAnomalies([...tiny, 11.5])).toHaveLength(1);
    });

    it('ignores drops in cost', () => {
      expect(detectAnomalies([...NOISY, 0])).toEqual([]);
    });

    it('honours a custom threshold', () => {
      // z = 0.6745 * 15 / 2 = 5.06
      expect(detectAnomalies([...NOISY, 115], { threshold: 5 })).toHaveLength(1);
      expect(detectAnomalies([...NOISY, 115], { threshold: 5.1 })).toHaveLength(0);
    });
  });

  describe('Rule B: MAD = 0', () => {
    it('flags a flat series more than 50% over its median', () => {
      expect(detectAnomalies([...flat(75, 14), 120])).toEqual([
        expect.objectContaining({ method: 'pct_over_median', robustZ: null, pctOverMedian: 0.6, severity: 'medium' }),
      ]);
      expect(detectAnomalies([...flat(75, 14), 112])).toEqual([]); // 49% over
    });

    it('flags new spend on a service that cost nothing', () => {
      expect(detectAnomalies([...flat(0, 10), 50])).toEqual([
        expect.objectContaining({ method: 'new_spend', median: 0, pctOverMedian: null, robustZ: null, severity: 'high' }),
      ]);
      expect(detectAnomalies([...flat(0, 10), 9])).toEqual([]); // under the dollar floor
    });
  });

  describe('history and window', () => {
    it('skips days with fewer than 7 earlier days', () => {
      expect(detectAnomalies([...flat(10, 6), 500])).toEqual([]);
      expect(detectAnomalies([...flat(10, 7), 500])).toHaveLength(1);
    });

    it('only looks at the previous 14 days', () => {
      // Old days at $1,000 fall out of the window; the last 14 are ~$100.
      const series = [...flat(1000, 10), ...NOISY, 200];
      expect(detectAnomalies(series).map((a) => a.index)).toContain(series.length - 1);
    });

    it('a spike in the window does not hide the next one (the reason for median/MAD)', () => {
      const series = [...NOISY, 300, 101, 99, 100, 300];
      const indexes = detectAnomalies(series).map((a) => a.index);
      expect(indexes).toEqual([14, 18]);
    });
  });
});
