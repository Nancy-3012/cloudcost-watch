import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { useTestDb } from '../setup.js';

useTestDb();
const app = createApp();

const fixture = (name) => readFileSync(fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url)));
const upload = (name) =>
  request(app).post('/api/imports').attach('file', fixture(name), { filename: name, contentType: 'text/csv' });

// Expected values come from the synthetic fixture (see the comment at the top of each test).
beforeEach(async () => {
  expect((await upload('focus-sample.csv')).status).toBe(201);
});

describe('GET /api/costs/summary', () => {
  it('returns the total, a daily series with empty days as 0, and the top groups', async () => {
    // September: EC2 3268.65, RDS 2175, S3 1812.50, Lambda 59.60 = 7315.75. Data ends on the 29th.
    const res = await request(app).get('/api/costs/summary?from=2024-09-01&to=2024-09-30&top=2');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      from: '2024-09-01',
      to: '2024-09-30',
      days: 30,
      currency: 'USD',
      groupBy: 'serviceName',
      total: 7315.75,
      rows: 116,
      otherCost: 1872.1,
      groupCount: 4,
    });
    expect(res.body.top).toEqual([
      { key: 'Amazon EC2', cost: 3268.65, share: expect.closeTo(0.446796, 6) },
      { key: 'Amazon RDS', cost: 2175, share: expect.closeTo(0.297304, 6) },
    ]);
    expect(res.body.daily).toHaveLength(30);
    expect(res.body.daily.find((d) => d.date === '2024-09-20').cost).toBe(457.3); // the EC2 spike day
    expect(res.body.daily.at(-1)).toEqual({ date: '2024-09-30', cost: 0 });
  });

  it('groups by another dimension, labelling empty values', async () => {
    const res = await request(app).get('/api/costs/summary?from=2024-08-01&to=2024-08-31&groupBy=regionId');
    expect(res.body.top).toEqual([{ key: '(none)', cost: 6973.8, share: 1 }]);
  });

  it('returns zeros for a period with no data', async () => {
    const res = await request(app).get('/api/costs/summary?from=2023-01-01&to=2023-01-03');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 0, rows: 0, currency: null, top: [] });
    expect(res.body.daily).toEqual([
      { date: '2023-01-01', cost: 0 },
      { date: '2023-01-02', cost: 0 },
      { date: '2023-01-03', cost: 0 },
    ]);
  });

  it('refuses to add up two currencies unless one is chosen', async () => {
    await upload('focus-1.2-style.csv'); // EUR, June 2025
    const mixed = await request(app).get('/api/costs/summary?from=2024-08-01&to=2025-06-30');
    expect(mixed.status).toBe(400);
    expect(mixed.body.details).toEqual({ currencies: ['EUR', 'USD'] });

    const eur = await request(app).get('/api/costs/summary?from=2024-08-01&to=2025-06-30&currency=eur');
    expect(eur.status).toBe(200);
    expect(eur.body).toMatchObject({ currency: 'EUR', total: 14.7 });
  });

  it('validates the query', async () => {
    const reversed = await request(app).get('/api/costs/summary?from=2024-09-30&to=2024-09-01');
    expect(reversed.status).toBe(400);
    expect(reversed.body.details).toEqual([expect.objectContaining({ path: 'to', message: 'from must not be after to' })]);

    const bad = await request(app).get('/api/costs/summary?from=2024-02-30&to=2024-03-01&groupBy=colour&top=0');
    expect(bad.status).toBe(400);
    expect(bad.body.details.map((d) => d.path).sort()).toEqual(['from', 'groupBy', 'top']);
  });
});

describe('GET /api/costs/compare', () => {
  const aug = 'baseFrom=2024-08-01&baseTo=2024-08-31';
  const sep = 'curFrom=2024-09-01&curTo=2024-09-29';

  it('explains August -> September by service', async () => {
    // Aug 6973.80 (31 days) -> Sep 7315.75 (29 days): +341.95
    const res = await request(app).get(`/api/costs/compare?${aug}&${sep}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      groupBy: 'serviceName',
      currency: 'USD',
      basePeriod: { from: '2024-08-01', to: '2024-08-31', days: 31 },
      currentPeriod: { from: '2024-09-01', to: '2024-09-29', days: 29 },
      base: { total: 6973.8, days: 31 },
      current: { total: 7315.75, days: 29 },
      change: { delta: 341.95 },
      otherDelta: 0,
      driverCount: 4,
    });

    const drivers = res.body.drivers;
    expect(drivers.map((d) => [d.key, d.status, d.delta])).toEqual([
      ['Amazon S3', 'increased', 340],
      ['Amazon EC2', 'increased', 155.65],
      ['Amazon RDS', 'decreased', -150],
      ['AWS Lambda', 'decreased', -3.7],
    ]);

    // RDS only "decreased" because September has fewer days: $75/day both months.
    const rds = drivers.find((d) => d.key === 'Amazon RDS');
    expect(rds.dailyAvg).toEqual({ base: 75, current: 75, delta: 0 });
    expect(rds.split).toBeNull(); // no PricingQuantity

    // EC2 used the same 31,130 hours both months; the whole change is the 5% price rise.
    const ec2 = drivers.find((d) => d.key === 'Amazon EC2');
    expect(ec2.split).toMatchObject({
      unit: 'Hours',
      baseQuantity: 31130,
      currentQuantity: 31130,
      baseUnitPrice: 0.1,
      currentUnitPrice: 0.105,
      volume: 0,
      rate: 155.65,
    });
  });

  it('validates both periods', async () => {
    const res = await request(app).get('/api/costs/compare?baseFrom=2024-08-31&baseTo=2024-08-01&curFrom=2024-09-01');
    expect(res.status).toBe(400);
    expect(res.body.details.map((d) => d.path)).toEqual(['curTo']);
  });
});
