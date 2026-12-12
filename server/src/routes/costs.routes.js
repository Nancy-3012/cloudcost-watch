import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { GROUP_BY_FIELDS } from '../services/costQuery.service.js';
import { compareHandler, summaryHandler } from '../controllers/costs.controller.js';
import { parseDay } from '../utils/dates.js';

const day = z
  .string()
  .refine((v) => parseDay(v) !== null, 'must be a date as YYYY-MM-DD')
  .transform((v) => parseDay(v));

const common = {
  groupBy: z.enum(GROUP_BY_FIELDS).default('serviceName'),
  top: z.coerce.number().int().min(1).max(50).default(10),
  currency: z
    .string()
    .regex(/^[a-z]{3}$/i, 'must be a 3-letter currency code')
    .transform((v) => v.toUpperCase())
    .optional(),
};

const notReversed = (fromKey, toKey) => [
  (q) => q[fromKey] <= q[toKey],
  { message: `${fromKey} must not be after ${toKey}`, path: [toKey] },
];

const summaryQuery = z
  .object({ from: day, to: day, ...common })
  .refine(...notReversed('from', 'to'));

const compareQuery = z
  .object({ baseFrom: day, baseTo: day, curFrom: day, curTo: day, ...common })
  .refine(...notReversed('baseFrom', 'baseTo'))
  .refine(...notReversed('curFrom', 'curTo'));

export const costsRouter = Router();

costsRouter.get('/summary', validate({ query: summaryQuery }), summaryHandler);
costsRouter.get('/compare', validate({ query: compareQuery }), compareHandler);
