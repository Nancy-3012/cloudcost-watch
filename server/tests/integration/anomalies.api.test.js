import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { Anomaly } from '../../src/models/Anomaly.js';
import { Import } from '../../src/models/Import.js';
import { runAnomalyDetection } from '../../src/services/anomaly.service.js';
import { useTestDb } from '../setup.js';

useTestDb();
const app = createApp();

const fixture = (name) => readFileSync(fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url)));
const upload = (buffer, filename = 'bill.csv') =>
  request(app).post('/api/imports').attach('file', buffer, { filename, contentType: 'text/csv' });

describe('anomaly detection after import', () => {
  it('finds exactly the planted EC2 spike in the synthetic sample', async () => {
    const res = await upload(fixture('focus-sample.csv'));
    expect(res.status).toBe(201);
    expect(res.body.anomalies).toEqual({ detected: 1 });

    // Sep 6-19 EC2 baseline: median 105, MAD 2.10; the spike day costs 315.
    const list = await request(app).get('/api/anomalies');
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({
      importId: res.body._id,
      date: '2024-09-20T00:00:00.000Z',
      dimension: 'serviceName',
      key: 'Amazon EC2',
      actualCost: 315,
      median: 105,
      mad: 2.1,
      robustZ: 67.45,
      pctOverMedian: 2,
      method: 'robust_z',
      severity: 'high',
    });
    expect(list.body[0]).not.toHaveProperty('status');
  });

  it('is idempotent: running again adds nothing', async () => {
    const res = await upload(fixture('focus-sample.csv'));
    const doc = await Import.findById(res.body._id);
    expect(await runAnomalyDetection(doc)).toBe(1);
    expect(await Anomaly.countDocuments()).toBe(1);
  });

  it('flags new spend after a quiet week, using days with no rows as $0', async () => {
    const header = 'ChargePeriodStart,ChargePeriodEnd,ProviderName,ServiceName,ChargeCategory,EffectiveCost,BillingCurrency';
    const rows = ['2024-09-01 00:00:00,,AWS,Amazon S3,Usage,0.50,USD', '2024-09-09 00:00:00,,AWS,Amazon S3,Usage,80,USD'];
    const res = await upload(Buffer.from([header, ...rows].join('\n')));
    expect(res.body.anomalies).toEqual({ detected: 1 });
    const [a] = (await request(app).get('/api/anomalies')).body;
    expect(a).toMatchObject({ key: 'Amazon S3', date: '2024-09-09T00:00:00.000Z', method: 'new_spend', median: 0 });
  });

  it('runs on the real FOCUS sample without failing', async () => {
    const res = await upload(fixture('focus-1.0-sample.csv'));
    expect(res.status).toBe(201);
    expect(res.body.anomalies).toEqual({ detected: expect.any(Number) });
  });
});

describe('GET /api/anomalies', () => {
  it('filters by date range, service and severity', async () => {
    await upload(fixture('focus-sample.csv'));
    const get = async (query) => (await request(app).get(`/api/anomalies?${query}`)).body.length;

    expect(await get('from=2024-09-20&to=2024-09-20')).toBe(1);
    expect(await get('from=2024-09-21')).toBe(0);
    expect(await get('to=2024-09-19')).toBe(0);
    expect(await get('key=Amazon%20EC2')).toBe(1);
    expect(await get('key=Amazon%20S3')).toBe(0);
    expect(await get('severity=high')).toBe(1);
    expect(await get('severity=medium')).toBe(0);
  });

  it('validates the query', async () => {
    const res = await request(app).get('/api/anomalies?severity=low&from=yesterday&limit=0');
    expect(res.status).toBe(400);
    expect(res.body.details.map((d) => d.path).sort()).toEqual(['from', 'limit', 'severity']);
    expect((await request(app).get('/api/anomalies?from=2024-09-30&to=2024-09-01')).status).toBe(400);
  });

  it('is read-only: there is no PATCH or DELETE', async () => {
    const id = new mongoose.Types.ObjectId();
    expect((await request(app).patch(`/api/anomalies/${id}`).send({ status: 'acknowledged' })).status).toBe(404);
    expect((await request(app).delete(`/api/anomalies/${id}`)).status).toBe(404);
  });
});
