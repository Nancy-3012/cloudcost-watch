import multer from 'multer';
import { env } from '../config/env.js';
import { HttpError } from '../utils/httpError.js';

const CSV_MIME_TYPES = new Set(['text/csv', 'application/csv', 'application/vnd.ms-excel', 'text/plain']);

function isCsv(file) {
  return file.originalname.toLowerCase().endsWith('.csv') && CSV_MIME_TYPES.has(file.mimetype);
}

// Accepts one CSV in the multipart field "file", held in memory as req.file.buffer.
export function createCsvUpload({ maxBytes }) {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1 },
    fileFilter(req, file, cb) {
      if (isCsv(file)) return cb(null, true);
      cb(new HttpError(400, 'Only .csv files are accepted'));
    },
  }).single('file');
}

export const uploadCsv = createCsvUpload({ maxBytes: env.maxUploadMb * 1024 * 1024 });
