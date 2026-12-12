import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { Import } from '../../src/models/Import.js';
import { CostRecord } from '../../src/models/CostRecord.js';
import { Anomaly } from '../../src/models/Anomaly.js';
import { useTestDb } from '../setup.js';

useTestDb();
const app = createApp();

const fixture = (name) => readFileSync(fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url)));

function upload(buffer, filename = 'bill.csv') {
  return request(app).post('/api/imports').attach('file', buffer, { filename, contentType: 'text/csv' });
}

const HEADER = 'ChargePeriodStart,ChargePeriodEnd,ProviderName,ServiceName,ChargeCategory,EffectiveCost,BillingCurrency';

describe('POST /api/imports', () => {
  it('imports the real FOCUS 1.0 sample', async () => {
    const res = await upload(fixture('focus-1.0-sample.csv'), 'focus-1.0-sample.csv');
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      fileName: 'focus-1.0-sample.csv',
      status: 'completed',
      rowCount: 1000,
      rejectedCount: 0,
      currency: 'USD',
      provider: 'AWS, Microsoft, Oracle',
      focusVersionHint: '1.0/1.1',
    });
    expect(new Date(res.body.periodStart) >= new Date('2024-09-01T00:00:00Z')).toBe(true);
    expect(new Date(res.body.periodEnd) < new Date('2024-10-01T00:00:00Z')).toBe(true);
    expect(await CostRecord.countDocuments({ importId: res.body._id })).toBe(1000);
  });

  it('imports a FOCUS 1.2-style file using ServiceProviderName', async () => {
    const res = await upload(fixture('focus-1.2-style.csv'));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      rowCount: 3,
      provider: 'Contoso Cloud',
      currency: 'EUR',
      focusVersionHint: '1.2+',
    });
    expect(res.body.totalEffectiveCost).toBeCloseTo(14.7, 10);

    const vm = await CostRecord.findOne({ serviceName: 'Contoso VMs', chargeCategory: 'Usage' }).lean();
    expect(vm.tags).toEqual({ env: 'prod', cost_center: '42' });
    const credit = await CostRecord.findOne({ chargeCategory: 'Credit' }).lean();
    expect(credit.effectiveCost).toBe(-1);
    expect(credit).not.toHaveProperty('regionId');
  });

  it('imports the synthetic 60-day sample', async () => {
    const res = await upload(fixture('focus-sample.csv'));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ rowCount: 240, rejectedCount: 0, provider: 'AWS', currency: 'USD' });
    expect(res.body.periodStart).toBe('2024-08-01T00:00:00.000Z');
    expect(res.body.periodEnd).toBe('2024-09-29T00:00:00.000Z');
    expect(res.body.totalEffectiveCost).toBeCloseTo(14289.55, 6);
  });

  it('rejects missing required columns with 400, naming them, and stores nothing', async () => {
    const res = await upload(fixture('focus-missing-cols.csv'));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(
      'Missing required FOCUS columns: ServiceName, EffectiveCost, ProviderName or ServiceProviderName',
    );
    expect(res.body.details.missing).toEqual(['ServiceName', 'EffectiveCost', 'ProviderName or ServiceProviderName']);
    expect(res.body.details.found).toContain('BilledCost');
    expect(await Import.countDocuments()).toBe(0);
    expect(await CostRecord.countDocuments()).toBe(0);
  });

  it('skips bad rows and reports them by line number', async () => {
    const csv = [
      HEADER,
      '2024-09-01 00:00:00,2024-09-02 00:00:00,AWS,Amazon S3,Usage,1.50,USD',
      'not-a-date,2024-09-02 00:00:00,AWS,Amazon S3,Usage,1.50,USD',
      '2024-09-02 00:00:00,2024-09-03 00:00:00,AWS,NULL,Usage,1.50,USD',
      '2024-09-03 00:00:00,2024-09-04 00:00:00,AWS,Amazon S3,Usage,2.50,USD',
    ].join('\n');
    const res = await upload(Buffer.from(csv));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'completed', rowCount: 2, rejectedCount: 2, totalEffectiveCost: 4 });
    expect(res.body.rowErrors).toEqual([
      { line: 3, message: 'ChargePeriodStart "not-a-date" is not a valid date' },
      { line: 4, message: 'ServiceName is empty' },
    ]);
  });

  it('rejects a file that mixes currencies and rolls back its rows', async () => {
    const rows = Array.from({ length: 5 }, (_, i) => `2024-09-0${i + 1} 00:00:00,,AWS,Amazon S3,Usage,1,USD`);
    rows.push('2024-09-07 00:00:00,,AWS,Amazon S3,Usage,1,EUR');
    const res = await upload(Buffer.from([HEADER, ...rows].join('\n')));
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/mixes currencies \(USD and EUR on line 7\)/);
    expect(await CostRecord.countDocuments()).toBe(0);
    const failed = await Import.findById(res.body.details.importId).lean();
    expect(failed.status).toBe('failed');
  });

  it('fails with 422 when no row is valid', async () => {
    const csv = [HEADER, 'bad,,AWS,Amazon S3,Usage,1,USD'].join('\n');
    const res = await upload(Buffer.from(csv));
    expect(res.status).toBe(422);
    expect(res.body.error).toBe('The file has no valid rows');
    expect((await Import.findById(res.body.details.importId).lean()).status).toBe('failed');
  });

  it('reports broken CSV as 400', async () => {
    const csv = [HEADER, '2024-09-01 00:00:00,,AWS,"Amazon S3,Usage,1,USD'].join('\n');
    const res = await upload(Buffer.from(csv));
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/^The CSV could not be read/);
    expect(await CostRecord.countDocuments()).toBe(0);
  });

  it('rejects an empty file and a request with no file', async () => {
    expect((await upload(Buffer.from(''))).status).toBe(400);
    const res = await request(app).post('/api/imports');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Upload a CSV file in the "file" field');
  });
});

describe('GET and DELETE /api/imports', () => {
  it('lists imports newest first, without rowErrors', async () => {
    await upload(fixture('focus-1.2-style.csv'), 'first.csv');
    await upload(fixture('focus-1.2-style.csv'), 'second.csv');
    const res = await request(app).get('/api/imports');
    expect(res.status).toBe(200);
    expect(res.body.map((i) => i.fileName)).toEqual(['second.csv', 'first.csv']);
    expect(res.body[0]).not.toHaveProperty('rowErrors');
  });

  it('gets one import, 404 for an unknown id, 400 for a malformed id', async () => {
    const created = await upload(fixture('focus-1.2-style.csv'));
    const res = await request(app).get(`/api/imports/${created.body._id}`);
    expect(res.status).toBe(200);
    expect(res.body.rowErrors).toEqual([]);

    expect((await request(app).get(`/api/imports/${new mongoose.Types.ObjectId()}`)).status).toBe(404);
    const bad = await request(app).get('/api/imports/not-an-id');
    expect(bad.status).toBe(400);
    expect(bad.body.details[0]).toMatchObject({ in: 'params', path: 'id' });
  });

  it('deletes an import with its cost rows and anomalies', async () => {
    const keep = await upload(fixture('focus-1.2-style.csv'));
    const drop = await upload(fixture('focus-1.2-style.csv'));
    await Anomaly.create({
      importId: drop.body._id,
      date: new Date('2025-06-01T00:00:00Z'),
      key: 'Contoso VMs',
      actualCost: 12.5,
      median: 1,
      mad: 0,
      method: 'pct_over_median',
      severity: 'high',
    });

    const res = await request(app).delete(`/api/imports/${drop.body._id}`);
    expect(res.status).toBe(204);
    expect(await Import.exists({ _id: drop.body._id })).toBeNull();
    expect(await CostRecord.countDocuments({ importId: drop.body._id })).toBe(0);
    expect(await Anomaly.countDocuments({ importId: drop.body._id })).toBe(0);
    expect(await CostRecord.countDocuments({ importId: keep.body._id })).toBe(3);

    expect((await request(app).delete(`/api/imports/${drop.body._id}`)).status).toBe(404);
  });
});
