import { Router } from 'express';
import { z } from 'zod';
import { uploadCsv } from '../middleware/upload.js';
import { validate } from '../middleware/validate.js';
import {
  createImport,
  deleteImportHandler,
  getImportHandler,
  listImportsHandler,
} from '../controllers/imports.controller.js';

const idParams = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'must be a 24-character hex id') });

export const importsRouter = Router();

importsRouter.post('/', uploadCsv, createImport);
importsRouter.get('/', listImportsHandler);
importsRouter.get('/:id', validate({ params: idParams }), getImportHandler);
importsRouter.delete('/:id', validate({ params: idParams }), deleteImportHandler);
