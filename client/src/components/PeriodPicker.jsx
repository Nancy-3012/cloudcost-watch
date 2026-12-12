import { useEffect, useState } from 'react';

const DAY_MS = 86_400_000;
const toDate = (key) => new Date(`${key}T00:00:00Z`);
const toKey = (date) => date.toISOString().slice(0, 10);
const addDays = (key, n) => toKey(new Date(toDate(key).getTime() + n * DAY_MS));
const todayKey = () => toKey(new Date());

/**
 * Quick ranges, counted back from `anchor`. Bills are imported after the fact, so pages
 * pass the latest day with data as the anchor rather than today.
 */
export function presetRanges(anchor) {
  const a = toDate(anchor);
  const monthStart = toKey(new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), 1)));
  const lastMonthStart = toKey(new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() - 1, 1)));
  const lastMonthEnd = addDays(monthStart, -1);
  return [
    { id: '7d', label: 'Last 7 days', from: addDays(anchor, -6), to: anchor },
    { id: '30d', label: 'Last 30 days', from: addDays(anchor, -29), to: anchor },
    { id: 'mtd', label: 'Month to date', from: monthStart, to: anchor },
    { id: 'last-month', label: 'Last month', from: lastMonthStart, to: lastMonthEnd },
  ];
}

/**
 * Picks a date range: preset buttons plus two date inputs.
 * Calls onChange({ from, to }) only with a valid range (from <= to).
 */
export default function PeriodPicker({ label = 'Period', from, to, onChange, anchor }) {
  const [draft, setDraft] = useState({ from, to });
  useEffect(() => setDraft({ from, to }), [from, to]);

  const invalid = draft.from && draft.to && draft.from > draft.to;
  const presets = presetRanges(anchor ?? todayKey());

  function update(field, value) {
    const next = { ...draft, [field]: value };
    setDraft(next);
    if (next.from && next.to && next.from <= next.to) onChange(next);
  }

  return (
    <fieldset className="period-picker">
      <legend>{label}</legend>
      <div className="presets">
        {presets.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={p.from === from && p.to === to}
            onClick={() => onChange({ from: p.from, to: p.to })}
          >
            {p.label}
          </button>
        ))}
      </div>
      <label>
        From <input type="date" value={draft.from ?? ''} onChange={(e) => update('from', e.target.value)} />
      </label>
      <label>
        To <input type="date" value={draft.to ?? ''} onChange={(e) => update('to', e.target.value)} />
      </label>
      {invalid && (
        <p className="error" role="alert">
          The start date must not be after the end date.
        </p>
      )}
    </fieldset>
  );
}
