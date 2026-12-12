// Calendar-day helpers. Everything is UTC: a "day" is a "YYYY-MM-DD" key.

export const DAY_MS = 86_400_000;

// "2024-09-01" -> Date at 00:00 UTC, or null if it is not a real calendar day.
export function parseDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || dayKey(date) !== value) return null; // rejects 2024-02-30
  return date;
}

export function dayKey(date) {
  return date.toISOString().slice(0, 10);
}

export function addDays(date, days) {
  return new Date(date.getTime() + days * DAY_MS);
}

// Number of calendar days from `from` to `to`, both included.
export function daysInclusive(from, to) {
  return Math.round((to.getTime() - from.getTime()) / DAY_MS) + 1;
}

// Every day key from `from` to `to`, both included.
export function eachDay(from, to) {
  const keys = [];
  for (let d = from; d <= to; d = addDays(d, 1)) keys.push(dayKey(d));
  return keys;
}
