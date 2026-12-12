import { parse, CsvError } from 'csv-parse';
import { Import, MAX_ROW_ERRORS } from '../models/Import.js';
import { CostRecord } from '../models/CostRecord.js';
import { Anomaly } from '../models/Anomaly.js';
import { HttpError } from '../utils/httpError.js';
import { parseRow, resolveHeader } from './focusParser.service.js';
import { runAnomalyDetection } from './anomaly.service.js';

export const BATCH_SIZE = 1000;

function csvRows(buffer) {
  // info: true gives each row its line number in the file.
  return parse(buffer, { bom: true, info: true, relax_column_count: true, skip_empty_lines: true });
}

/**
 * Imports one FOCUS CSV.
 * - A header without the required columns is rejected (400) before anything is stored.
 * - Bad rows are skipped and listed in rowErrors (first 100).
 * - Rows are inserted in batches of BATCH_SIZE.
 * - A file with more than one currency, no valid rows, or broken CSV is rolled back
 *   and the Import is kept with status "failed".
 */
export async function importCsv({ buffer, fileName }) {
  const rows = csvRows(buffer);
  const iterator = rows[Symbol.asyncIterator]();

  let header;
  try {
    const first = await iterator.next();
    if (first.done) throw new HttpError(400, 'The file is empty');
    header = resolveHeader(first.value.record);
  } catch (err) {
    rows.destroy();
    throw toImportError(err);
  }

  const doc = await Import.create({ fileName, focusVersionHint: header.focusVersionHint });
  const stats = {
    rowCount: 0,
    rejectedCount: 0,
    rowErrors: [],
    providers: new Set(),
    currency: null,
    periodStart: null,
    periodEnd: null,
    totalEffectiveCost: 0,
  };

  try {
    let batch = [];
    for await (const { record: row, info } of { [Symbol.asyncIterator]: () => iterator }) {
      const { record, error } = parseRow(row, header);
      if (error) {
        stats.rejectedCount += 1;
        if (stats.rowErrors.length < MAX_ROW_ERRORS) stats.rowErrors.push({ line: info.lines, message: error });
        continue;
      }

      if (stats.currency === null) stats.currency = record.currency;
      else if (record.currency !== stats.currency) {
        throw new HttpError(
          400,
          `The file mixes currencies (${stats.currency} and ${record.currency} on line ${info.lines}); one currency per import is supported`,
        );
      }

      record.importId = doc._id;
      batch.push(record);
      stats.rowCount += 1;
      stats.providers.add(record.provider);
      stats.totalEffectiveCost += record.effectiveCost;
      const start = record.chargePeriodStart;
      if (!stats.periodStart || start < stats.periodStart) stats.periodStart = start;
      if (!stats.periodEnd || start > stats.periodEnd) stats.periodEnd = start;

      if (batch.length >= BATCH_SIZE) {
        await CostRecord.insertMany(batch);
        batch = [];
      }
    }
    if (batch.length > 0) await CostRecord.insertMany(batch);

    if (stats.rowCount === 0) {
      throw new HttpError(422, 'The file has no valid rows', { rowErrors: stats.rowErrors.slice(0, 10) });
    }
  } catch (err) {
    rows.destroy();
    const failure = toImportError(err);
    await CostRecord.deleteMany({ importId: doc._id });
    await Import.updateOne(
      { _id: doc._id },
      {
        status: 'failed',
        rowCount: 0,
        rejectedCount: stats.rejectedCount,
        rowErrors: [{ line: 0, message: failure.message }, ...stats.rowErrors].slice(0, MAX_ROW_ERRORS),
      },
    );
    if (failure instanceof HttpError) {
      failure.details = { ...(failure.details ?? {}), importId: String(doc._id) };
    }
    throw failure;
  }

  Object.assign(doc, {
    status: 'completed',
    rowCount: stats.rowCount,
    rejectedCount: stats.rejectedCount,
    rowErrors: stats.rowErrors,
    provider: [...stats.providers].sort().join(', '),
    currency: stats.currency,
    periodStart: stats.periodStart,
    periodEnd: stats.periodEnd,
    totalEffectiveCost: stats.totalEffectiveCost,
  });
  await doc.save();

  // The rows are stored either way; if detection fails, say so instead of failing the import.
  let anomalies;
  try {
    anomalies = { detected: await runAnomalyDetection(doc) };
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') console.error('Anomaly detection failed', err);
    anomalies = { error: err.message };
  }
  return { ...doc.toObject(), anomalies };
}

function toImportError(err) {
  if (err instanceof CsvError) {
    return new HttpError(400, `The CSV could not be read: ${err.message}`);
  }
  return err;
}

export function listImports() {
  return Import.find().select('-rowErrors').sort({ createdAt: -1, _id: -1 }).lean();
}

export async function getImport(id) {
  const doc = await Import.findById(id).lean();
  if (!doc) throw new HttpError(404, `Import ${id} not found`);
  return doc;
}

// Removes the import with its cost rows and anomalies.
export async function deleteImport(id) {
  const doc = await Import.findById(id);
  if (!doc) throw new HttpError(404, `Import ${id} not found`);
  await CostRecord.deleteMany({ importId: doc._id });
  await Anomaly.deleteMany({ importId: doc._id });
  await doc.deleteOne();
}
