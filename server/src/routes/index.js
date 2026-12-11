import { Router } from 'express';
import { isDbConnected } from '../config/db.js';

// Mounted at /api. Feature routers (imports, costs, anomalies, budgets) are added here as they are built.
export const apiRouter = Router();

apiRouter.get('/health', (req, res) => {
  res.json({ status: 'ok', db: isDbConnected() ? 'connected' : 'disconnected' });
});
