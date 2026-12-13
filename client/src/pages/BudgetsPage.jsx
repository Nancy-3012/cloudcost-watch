import { useState } from 'react';
import { api, latestDataDay, useApi } from '../api.js';
import CostChart from '../components/CostChart.jsx';
import DataTable from '../components/DataTable.jsx';
import { formatDate, formatMoney } from '../format.js';

const STATUS_LABELS = { ok: 'On track', at_risk: 'At risk', over: 'Over budget', no_data: 'No data' };
const SCOPE_LABELS = { total: 'All costs', service: 'Service', subAccount: 'Account' };
const EMPTY_FORM = { name: '', scopeType: 'total', scopeValue: '', amount: '', currency: 'USD', alertThresholdPct: '80' };

const scopeText = (b) => (b.scopeType === 'total' ? 'All costs' : `${SCOPE_LABELS[b.scopeType]}: ${b.scopeValue}`);
const pct = (v) => (v === null || v === undefined ? '—' : `${v.toFixed(1)}%`);

function BudgetForm({ editing, onSaved, onCancel }) {
  const [form, setForm] = useState(
    editing
      ? {
          name: editing.name,
          scopeType: editing.scopeType,
          scopeValue: editing.scopeValue ?? '',
          amount: String(editing.amount),
          currency: editing.currency,
          alertThresholdPct: String(editing.alertThresholdPct),
        }
      : EMPTY_FORM,
  );
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  async function onSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const body = {
      name: form.name,
      scopeType: form.scopeType,
      ...(form.scopeType !== 'total' && form.scopeValue ? { scopeValue: form.scopeValue } : {}),
      amount: Number(form.amount),
      currency: form.currency,
      alertThresholdPct: Number(form.alertThresholdPct),
    };
    try {
      if (editing) await api.put(`/budgets/${editing._id}`, body);
      else await api.post('/budgets', body);
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const details = Array.isArray(error?.details) ? error.details : [];

  return (
    <form className="budget-form" onSubmit={onSubmit} aria-label={editing ? `Edit budget ${editing.name}` : 'New budget'}>
      <h2>{editing ? `Edit “${editing.name}”` : 'New budget'}</h2>
      <div className="form-grid">
        <label>
          Name <input value={form.name} onChange={set('name')} required />
        </label>
        <label>
          Covers{' '}
          <select value={form.scopeType} onChange={set('scopeType')}>
            <option value="total">All costs</option>
            <option value="service">One service</option>
            <option value="subAccount">One account</option>
          </select>
        </label>
        {form.scopeType !== 'total' && (
          <label>
            {form.scopeType === 'service' ? 'Service name' : 'Account name'}{' '}
            <input value={form.scopeValue} onChange={set('scopeValue')} required />
          </label>
        )}
        <label>
          Monthly amount <input type="number" min="0.01" step="0.01" value={form.amount} onChange={set('amount')} required />
        </label>
        <label>
          Currency <input value={form.currency} onChange={set('currency')} maxLength={3} size={4} required />
        </label>
        <label>
          Alert at (% of budget){' '}
          <input type="number" min="1" max="100" value={form.alertThresholdPct} onChange={set('alertThresholdPct')} required />
        </label>
      </div>

      {error && (
        <div className="notice notice-error" role="alert">
          <p>
            <strong>Could not save:</strong> {error.message}
          </p>
          {details.length > 0 && (
            <ul>
              {details.map((d) => (
                <li key={`${d.path}-${d.message}`}>
                  {d.path}: {d.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="form-actions">
        <button type="submit" disabled={busy}>
          {busy ? 'Saving…' : editing ? 'Save changes' : 'Add budget'}
        </button>
        {editing && (
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

export default function BudgetsPage() {
  const imports = useApi('/imports');
  const anchor = latestDataDay(imports.data);
  const [month, setMonth] = useState(null);
  const [editing, setEditing] = useState(null);
  const [formKey, setFormKey] = useState(0);

  // Default to the month of the latest imported data; bills are historical.
  const chosenMonth = month ?? (anchor ? anchor.slice(0, 7) : null);
  const forecast = useApi(chosenMonth ? '/budgets/forecast' : null, { month: chosenMonth });
  // With no data there is no month to project, but saved budgets should still be listed.
  const plain = useApi(imports.data && !chosenMonth ? '/budgets' : null);
  const items = chosenMonth
    ? (forecast.data?.budgets ?? [])
    : (plain.data ?? []).map((budget) => ({ budget, status: 'no_data', asOf: null }));
  const listing = chosenMonth ? forecast : plain;
  const [actionError, setActionError] = useState(null);

  function resetForm() {
    setEditing(null);
    setFormKey((k) => k + 1);
  }

  function onSaved() {
    resetForm();
    listing.reload();
  }

  async function onDelete(budget) {
    if (!window.confirm(`Delete the budget “${budget.name}”?`)) return;
    setActionError(null);
    try {
      await api.del(`/budgets/${budget._id}`);
      if (editing?._id === budget._id) resetForm();
    } catch (err) {
      setActionError(err);
    }
    listing.reload();
  }

  if (imports.loading && !imports.data) return <p className="muted">Loading…</p>;

  const asOfDays = [...new Set(items.map((i) => i.asOf).filter(Boolean))];
  const chartData = items
    .filter((i) => i.status !== 'no_data')
    .map((i) => ({ name: i.budget.name, projectedPct: i.projectedPct }));

  return (
    <section>
      <h1>Budgets</h1>

      <div className="controls">
        <label>
          Month{' '}
          <input
            type="month"
            value={chosenMonth ?? ''}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
          />
        </label>
      </div>

      {!chosenMonth && <p className="muted">No billing data yet, so there is nothing to project. You can still add budgets.</p>}
      {listing.error && <p className="error">Could not load budgets: {listing.error.message}</p>}
      {actionError && <p className="error">Could not delete: {actionError.message}</p>}
      {asOfDays.length > 0 && (
        <p className="muted">
          Projected from costs up to {asOfDays.map(formatDate).join(' and ')}: spend so far plus the average of the last 7 days for
          each day left in the month.
        </p>
      )}

      {chartData.length > 0 && (
        <CostChart
          type="bar"
          title="Projected month-end spend, % of budget"
          data={chartData}
          xKey="name"
          yKey="projectedPct"
          formatValue={(v) => `${Math.round(v)}%`}
          referenceLines={[{ y: 100, label: 'Budget' }]}
        />
      )}

      {listing.loading && !listing.data ? (
        <p className="muted">Loading…</p>
      ) : (
        <DataTable
          caption="Budgets"
          rowKey={(i) => i.budget._id}
          rows={items}
          columns={[
            { key: 'name', label: 'Name', render: (i) => i.budget.name, sortValue: (i) => i.budget.name },
            { key: 'scope', label: 'Covers', render: (i) => scopeText(i.budget), sortValue: (i) => scopeText(i.budget) },
            {
              key: 'amount',
              label: 'Budget',
              align: 'right',
              render: (i) => formatMoney(i.budget.amount, i.budget.currency),
              sortValue: (i) => i.budget.amount,
            },
            { key: 'monthToDate', label: 'Spent so far', align: 'right', render: (i) => formatMoney(i.monthToDate, i.budget.currency) },
            { key: 'projected', label: 'Projected', align: 'right', render: (i) => formatMoney(i.projected, i.budget.currency) },
            { key: 'projectedPct', label: '% of budget', align: 'right', render: (i) => pct(i.projectedPct) },
            {
              key: 'status',
              label: 'Status',
              render: (i) => <span className={`status status-${i.status}`}>{STATUS_LABELS[i.status]}</span>,
              sortValue: (i) => ['ok', 'at_risk', 'over', 'no_data'].indexOf(i.status),
            },
            {
              key: 'actions',
              label: '',
              sortable: false,
              render: (i) => (
                <span className="row-actions">
                  <button type="button" className="link-button" onClick={() => setEditing(i.budget)} aria-label={`Edit ${i.budget.name}`}>
                    Edit
                  </button>
                  <button type="button" className="link-button" onClick={() => onDelete(i.budget)} aria-label={`Delete ${i.budget.name}`}>
                    Delete
                  </button>
                </span>
              ),
            },
          ]}
          emptyMessage="No budgets yet. Add one below."
        />
      )}

      <BudgetForm key={editing ? editing._id : `new-${formKey}`} editing={editing} onSaved={onSaved} onCancel={resetForm} />
    </section>
  );
}
