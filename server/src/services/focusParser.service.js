import { FIELDS, PROVIDER_COLUMNS, REQUIRED_COLUMNS } from './focusColumns.js';
import { HttpError } from '../utils/httpError.js';

const normalize = (name) => String(name).replace(/^﻿/, '').trim().toLowerCase();

/**
 * Checks a header row and works out where each column is.
 * Matching ignores case, surrounding spaces and a UTF-8 BOM.
 * Throws a 400 naming every missing required column.
 */
export function resolveHeader(headerRow) {
  const indexByName = new Map();
  headerRow.forEach((name, i) => {
    const key = normalize(name);
    if (!indexByName.has(key)) indexByName.set(key, i);
  });
  const indexOf = (column) => indexByName.get(column.toLowerCase());

  const providerColumn = PROVIDER_COLUMNS.find((c) => indexOf(c) !== undefined);
  const missing = REQUIRED_COLUMNS.filter((c) => indexOf(c) === undefined);
  if (!providerColumn) missing.push(PROVIDER_COLUMNS.slice().reverse().join(' or '));

  if (missing.length > 0) {
    throw new HttpError(400, `Missing required FOCUS columns: ${missing.join(', ')}`, {
      missing,
      found: headerRow.map((n) => String(n).replace(/^﻿/, '').trim()),
    });
  }

  const columns = {};
  for (const [field, spec] of Object.entries(FIELDS)) {
    const index = indexOf(spec.column);
    if (index !== undefined) columns[field] = index;
  }
  columns.provider = indexOf(providerColumn);

  return {
    columns,
    providerColumn,
    focusVersionHint: providerColumn === 'ServiceProviderName' ? '1.2+' : '1.0/1.1',
  };
}

// FOCUS files write "no value" as an empty string or a bare NULL.
function clean(raw) {
  if (raw === undefined || raw === null) return null;
  const value = String(raw).trim();
  if (value === '' || value.toUpperCase() === 'NULL') return null;
  return value;
}

// "2024-09-18 22:00:00", "2024-09-18T22:00:00Z", "2024-09-18T22:00:00+05:30" or "2024-09-18".
// A value without a time zone is read as UTC.
const DATE_RE = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?))?\s*(Z|[+-]\d{2}:?\d{2})?$/i;

export function parseFocusDate(value) {
  const m = DATE_RE.exec(value);
  if (!m) return null;
  const [, day, time = '00:00:00', zone = 'Z'] = m;
  const date = new Date(`${day}T${time}${zone.toUpperCase()}`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

// Tags arrive as a JSON object. Anything else is dropped rather than failing the row.
function parseTags(value) {
  try {
    const obj = JSON.parse(value);
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return undefined;
    const tags = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v === null || v === undefined) continue;
      tags[k] = typeof v === 'string' ? v : JSON.stringify(v);
    }
    return tags;
  } catch {
    return undefined;
  }
}

/**
 * Turns one CSV row into a CostRecord-shaped object.
 * Returns { record } or { error } with a reason. A bad required value rejects the row;
 * a bad optional value is left out.
 */
export function parseRow(row, { columns }) {
  const record = {};
  const problems = [];

  const provider = clean(row[columns.provider]);
  if (provider === null) problems.push('provider is empty');
  else record.provider = provider;

  for (const [field, spec] of Object.entries(FIELDS)) {
    const index = columns[field];
    const value = index === undefined ? null : clean(row[index]);

    if (value === null) {
      if (spec.required) problems.push(`${spec.column} is empty`);
      continue;
    }

    let parsed;
    switch (spec.type) {
      case 'date':
        parsed = parseFocusDate(value);
        break;
      case 'number':
        parsed = parseNumber(value);
        break;
      case 'currency':
        parsed = /^[a-z]{3}$/i.test(value) ? value.toUpperCase() : null;
        break;
      case 'tags':
        parsed = parseTags(value);
        break;
      default:
        parsed = value;
    }

    if (parsed === null || parsed === undefined) {
      if (spec.required) problems.push(`${spec.column} "${value}" is not a valid ${spec.type}`);
      continue;
    }
    record[field] = parsed;
  }

  return problems.length > 0 ? { error: problems.join('; ') } : { record };
}
