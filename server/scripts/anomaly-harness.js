// Measures how well anomaly detection finds known spikes.
//
//   npm run harness -- --seed 42
//
// Builds seeded random daily cost series, multiplies chosen days by 1.5x, 2x or 3x,
// runs the app's own detectAnomalies() at several thresholds, and reports precision
// and recall overall and per spike size. Same seed, same numbers.
import { pathToFileURL } from 'node:url';
import { detectAnomalies } from '../src/services/anomaly.service.js';
import { mulberry32, normal, uniform } from '../src/utils/random.js';

export const HARNESS_DEFAULTS = Object.freeze({
  seed: 42,
  thresholds: [2.5, 3, 3.5, 4, 5],
  series: 20, // services
  days: 120, // days per service
  flatSeries: 3, // series with no noise at all, so MAD = 0 (Rule B)
  baselineMin: 20, // $/day
  baselineMax: 500,
  noise: 0.1, // noise sd as a fraction of the baseline
  firstSpikeDay: 14, // spikes only after the first two weeks
  spikeRate: 0.05, // share of eligible days that get a spike
  multipliers: [1.5, 2, 3],
});

const cents = (v) => Math.round(v * 100) / 100;

// Picks `count` distinct integers from [from, to) with a partial Fisher-Yates shuffle.
function sampleDays(rng, from, to, count) {
  const days = Array.from({ length: to - from }, (_, i) => from + i);
  for (let i = 0; i < count; i += 1) {
    const j = i + Math.floor(rng() * (days.length - i));
    [days[i], days[j]] = [days[j], days[i]];
  }
  return days.slice(0, count).sort((a, b) => a - b);
}

/** Builds the series and the list of injected spikes. Deterministic for a given seed. */
export function buildDataset(config) {
  const rng = mulberry32(config.seed);
  const spikesPerSeries = Math.round(config.spikeRate * (config.days - config.firstSpikeDay));
  const dataset = [];
  let spikeNo = 0;

  for (let s = 0; s < config.series; s += 1) {
    const baseline = cents(uniform(rng, config.baselineMin, config.baselineMax));
    const flat = s < config.flatSeries;
    const costs = Array.from({ length: config.days }, () =>
      flat ? baseline : cents(Math.max(0, baseline + normal(rng) * config.noise * baseline)),
    );

    const spikes = new Map(); // day -> multiplier
    for (const day of sampleDays(rng, config.firstSpikeDay, config.days, spikesPerSeries)) {
      // Rotate through the multipliers so each size gets an equal share (within one).
      const multiplier = config.multipliers[spikeNo % config.multipliers.length];
      spikeNo += 1;
      costs[day] = cents(costs[day] * multiplier);
      spikes.set(day, multiplier);
    }
    dataset.push({ baseline, flat, costs, spikes });
  }
  return dataset;
}

const ratio = (num, den) => (den === 0 ? null : num / den);

/** Runs detection at every threshold and scores it against the injected spikes. */
export function runHarness(options = {}) {
  const config = { ...HARNESS_DEFAULTS, ...options };
  const dataset = buildDataset(config);

  const spikeCounts = Object.fromEntries(config.multipliers.map((m) => [m, 0]));
  for (const { spikes } of dataset) for (const m of spikes.values()) spikeCounts[m] += 1;
  const totalSpikes = Object.values(spikeCounts).reduce((a, b) => a + b, 0);

  const results = config.thresholds.map((threshold) => {
    let tp = 0;
    let fp = 0;
    const hitsByMultiplier = Object.fromEntries(config.multipliers.map((m) => [m, 0]));

    for (const { costs, spikes } of dataset) {
      for (const { index } of detectAnomalies(costs, { threshold })) {
        if (spikes.has(index)) {
          tp += 1;
          hitsByMultiplier[spikes.get(index)] += 1;
        } else {
          fp += 1;
        }
      }
    }

    return {
      threshold,
      tp,
      fp,
      fn: totalSpikes - tp,
      precision: ratio(tp, tp + fp),
      recall: ratio(tp, totalSpikes),
      recallByMultiplier: Object.fromEntries(
        config.multipliers.map((m) => [m, ratio(hitsByMultiplier[m], spikeCounts[m])]),
      ),
    };
  });

  return {
    config,
    spikes: { total: totalSpikes, byMultiplier: spikeCounts },
    daysScored: config.series * config.days,
    results,
  };
}

function formatTable(report) {
  const pct = (v) => (v === null ? '   n/a' : `${(v * 100).toFixed(1).padStart(5)}%`);
  const mults = report.config.multipliers;
  const lines = [
    `Anomaly harness: seed ${report.config.seed}, ${report.config.series} series x ${report.config.days} days ` +
      `(${report.config.flatSeries} flat), ${report.spikes.total} spikes ` +
      `(${mults.map((m) => `${report.spikes.byMultiplier[m]} at ${m}x`).join(', ')})`,
    '',
    `threshold   TP   FP   FN  precision  recall  ${mults.map((m) => `recall@${m}x`.padStart(11)).join(' ')}`,
  ];
  for (const r of report.results) {
    lines.push(
      [
        String(r.threshold).padStart(9),
        String(r.tp).padStart(4),
        String(r.fp).padStart(4),
        String(r.fn).padStart(4),
        pct(r.precision).padStart(10),
        pct(r.recall).padStart(7),
        mults.map((m) => pct(r.recallByMultiplier[m]).padStart(11)).join(' '),
      ].join(' '),
    );
  }
  return lines.join('\n');
}

function parseArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--seed') options.seed = Number(argv[++i]);
    else if (argv[i] === '--thresholds') options.thresholds = argv[++i].split(',').map(Number);
    else if (argv[i] === '--json') options.json = true;
  }
  if (options.seed !== undefined && !Number.isInteger(options.seed)) throw new Error('--seed must be an integer');
  return options;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { json, ...options } = parseArgs(process.argv.slice(2));
  const report = runHarness(options);
  console.log(json ? JSON.stringify(report, null, 2) : formatTable(report));
}
