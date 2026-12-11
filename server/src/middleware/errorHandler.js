import multer from 'multer';
import mongoose from 'mongoose';
import { HttpError } from '../utils/httpError.js';

// The one place that turns any error into a JSON response: { error, details? }.
// Express 5 forwards rejected promises from async handlers here on its own,
// so controllers can simply throw.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  const { status, body } = toResponse(err);
  if (status >= 500 && process.env.NODE_ENV !== 'test') {
    console.error(err);
  }
  res.status(status).json(body);
}

function toResponse(err) {
  if (err instanceof HttpError) {
    const body = { error: err.message };
    if (err.details !== undefined) body.details = err.details;
    return { status: err.status, body };
  }
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return { status: 413, body: { error: 'File is too large' } };
    }
    return { status: 400, body: { error: `Upload error: ${err.message}` } };
  }
  if (err instanceof mongoose.Error.ValidationError) {
    const details = Object.values(err.errors).map((e) => ({ path: e.path, message: e.message }));
    return { status: 400, body: { error: 'Validation failed', details } };
  }
  if (err instanceof mongoose.Error.CastError) {
    return { status: 400, body: { error: `Invalid ${err.path}: ${err.value}` } };
  }
  if (err?.type === 'entity.parse.failed') {
    return { status: 400, body: { error: 'Request body is not valid JSON' } };
  }
  const message = process.env.NODE_ENV === 'production' ? 'Internal server error' : err.message;
  return { status: 500, body: { error: message } };
}
