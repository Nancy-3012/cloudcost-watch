import { createBudget, deleteBudget, forecastBudgets, listBudgets, updateBudget } from '../services/budget.service.js';

export async function listBudgetsHandler(req, res) {
  res.json(await listBudgets());
}

export async function createBudgetHandler(req, res) {
  res.status(201).json(await createBudget(req.validated.body));
}

export async function updateBudgetHandler(req, res) {
  res.json(await updateBudget(req.validated.params.id, req.validated.body));
}

export async function deleteBudgetHandler(req, res) {
  await deleteBudget(req.validated.params.id);
  res.status(204).end();
}

export async function forecastHandler(req, res) {
  res.json(await forecastBudgets(req.validated.query));
}
