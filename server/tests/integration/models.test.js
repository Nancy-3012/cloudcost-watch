import { describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { useTestDb } from '../setup.js';
import { Import, MAX_ROW_ERRORS } from '../../src/models/Import.js';
import { CostRecord } from '../../src/models/CostRecord.js';
import { Budget } from '../../src/models/Budget.js';
import { Anomaly } from '../../src/models/Anomaly.js';

useTestDb();

const importId = new mongoose.Types.ObjectId();

async function invalidPaths(doc) {
  try {
    await doc.validate();
    return [];
  } catch (err) {
    return Object.keys(err.errors).sort();
  }
}

async function indexNames(Model) {
  await Model.init(); // waits for schema indexes to be built
  const indexes = await Model.collection.indexes();
  return indexes.map((i) => i.name);
}

describe('Import', () => {
  it('defaults to processing with zero counts', async () => {
    const doc = await Import.create({ fileName: 'bill.csv' });
    expect(doc.status).toBe('processing');
    expect(doc.rowCount).toBe(0);
    expect(doc.rejectedCount).toBe(0);
    expect(doc.rowErrors).toEqual([]);
    expect(doc.createdAt).toBeInstanceOf(Date);
  });

  it('requires fileName and rejects unknown status values', async () => {
    expect(await invalidPaths(new Import({ status: 'done' }))).toEqual(['fileName', 'status']);
  });

  it(`keeps at most ${MAX_ROW_ERRORS} row errors`, async () => {
    const rowErrors = Array.from({ length: MAX_ROW_ERRORS + 1 }, (_, i) => ({ line: i + 2, message: 'bad' }));
    expect(await invalidPaths(new Import({ fileName: 'x.csv', rowErrors }))).toEqual(['rowErrors']);
  });
});

describe('CostRecord', () => {
  const valid = {
    importId,
    chargePeriodStart: new Date('2024-09-18T22:00:00Z'),
    provider: 'AWS',
    serviceName: 'Amazon Simple Queue Service',
    chargeCategory: 'Usage',
    effectiveCost: 0.0000008,
    currency: 'usd',
    tags: { env: 'dev' },
  };

  it('saves a minimal row, upper-casing currency and keeping tags', async () => {
    const doc = await CostRecord.create(valid);
    expect(doc.currency).toBe('USD');
    expect(doc.tags.get('env')).toBe('dev');
    expect(doc.effectiveCost).toBe(0.0000008);
  });

  it('accepts negative costs (credits, refunds)', async () => {
    expect(await invalidPaths(new CostRecord({ ...valid, effectiveCost: -0.000026 }))).toEqual([]);
  });

  it('names every missing required field', async () => {
    expect(await invalidPaths(new CostRecord({}))).toEqual([
      'chargeCategory',
      'chargePeriodStart',
      'currency',
      'effectiveCost',
      'importId',
      'provider',
      'serviceName',
    ]);
  });

  it('has the date+service and importId indexes', async () => {
    const names = await indexNames(CostRecord);
    expect(names).toEqual(expect.arrayContaining(['chargePeriodStart_1_serviceName_1', 'importId_1']));
  });
});

describe('Budget', () => {
  it('needs no scopeValue for a total budget and defaults threshold and currency', async () => {
    const doc = await Budget.create({ name: 'All cloud', scopeType: 'total', amount: 1000 });
    expect(doc.alertThresholdPct).toBe(80);
    expect(doc.currency).toBe('USD');
  });

  it('requires scopeValue for service and subAccount budgets', async () => {
    expect(await invalidPaths(new Budget({ name: 'EC2', scopeType: 'service', amount: 10 }))).toEqual(['scopeValue']);
    expect(await invalidPaths(new Budget({ name: 'Team', scopeType: 'subAccount', amount: 10 }))).toEqual(['scopeValue']);
  });

  it('rejects a non-positive amount and an out-of-range threshold', async () => {
    expect(await invalidPaths(new Budget({ name: 'B', amount: 0, alertThresholdPct: 120 }))).toEqual([
      'alertThresholdPct',
      'amount',
    ]);
  });
});

describe('Anomaly', () => {
  const valid = {
    importId,
    date: new Date('2024-09-20T00:00:00Z'),
    key: 'Amazon S3',
    actualCost: 120,
    median: 40,
    mad: 0,
    robustZ: null,
    pctOverMedian: 2,
    method: 'pct_over_median',
    severity: 'high',
  };

  it('saves a fallback-rule anomaly with robustZ null and dimension defaulted', async () => {
    const doc = await Anomaly.create(valid);
    expect(doc.dimension).toBe('serviceName');
    expect(doc.robustZ).toBeNull();
  });

  it('has no status field (anomalies are read-only)', () => {
    expect(Anomaly.schema.path('status')).toBeUndefined();
  });

  it('rejects unknown method and severity values', async () => {
    expect(await invalidPaths(new Anomaly({ ...valid, method: 'mean_std', severity: 'low' }))).toEqual([
      'method',
      'severity',
    ]);
  });

  it('allows only one anomaly per date, dimension and key', async () => {
    const names = await indexNames(Anomaly);
    expect(names).toContain('date_1_dimension_1_key_1');
    await Anomaly.create(valid);
    await expect(Anomaly.create({ ...valid, actualCost: 130 })).rejects.toMatchObject({ code: 11000 });
  });
});
