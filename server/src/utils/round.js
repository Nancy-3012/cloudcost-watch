// Removes floating-point noise (e.g. 3113.0000000004) from money in API responses.
export function round(value, decimals = 6) {
  if (value === null || value === undefined) return value;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
