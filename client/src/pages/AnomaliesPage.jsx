import { useState } from 'react';
import { useApi } from '../api.js';
import DataTable from '../components/DataTable.jsx';
import { formatChange, formatDate, formatMoney } from '../format.js';

const SEVERITY_LABELS = { high: 'High', medium: 'Medium' };

// Which rule flagged the day, in words, with its key number.
function ruleText(a) {
  if (a.method === 'robust_z') return `Unusual spike (z ${a.robustZ.toFixed(1)})`;
  if (a.method === 'pct_over_median') return `${formatChange(a.pctOverMedian, 0)} over a flat baseline`;
  return 'New spend';
}

/** Read-only list of the cost spikes found after each import. */
export default function AnomaliesPage() {
  const [filters, setFilters] = useState({ from: '', to: '', severity: '', key: '' });
  const reversed = filters.from && filters.to && filters.from > filters.to;

  // Dates and severity are filtered by the server; service is filtered here so its menu
  // always lists every service that has anomalies in the chosen dates.
  const anomalies = useApi(reversed ? null : '/anomalies', { from: filters.from, to: filters.to, severity: filters.severity });
  const all = anomalies.data ?? [];
  const services = [...new Set(all.map((a) => a.key))].sort();
  const rows = filters.key ? all.filter((a) => a.key === filters.key) : all;
  const set = (field) => (e) => setFilters((f) => ({ ...f, [field]: e.target.value }));
  const anyFilter = Object.values(filters).some(Boolean);

  return (
    <section>
      <h1>Anomalies</h1>
      <p className="muted">
        Days when a service cost noticeably more than its usual level over the previous 14 days, and at least $10 more. Found
        automatically after each import.
      </p>

      <div className="controls">
        <label>
          From <input type="date" value={filters.from} onChange={set('from')} />
        </label>
        <label>
          To <input type="date" value={filters.to} onChange={set('to')} />
        </label>
        <label>
          Service{' '}
          <select value={filters.key} onChange={set('key')}>
            <option value="">All services</option>
            {services.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label>
          Severity{' '}
          <select value={filters.severity} onChange={set('severity')}>
            <option value="">All</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
          </select>
        </label>
        {anyFilter && (
          <button type="button" onClick={() => setFilters({ from: '', to: '', severity: '', key: '' })}>
            Clear filters
          </button>
        )}
      </div>

      {reversed && (
        <p className="error" role="alert">
          The start date must not be after the end date.
        </p>
      )}
      {anomalies.error && <p className="error">Could not load anomalies: {anomalies.error.message}</p>}
      {anomalies.loading && !anomalies.data ? (
        <p className="muted">Loading…</p>
      ) : (
        !reversed && (
          <DataTable
            caption={`${rows.length} ${rows.length === 1 ? 'anomaly' : 'anomalies'}`}
            rows={rows}
            columns={[
              { key: 'date', label: 'Date', render: (a) => formatDate(a.date) },
              { key: 'key', label: 'Service' },
              {
                key: 'severity',
                label: 'Severity',
                render: (a) => <span className={`severity severity-${a.severity}`}>{SEVERITY_LABELS[a.severity]}</span>,
                sortValue: (a) => (a.severity === 'high' ? 2 : 1),
              },
              { key: 'actualCost', label: 'Cost that day', align: 'right', render: (a) => formatMoney(a.actualCost) },
              { key: 'median', label: 'Usual (median)', align: 'right', render: (a) => formatMoney(a.median) },
              {
                key: 'over',
                label: 'Above usual',
                align: 'right',
                render: (a) => formatMoney(a.actualCost - a.median),
                sortValue: (a) => a.actualCost - a.median,
              },
              { key: 'method', label: 'Why it was flagged', render: ruleText, sortable: false },
            ]}
            emptyMessage={anyFilter ? 'No anomalies match these filters.' : 'No anomalies found. Import billing data to check for spikes.'}
          />
        )
      )}
    </section>
  );
}
