import { HttpError } from '../utils/httpError.js';
import { deleteImport, getImport, importCsv, listImports } from '../services/import.service.js';

export async function createImport(req, res) {
  if (!req.file) throw new HttpError(400, 'Upload a CSV file in the "file" field');
  const result = await importCsv({ buffer: req.file.buffer, fileName: req.file.originalname });
  res.status(201).json(result);
}

export async function listImportsHandler(req, res) {
  res.json(await listImports());
}

export async function getImportHandler(req, res) {
  res.json(await getImport(req.validated.params.id));
}

export async function deleteImportHandler(req, res) {
  await deleteImport(req.validated.params.id);
  res.status(204).end();
}
