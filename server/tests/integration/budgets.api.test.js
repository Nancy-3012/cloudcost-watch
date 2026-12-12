import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { useTestDb } from '../setup.js';

useTestDb();
const app = createApp();

const fixture = (name) => readFileSync(fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url)));
const uploadSample = () =>
  request(app).post('/api/imports').attach('file', fixture('focus-sample.csv'), { filename: 'focus-sample.csv', contentType: 'text/csv' });
const create = (body) => request(app).post('/api/budgets').send(body);

describe('budget CRUD', () => {
  it('creates with defaults and lists by name', async () => {
    const res = await create({ name: 'Zed total', amount: 1000 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: 'Zed total', scopeType: 'total', amount: 1000, currency: 'USD', alertThresholdPct: 80 });
    await create({ name: 'EC2', scopeType: 'service', scopeValue: 'Amazon EC2', amount: 500, currency: 'eur' });

    const list = await request(app).get('/api/budgets');
    expect(list.body.map((b) => [b.name, b.currency])).toEqual([
      ['EC2', 'EUR'],
      ['Zed total', 'USD'],
    ]);
  });

  it('rejects bad input', async () => {
    const shape = await create({ name: '', amount: -5, scopeType: 'region', alertThresholdPct: 150 });
    expect(shape.status).toBe(400);
    expect(shape.body.details.map((d) => d.path).sort()).toEqual(['alertThresholdPct', 'amount', 'name', 'scopeType']);

    // Passes the shape check but the model requires a scope value for a service budget.
    const scope = await create({ name: 'EC2', scopeType: 'service', amount: 10 });
    expect(scope.status).toBe(400);
    expect(scope.body).toMatchObject({ error: 'Validation failed', details: [{ path: 'scopeValue' }] });
  });

  it('updates with PUT, enforcing the scope rule, and drops scopeValue for a total budget', async () => {
    const { body: created } = await create({ name: 'S3', scopeType: 'service', scopeValue: 'Amazon S3', amount: 100 });

    const changed = await request(app).put(`/api/budgets/${created._id}`).send({ name: 'All', scopeType: 'total', scopeValue: 'ignored', amount: 900 });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ name: 'All', scopeType: 'total', amount: 900 });
    expect(changed.body).not.toHaveProperty('scopeValue');

    const missing = await request(app).put(`/api/budgets/${created._id}`).send({ name: 'x', scopeType: 'subAccount', amount: 1 });
    expect(missing.status).toBe(400);

    const unknown = await request(app).put(`/api/budgets/${new mongoose.Types.ObjectId()}`).send({ name: 'x', amount: 1 });
    expect(unknown.status).toBe(404);
  });

  it('deletes, then 404s', async () => {
    const { body } = await create({ name: 'Temp', amount: 1 });
    expect((await request(app).delete(`/api/budgets/${body._id}`)).status).toBe(204);
    expect((await request(app).delete(`/api/budgets/${body._id}`)).status).toBe(404);
    expect((await request(app).delete('/api/budgets/nope')).status).toBe(400);
  });
});

describe('GET /api/budgets/forecast', () => {
  const byName = (res) => Object.fromEntries(res.body.budgets.map((b) => [b.budget.name, b]));

  it('projects September from the last day with data (Sep 29)', async () => {
    await uploadSample();
    await create({ name: 'Total', amount: 7000 });
    await create({ name: 'EC2', scopeType: 'service', scopeValue: 'Amazon EC2', amount: 4000 });
    await create({ name: 'S3', scopeType: 'service', scopeValue: 'Amazon S3', amount: 3000 });

    const res = await request(app).get('/api/budgets/forecast?month=2024-09');
    expect(res.status).toBe(200);
    const f = byName(res);

    // Total: 7315.75 so far + avg(Sep 23-29) 250.4929 * 1 day = 7566.24 -> 108% of 7000
    expect(f.Total).toMatchObject({
      asOf: '2024-09-29',
      daysInMonth: 30,
      daysElapsed: 29,
      daysRemaining: 1,
      runRateDays: 7,
      monthToDate: 7315.75,
      avgDaily: 250.492857,
      projected: 7566.242857,
      status: 'over',
    });
    // EC2: 3268.65 + 105.45 = 3374.10 -> 84.35% of 4000, over the 80% alert line
    expect(f.EC2).toMatchObject({ monthToDate: 3268.65, avgDaily: 105.45, projected: 3374.1, projectedPct: 84.35, status: 'at_risk' });
    // S3: 1812.50 + 68 = 1880.50 -> 62.68% of 3000
    expect(f.S3).toMatchObject({ projected: 1880.5, projectedPct: 62.68, status: 'ok' });
  });

  it('projects from a chosen day mid-month', async () => {
    await uploadSample();
    await create({ name: 'Total', amount: 7000 });
    // Sep 1-10 = 2406.70; avg(Sep 4-10) = 240.992857; 20 days left -> 7226.56
    const res = await request(app).get('/api/budgets/forecast?month=2024-09&asOf=2024-09-10');
    expect(byName(res).Total).toMatchObject({
      asOf: '2024-09-10',
      daysRemaining: 20,
      monthToDate: 2406.7,
      avgDaily: 240.992857,
      projected: 7226.557143,
      status: 'over',
    });
  });

  it('uses the previous month for the run rate early in a month', async () => {
    await uploadSample();
    await create({ name: 'RDS', scopeType: 'service', scopeValue: 'Amazon RDS', amount: 3000 });
    // RDS is $75 every day; Sep 2 is only day 2, so the 7-day rate reaches into August.
    const res = await request(app).get('/api/budgets/forecast?month=2024-09&asOf=2024-09-02');
    expect(byName(res).RDS).toMatchObject({ runRateDays: 7, monthToDate: 150, avgDaily: 75, projected: 2250, projectedPct: 75, status: 'ok' });
  });

  it('a finished month projects its actual total', async () => {
    await uploadSample();
    await create({ name: 'Total', amount: 6973.8 });
    const res = await request(app).get('/api/budgets/forecast?month=2024-08');
    expect(byName(res).Total).toMatchObject({ asOf: '2024-08-31', daysRemaining: 0, projected: 6973.8, projectedPct: 100, status: 'at_risk' });
  });

  it('reports no_data for a month, or a currency, with no costs', async () => {
    await uploadSample();
    await create({ name: 'Total', amount: 100 });
    await create({ name: 'Euro', amount: 100, currency: 'EUR' });
    const jan = byName(await request(app).get('/api/budgets/forecast?month=2025-01'));
    expect(jan.Total).toMatchObject({ status: 'no_data', asOf: null });
    const sep = byName(await request(app).get('/api/budgets/forecast?month=2024-09'));
    expect(sep.Euro.status).toBe('no_data');
  });

  it('validates month and asOf', async () => {
    expect((await request(app).get('/api/budgets/forecast?month=2024-13')).status).toBe(400);
    expect((await request(app).get('/api/budgets/forecast')).status).toBe(400);
    const outside = await request(app).get('/api/budgets/forecast?month=2024-09&asOf=2024-10-01');
    expect(outside.status).toBe(400);
    expect(outside.body.error).toBe('asOf must fall within 2024-09');
  });
});
