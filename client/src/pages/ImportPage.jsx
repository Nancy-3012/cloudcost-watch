import { useState } from 'react';
import { api, useApi } from '../api.js';
import DataTable from '../components/DataTable.jsx';
import { formatDate, formatMoney, plural } from '../format.js';

function ImportResult({ result }) {
  if (!result) return null;

  if (!result.ok) {
    const { error } = result;
    const missing = error.details?.missing;
    return (
      <div className="notice notice-error" role="alert">
        <p>
          <strong>Import failed:</strong> {error.message}
        </p>
        {missing && (
          <>
            <p>The file needs these FOCUS columns:</p>
            <ul>
              {missing.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </>
        )}
        {error.details?.importId && <p className="muted">It is listed below as a failed import.</p>}
      </div>
    );
  }

  const d = result.data;
  return (
    <div className="notice notice-ok" role="status">
      <p>
        <strong>Imported {d.rowCount.toLocaleString('en-US')} rows</strong> from {d.fileName} ({d.provider}, {d.currency},{' '}
        {formatDate(d.periodStart)} – {formatDate(d.periodEnd)}).
      </p>
      <p>
        {d.rejectedCount > 0 ? `${d.rejectedCount} rows were skipped.` : 'No rows were skipped.'}{' '}
        {d.anomalies?.error
          ? `Anomaly detection failed: ${d.anomalies.error}`
          : `${plural(d.anomalies?.detected ?? 0, 'anomaly', 'anomalies')} found.`}
      </p>
      {d.rowErrors?.length > 0 && (
        <details>
          <summary>Skipped rows</summary>
          <ul>
            {d.rowErrors.map((e) => (
              <li key={`${e.line}-${e.message}`}>
                Line {e.line}: {e.message}
              </li>
            ))}
          </ul>
          {d.rejectedCount > d.rowErrors.length && (
            <p className="muted">Showing the first {d.rowErrors.length} of {d.rejectedCount}.</p>
          )}
        </details>
      )}
    </div>
  );
}

export default function ImportPage() {
  const imports = useApi('/imports');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  async function onSubmit(event) {
    event.preventDefault();
    if (!file) return;
    setBusy(true);
    setResult(null);
    try {
      setResult({ ok: true, data: await api.upload('/imports', file) });
    } catch (error) {
      setResult({ ok: false, error });
    } finally {
      setBusy(false);
      imports.reload();
    }
  }

  async function onDelete(row) {
    if (!window.confirm(`Delete ${row.fileName} with its cost rows and anomalies?`)) return;
    try {
      await api.del(`/imports/${row._id}`);
    } catch (error) {
      setResult({ ok: false, error });
    }
    imports.reload();
  }

  const columns = [
    { key: 'fileName', label: 'File' },
    { key: 'status', label: 'Status' },
    {
      key: 'periodStart',
      label: 'Period',
      render: (r) => (r.periodStart ? `${formatDate(r.periodStart)} – ${formatDate(r.periodEnd)}` : '—'),
    },
    { key: 'rowCount', label: 'Rows', align: 'right', render: (r) => r.rowCount.toLocaleString('en-US') },
    { key: 'rejectedCount', label: 'Skipped', align: 'right' },
    {
      key: 'totalEffectiveCost',
      label: 'Total',
      align: 'right',
      render: (r) => (r.status === 'completed' ? formatMoney(r.totalEffectiveCost, r.currency) : '—'),
    },
    { key: 'createdAt', label: 'Imported', render: (r) => formatDate(r.createdAt) },
    {
      key: 'actions',
      label: '',
      sortable: false,
      render: (r) => (
        <button type="button" className="link-button" onClick={() => onDelete(r)} aria-label={`Delete ${r.fileName}`}>
          Delete
        </button>
      ),
    },
  ];

  return (
    <section>
      <h1>Import</h1>
      <form className="upload-form" onSubmit={onSubmit}>
        <label>
          FOCUS billing CSV{' '}
          <input type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files[0] ?? null)} />
        </label>
        <button type="submit" disabled={!file || busy}>
          {busy ? 'Importing…' : 'Import'}
        </button>
      </form>

      <ImportResult result={result} />

      <h2>Past imports</h2>
      {imports.error && <p className="error">Could not load imports: {imports.error.message}</p>}
      {imports.loading && !imports.data ? (
        <p className="muted">Loading…</p>
      ) : (
        <DataTable columns={columns} rows={imports.data ?? []} emptyMessage="No imports yet." />
      )}
    </section>
  );
}
