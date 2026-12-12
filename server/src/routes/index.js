import { Router } from 'express';
import { isDbConnected } from '../config/db.js';
import { importsRouter } from './imports.routes.js';
import { costsRouter } from './costs.routes.js';
import { anomaliesRouter } from './anomalies.routes.js';
import { budgetsRouter } from './budgets.routes.js';

// Mounted at /api. Feature routers (imports, costs, anomalies, budgets) are added here as they are built.
export const apiRouter = Router();

apiRouter.get('/health', (req, res) => {
  res.json({ status: 'ok', db: isDbConnected() ? 'connected' : 'disconnected' });
});

apiRouter.use('/imports', importsRouter);
apiRouter.use('/costs', costsRouter);
apiRouter.use('/anomalies', anomaliesRouter);
apiRouter.use('/budgets', budgetsRouter);
