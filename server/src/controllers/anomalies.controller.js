import { listAnomalies } from '../services/anomaly.service.js';

export async function listAnomaliesHandler(req, res) {
  res.json(await listAnomalies(req.validated.query));
}
