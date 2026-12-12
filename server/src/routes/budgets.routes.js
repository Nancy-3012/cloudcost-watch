import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import {
  createBudgetHandler,
  deleteBudgetHandler,
  forecastHandler,
  listBudgetsHandler,
  updateBudgetHandler,
} from '../controllers/budgets.controller.js';
import { monthBounds, parseDay } from '../utils/dates.js';

const idParams = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'must be a 24-character hex id') });

// The model also checks that scopeValue is present unless scopeType is "total".
const budgetBody = z.object({
  name: z.string().trim().min(1),
  scopeType: z.enum(['total', 'service', 'subAccount']).default('total'),
  scopeValue: z.string().trim().min(1).optional(),
  amount: z.number().positive(),
  currency: z
    .string()
    .regex(/^[a-z]{3}$/i, 'must be a 3-letter currency code')
    .transform((v) => v.toUpperCase())
    .default('USD'),
  alertThresholdPct: z.number().min(1).max(100).default(80),
});

const forecastQuery = z.object({
  month: z.string().refine((v) => monthBounds(v) !== null, 'must be a month as YYYY-MM'),
  asOf: z
    .string()
    .refine((v) => parseDay(v) !== null, 'must be a date as YYYY-MM-DD')
    .transform((v) => parseDay(v))
    .optional(),
});

export const budgetsRouter = Router();

budgetsRouter.get('/', listBudgetsHandler);
budgetsRouter.post('/', validate({ body: budgetBody }), createBudgetHandler);
budgetsRouter.get('/forecast', validate({ query: forecastQuery }), forecastHandler);
budgetsRouter.put('/:id', validate({ params: idParams, body: budgetBody }), updateBudgetHandler);
budgetsRouter.delete('/:id', validate({ params: idParams }), deleteBudgetHandler);
