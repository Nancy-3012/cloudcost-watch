import 'dotenv/config';

function positiveNumber(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be a positive number, got "${raw}"`);
  }
  return value;
}

// Read once at startup so a bad value fails fast instead of mid-request.
export const env = Object.freeze({
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: positiveNumber('PORT', 5001),
  mongodbUri: process.env.MONGODB_URI ?? '',
  maxUploadMb: positiveNumber('MAX_UPLOAD_MB', 50),
});
