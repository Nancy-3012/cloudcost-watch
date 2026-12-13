// Display helpers. Dates are shown in UTC, matching how the server stores days.

export function formatMoney(value, currency = 'USD') {
  if (value === null || value === undefined) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency || 'USD',
    maximumFractionDigits: Math.abs(value) < 1 && value !== 0 ? 4 : 2,
  }).format(value);
}

// A fraction (0.25) as "25.0%". The server sends change ratios as fractions.
export function formatPct(fraction, digits = 1) {
  if (fraction === null || fraction === undefined) return '—';
  return `${(fraction * 100).toFixed(digits)}%`;
}

// A signed fraction as "+25.0%" / "−3.2%".
export function formatChange(fraction, digits = 1) {
  if (fraction === null || fraction === undefined) return '—';
  const sign = fraction > 0 ? '+' : fraction < 0 ? '−' : '';
  return `${sign}${Math.abs(fraction * 100).toFixed(digits)}%`;
}

// Fixed names rather than Intl, whose short month names differ between ICU versions ("Sep" vs "Sept").
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// A count with its noun: plural(1, 'day') -> "1 day", plural(2, 'anomaly', 'anomalies') -> "2 anomalies".
export function plural(count, singular, pluralForm = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

// "2024-09-20" -> "20 Sep".
export function formatShortDate(value) {
  if (!value) return '—';
  const date = new Date(value.length === 10 ? `${value}T00:00:00Z` : value);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}

// The dimensions the cost API can group by, with display labels.
export const GROUP_BY_OPTIONS = [
  { value: 'serviceName', label: 'Service' },
  { value: 'serviceCategory', label: 'Service category' },
  { value: 'subAccountName', label: 'Account' },
  { value: 'regionId', label: 'Region' },
  { value: 'chargeCategory', label: 'Charge category' },
  { value: 'provider', label: 'Provider' },
];

// "2024-09-20" or "2024-09-20T00:00:00.000Z" -> "20 Sep 2024".
export function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value.length === 10 ? `${value}T00:00:00Z` : value);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}
