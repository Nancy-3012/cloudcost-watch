import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { listAnomaliesHandler } from '../controllers/anomalies.controller.js';
import { parseDay } from '../utils/dates.js';

const day = z
  .string()
  .refine((v) => parseDay(v) !== null, 'must be a date as YYYY-MM-DD')
  .transform((v) => parseDay(v));

const listQuery = z.object({
  from: day.optional(),
  to: day.optional(),
  key: z.string().trim().min(1).optional(),
  severity: z.enum(['medium', 'high']).optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(200),
});

// Read-only: anomalies are produced by detection after each import and cannot be edited.
export const anomaliesRouter = Router();

anomaliesRouter.get('/', validate({ query: listQuery }), listAnomaliesHandler);
