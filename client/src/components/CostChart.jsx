import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatMoney } from '../format.js';

// Colours are CSS custom properties from styles.css (the dataviz reference palette).
const SERIES = 'var(--series-1)';
const UP = 'var(--diverging-up)'; // cost went up
const DOWN = 'var(--diverging-down)'; // cost went down
const GRID = 'var(--grid)';
const AXIS = 'var(--axis)';
const TICK = { fill: 'var(--text-secondary)', fontSize: 12 };

/**
 * One chart component for the app's three charts, all single-series:
 * - type "line": a cost trend (daily cost over time) with a crosshair tooltip
 * - type "bar":  one bar per category; colorBy "sign" colours increases and decreases
 *                (change drivers), "single" uses one colour (budget projections)
 *
 * The title names the series, so there is no legend. Each page shows the same
 * numbers in a DataTable, which is the chart's table view.
 *
 * props: { type, title, data, xKey, yKey, currency, colorBy, formatX, formatValue,
 *          referenceLines: [{ y, label }], height }
 */
export default function CostChart({
  type = 'line',
  title,
  data,
  xKey,
  yKey,
  currency = 'USD',
  colorBy = 'single',
  formatX = (v) => v,
  formatValue = (v) => formatMoney(v, currency),
  referenceLines = [],
  height = 280,
}) {
  const empty = !data || data.length === 0;

  return (
    <figure className="chart" aria-label={title}>
      <figcaption>{title}</figcaption>
      {empty ? (
        <p className="muted chart-empty">No data for this period.</p>
      ) : (
        <ResponsiveContainer width="100%" height={height}>
          {type === 'line' ? (
            <LineChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: 8 }}>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey={xKey} tickFormatter={formatX} tick={TICK} stroke={AXIS} tickLine={false} minTickGap={24} />
              <YAxis tickFormatter={formatValue} tick={TICK} stroke={AXIS} tickLine={false} axisLine={false} width={80} />
              <Tooltip
                formatter={(v) => [formatValue(v), title]}
                labelFormatter={formatX}
                cursor={{ stroke: AXIS, strokeWidth: 1 }}
              />
              {referenceLines.map((r) => (
                <ReferenceLine key={r.label} y={r.y} stroke={AXIS} strokeDasharray="4 4" label={{ value: r.label, fill: 'var(--text-secondary)', fontSize: 12, position: 'insideTopRight' }} />
              ))}
              <Line
                type="monotone"
                dataKey={yKey}
                stroke={SERIES}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--surface)' }}
                isAnimationActive={false}
              />
            </LineChart>
          ) : (
            <BarChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: 8 }} barCategoryGap={2}>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey={xKey} tickFormatter={formatX} tick={TICK} stroke={AXIS} tickLine={false} interval={0} />
              <YAxis tickFormatter={formatValue} tick={TICK} stroke={AXIS} tickLine={false} axisLine={false} width={80} />
              <Tooltip formatter={(v) => [formatValue(v), title]} labelFormatter={formatX} cursor={{ fill: 'var(--hover-wash)' }} />
              <ReferenceLine y={0} stroke={AXIS} />
              {referenceLines.map((r) => (
                <ReferenceLine key={r.label} y={r.y} stroke={AXIS} strokeDasharray="4 4" label={{ value: r.label, fill: 'var(--text-secondary)', fontSize: 12, position: 'insideTopRight' }} />
              ))}
              <Bar dataKey={yKey} radius={[4, 4, 0, 0]} maxBarSize={48} isAnimationActive={false}>
                {data.map((row, i) => (
                  <Cell key={i} fill={colorBy === 'sign' ? (row[yKey] >= 0 ? UP : DOWN) : SERIES} />
                ))}
              </Bar>
            </BarChart>
          )}
        </ResponsiveContainer>
      )}
    </figure>
  );
}
