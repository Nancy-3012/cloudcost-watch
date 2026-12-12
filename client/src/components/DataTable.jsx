import { useMemo, useState } from 'react';

/**
 * A sortable table used by the Import, Compare, Anomalies and Budgets pages.
 *
 * columns: [{ key, label, render?(row), sortValue?(row), align?: 'left' | 'right', sortable?: boolean }]
 *   - render: what to show (defaults to row[key])
 *   - sortValue: what to sort by (defaults to row[key]); null/undefined always sort last
 * rows: array of objects; rowKey: field name or (row) => key
 * initialSort: { key, dir: 'asc' | 'desc' }
 */
export default function DataTable({ columns, rows, rowKey = '_id', initialSort, caption, emptyMessage = 'Nothing to show.' }) {
  const [sort, setSort] = useState(initialSort ?? null);

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const column = columns.find((c) => c.key === sort.key);
    if (!column) return rows;
    const value = column.sortValue ?? ((row) => row[column.key]);
    const factor = sort.dir === 'desc' ? -1 : 1;
    return [...rows].sort((a, b) => {
      const va = value(a);
      const vb = value(b);
      const aMissing = va === null || va === undefined;
      const bMissing = vb === null || vb === undefined;
      if (aMissing || bMissing) return aMissing === bMissing ? 0 : aMissing ? 1 : -1;
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * factor;
      return String(va).localeCompare(String(vb)) * factor;
    });
  }, [rows, columns, sort]);

  function toggle(key) {
    setSort((current) =>
      current?.key === key ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' },
    );
  }

  const keyOf = typeof rowKey === 'function' ? rowKey : (row) => row[rowKey];

  return (
    <table className="data-table">
      {caption && <caption>{caption}</caption>}
      <thead>
        <tr>
          {columns.map((c) => {
            const active = sort?.key === c.key;
            const ariaSort = active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none';
            return (
              <th key={c.key} scope="col" className={c.align === 'right' ? 'num' : undefined} aria-sort={c.sortable === false ? undefined : ariaSort}>
                {c.sortable === false ? (
                  c.label
                ) : (
                  <button type="button" onClick={() => toggle(c.key)}>
                    {c.label}
                    <span aria-hidden="true" className="sort-mark">
                      {active ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}
                    </span>
                  </button>
                )}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {sorted.length === 0 ? (
          <tr>
            <td colSpan={columns.length} className="muted empty">
              {emptyMessage}
            </td>
          </tr>
        ) : (
          sorted.map((row) => (
            <tr key={keyOf(row)}>
              {columns.map((c) => (
                <td key={c.key} className={c.align === 'right' ? 'num' : undefined}>
                  {c.render ? c.render(row) : row[c.key]}
                </td>
              ))}
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}
