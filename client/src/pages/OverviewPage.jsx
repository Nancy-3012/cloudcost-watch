import { useState } from 'react';
import { Link } from 'react-router-dom';
import { latestDataDay, useApi } from '../api.js';
import CostChart from '../components/CostChart.jsx';
import DataTable from '../components/DataTable.jsx';
import PeriodPicker, { presetRanges } from '../components/PeriodPicker.jsx';
import { formatDate, formatMoney, formatPct, formatShortDate, GROUP_BY_OPTIONS, plural } from '../format.js';

const defaultRange = (anchor) => {
  const { from, to } = presetRanges(anchor).find((p) => p.id === '30d');
  return { from, to };
};

export default function OverviewPage() {
  const imports = useApi('/imports');
  const anchor = latestDataDay(imports.data);
  const [period, setPeriod] = useState(null);
  const [groupBy, setGroupBy] = useState('serviceName');
  const [currency, setCurrency] = useState('');

  const range = period ?? (anchor ? defaultRange(anchor) : null);
  const summary = useApi(range ? '/costs/summary' : null, range && { ...range, groupBy, top: 10, currency });

  if (imports.loading && !imports.data) return <p className="muted">Loading…</p>;
  if (imports.error) return <p className="error">Could not load imports: {imports.error.message}</p>;
  if (!anchor) {
    return (
      <section>
        <h1>Overview</h1>
        <p>
          No billing data yet. <Link to="/import">Import a FOCUS CSV</Link> to get started.
        </p>
      </section>
    );
  }

  // Costs in different currencies can't be added up; the API lists them so the user can pick one.
  const currencies = summary.error?.details?.currencies;
  const s = summary.data;
  const groupLabel = GROUP_BY_OPTIONS.find((o) => o.value === groupBy).label;
  const topRows = s
    ? [...s.top, ...(s.otherCost !== 0 ? [{ key: 'Other', cost: s.otherCost, share: s.total ? s.otherCost / s.total : null, other: true }] : [])]
    : [];

  return (
    <section>
      <h1>Overview</h1>
      <PeriodPicker from={range.from} to={range.to} anchor={anchor} onChange={setPeriod} />

      <div className="controls">
        <label>
          Group by{' '}
          <select value={groupBy} onChange={(e) => setGroupBy(e.target.value)}>
            {GROUP_BY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        {(currencies || currency) && (
          <label>
            Currency{' '}
            <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
              <option value="">Choose…</option>
              {(currencies ?? [currency]).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {summary.error && <p className="error">{summary.error.message}</p>}
      {summary.loading && !s && <p className="muted">Loading…</p>}

      {s && (
        <>
          <div className="stats">
            <div className="stat">
              <span className="stat-label">Total cost</span>
              <span className="stat-value">{formatMoney(s.total, s.currency)}</span>
              <span className="muted">
                {formatDate(s.from)} – {formatDate(s.to)} ({plural(s.days, 'day')})
              </span>
            </div>
            <div className="stat">
              <span className="stat-label">Average per day</span>
              <span className="stat-value">{formatMoney(s.total / s.days, s.currency)}</span>
            </div>
          </div>

          <CostChart
            type="line"
            title="Daily cost"
            data={s.daily}
            xKey="date"
            yKey="cost"
            currency={s.currency}
            formatX={formatShortDate}
          />

          <DataTable
            caption={`Top ${groupLabel.toLowerCase()} by cost`}
            rowKey="key"
            rows={topRows}
            columns={[
              { key: 'key', label: groupLabel, sortValue: (r) => (r.other ? null : r.key) },
              { key: 'cost', label: 'Cost', align: 'right', render: (r) => formatMoney(r.cost, s.currency), sortValue: (r) => (r.other ? null : r.cost) },
              { key: 'share', label: 'Share', align: 'right', render: (r) => formatPct(r.share), sortValue: (r) => (r.other ? null : r.share) },
            ]}
            emptyMessage="No costs in this period."
          />
        </>
      )}
    </section>
  );
}
