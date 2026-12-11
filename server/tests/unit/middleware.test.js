import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { z } from 'zod';
import { validate } from '../../src/middleware/validate.js';
import { createCsvUpload } from '../../src/middleware/upload.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { HttpError } from '../../src/utils/httpError.js';

function appWith(...handlers) {
  const app = express();
  app.use(express.json());
  app.post('/t', ...handlers);
  app.get('/t', ...handlers);
  app.use(errorHandler);
  return app;
}

describe('validate', () => {
  const app = appWith(
    validate({ query: z.object({ month: z.string().regex(/^\d{4}-\d{2}$/) }) }),
    (req, res) => res.json(req.validated),
  );

  it('passes parsed values on req.validated', async () => {
    const res = await request(app).get('/t?month=2024-09');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ query: { month: '2024-09' } });
  });

  it('rejects bad input with 400 and the failing field', async () => {
    const res = await request(app).get('/t?month=sept');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Invalid request');
    expect(res.body.details).toEqual([expect.objectContaining({ in: 'query', path: 'month' })]);
  });
});

describe('createCsvUpload', () => {
  const app = appWith(createCsvUpload({ maxBytes: 100 }), (req, res) =>
    res.json({ name: req.file.originalname, bytes: req.file.size }),
  );

  it('accepts a .csv file', async () => {
    const res = await request(app)
      .post('/t')
      .attach('file', Buffer.from('a,b\n1,2\n'), { filename: 'bill.csv', contentType: 'text/csv' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ name: 'bill.csv', bytes: 8 });
  });

  it('rejects a non-CSV file with 400', async () => {
    const res = await request(app)
      .post('/t')
      .attach('file', Buffer.from('{}'), { filename: 'bill.json', contentType: 'application/json' });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Only .csv files are accepted' });
  });

  it('rejects a file over the size limit with 413', async () => {
    const res = await request(app)
      .post('/t')
      .attach('file', Buffer.alloc(200, 'a'), { filename: 'big.csv', contentType: 'text/csv' });
    expect(res.status).toBe(413);
    expect(res.body).toEqual({ error: 'File is too large' });
  });
});

describe('errorHandler', () => {
  it('uses the status and details of an HttpError', async () => {
    const app = appWith(() => {
      throw new HttpError(422, 'Nope', [{ field: 'x' }]);
    });
    const res = await request(app).get('/t');
    expect(res.status).toBe(422);
    expect(res.body).toEqual({ error: 'Nope', details: [{ field: 'x' }] });
  });

  it('catches rejected async handlers and returns 500', async () => {
    const app = appWith(async () => {
      throw new Error('boom');
    });
    const res = await request(app).get('/t');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'boom' });
  });
});
