import { useState } from 'react';
import { Link } from 'react-router-dom';
import { latestDataDay, useApi } from '../api.js';
import CostChart from '../components/CostChart.jsx';
import DataTable from '../components/DataTable.jsx';
import PeriodPicker, { presetRanges } from '../components/PeriodPicker.jsx';
import { formatChange, formatDate, formatMoney, GROUP_BY_OPTIONS } from '../format.js';

const STATUS_LABELS = {
  new: 'New',
  removed: 'Removed',
  increased: 'Increased',
  decreased: 'Decreased',
  unchanged: 'Unchanged',
};

// Default: this month so far against all of last month, counted from the latest data day.
function defaultPeriods(anchor) {
  const presets = presetRanges(anchor);
  const pick = (id) => {
    const { from, to } = presets.find((p) => p.id === id);
    return { from, to };
  };
  return { base: pick('last-month'), current: pick('mtd') };
}

function signedMoney(value, currency) {
  if (value === null || value === undefined) return '—';
  const text = formatMoney(Math.abs(value), currency);
  if (value > 0) return `+${text}`;
  if (value < 0) return `−${text}`;
  return text;
}

// "Usage +$20.00, price +$12.00" when the server could split the change.
function splitText(split, currency) {
  if (!split) return '—';
  return `Usage ${signedMoney(split.volume, currency)}, price ${signedMoney(split.rate, currency)}`;
}

function Summary({ result }) {
  const { base, current, change, currency, drivers } = result;
  const direction = change.delta > 0 ? 'rose' : change.delta < 0 ? 'fell' : 'did not change';
  const top = drivers.find((d) => d.status !== 'unchanged');

  return (
    <>
      <div className="stats">
        <div className="stat">
          <span className="stat-label">Base period</span>
          <span className="stat-value">{formatMoney(base.total, currency)}</span>
          <span className="muted">
            {base.days} days, {formatMoney(base.dailyAvg, currency)} a day
          </span>
        </div>
        <div className="stat">
          <span className="stat-label">Current period</span>
          <span className="stat-value">{formatMoney(current.total, currency)}</span>
          <span className="muted">
            {current.days} days, {formatMoney(current.dailyAvg, currency)} a day
          </span>
        </div>
        <div className="stat">
          <span className="stat-label">Change</span>
          <span className="stat-value">{signedMoney(change.delta, currency)}</span>
          <span className="muted">
            {formatChange(change.pctChange)} in total, {formatChange(change.dailyAvgPctChange)} a day
          </span>
        </div>
      </div>

      <p className="compare-summary">
        Cost {direction}
        {change.delta !== 0 && ` by ${formatMoney(Math.abs(change.delta), currency)} (${formatChange(change.pctChange)})`}.
        {top && ` The biggest driver is ${top.key} (${signedMoney(top.delta, currency)}).`}
      </p>
      {base.days !== current.days && (
        <p className="muted">
          The periods have different lengths ({base.days} and {current.days} days), so compare the daily averages as well as the totals.
        </p>
      )}
    </>
  );
}

export default function ComparePage() {
  const imports = useApi('/imports');
  const anchor = latestDataDay(imports.data);
  const [periods, setPeriods] = useState(null);
  const [groupBy, setGroupBy] = useState('serviceName');
  const [currency, setCurrency] = useState('');

  const chosen = periods ?? (anchor ? defaultPeriods(anchor) : null);
  const compare = useApi(
    chosen ? '/costs/compare' : null,
    chosen && {
      baseFrom: chosen.base.from,
      baseTo: chosen.base.to,
      curFrom: chosen.current.from,
      curTo: chosen.current.to,
      groupBy,
      top: 10,
      currency,
    },
  );

  if (imports.loading && !imports.data) return <p className="muted">Loading…</p>;
  if (imports.error) return <p className="error">Could not load imports: {imports.error.message}</p>;
  if (!anchor) {
    return (
      <section>
        <h1>Compare</h1>
        <p>
          No billing data yet. <Link to="/import">Import a FOCUS CSV</Link> to compare periods.
        </p>
      </section>
    );
  }

  const currencies = compare.error?.details?.currencies;
  const r = compare.data;
  const groupLabel = GROUP_BY_OPTIONS.find((o) => o.value === groupBy).label;
  const cur = r?.currency;

  const rows = r
    ? [
        ...r.drivers,
        ...(r.otherDelta !== 0
          ? [{ key: 'Other', status: null, base: null, current: null, delta: r.otherDelta, pctChange: null, dailyAvg: null, split: null, other: true }]
          : []),
      ]
    : [];

  return (
    <section>
      <h1>Compare</h1>
      <div className="compare-periods">
        <PeriodPicker
          label="Base period"
          from={chosen.base.from}
          to={chosen.base.to}
          anchor={anchor}
          onChange={(base) => setPeriods({ ...chosen, base })}
        />
        <PeriodPicker
          label="Current period"
          from={chosen.current.from}
          to={chosen.current.to}
          anchor={anchor}
          onChange={(current) => setPeriods({ ...chosen, current })}
        />
      </div>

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

      {compare.error && <p className="error">{compare.error.message}</p>}
      {compare.loading && !r && <p className="muted">Loading…</p>}

      {r && (
        <>
          <p className="muted">
            {formatDate(r.basePeriod.from)} – {formatDate(r.basePeriod.to)} compared with {formatDate(r.currentPeriod.from)} –{' '}
            {formatDate(r.currentPeriod.to)}
          </p>
          <Summary result={r} />

          <CostChart
            type="bar"
            title={`Change by ${groupLabel.toLowerCase()}`}
            data={r.drivers.filter((d) => d.delta !== 0)}
            xKey="key"
            yKey="delta"
            currency={cur}
            colorBy="sign"
            formatValue={(v) => signedMoney(v, cur)}
          />

          <DataTable
            caption="What drove the change"
            rowKey="key"
            rows={rows}
            columns={[
              { key: 'key', label: groupLabel, sortValue: (d) => (d.other ? null : d.key) },
              { key: 'status', label: 'Status', render: (d) => (d.status ? STATUS_LABELS[d.status] : '—') },
              { key: 'base', label: 'Base', align: 'right', render: (d) => formatMoney(d.base, cur) },
              { key: 'current', label: 'Current', align: 'right', render: (d) => formatMoney(d.current, cur) },
              {
                key: 'delta',
                label: 'Change',
                align: 'right',
                render: (d) => signedMoney(d.delta, cur),
                sortValue: (d) => (d.other ? null : d.delta),
              },
              { key: 'pctChange', label: '% change', align: 'right', render: (d) => formatChange(d.pctChange) },
              {
                key: 'dailyAvg',
                label: 'Daily average',
                align: 'right',
                render: (d) =>
                  d.dailyAvg ? `${formatMoney(d.dailyAvg.base, cur)} → ${formatMoney(d.dailyAvg.current, cur)}` : '—',
                sortValue: (d) => (d.dailyAvg ? d.dailyAvg.delta : null),
              },
              { key: 'split', label: 'Usage vs price', render: (d) => splitText(d.split, cur), sortable: false },
            ]}
            emptyMessage="No costs in either period."
          />
          {r.driverCount > r.drivers.length && (
            <p className="muted">
              Showing the {r.drivers.length} biggest of {r.driverCount}; the rest are summed as Other.
            </p>
          )}
        </>
      )}
    </section>
  );
}
