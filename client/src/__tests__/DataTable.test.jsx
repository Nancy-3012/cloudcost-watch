import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import DataTable from '../components/DataTable.jsx';
import PeriodPicker, { presetRanges } from '../components/PeriodPicker.jsx';
import CostChart from '../components/CostChart.jsx';

const rows = [
  { key: 'Amazon S3', delta: 340, pct: 0.23 },
  { key: 'Amazon EC2', delta: 155.65, pct: 0.05 },
  { key: 'Amazon RDS', delta: -150, pct: null },
  { key: 'AWS Lambda', delta: -3.7, pct: -0.06 },
];

const columns = [
  { key: 'key', label: 'Service' },
  { key: 'delta', label: 'Change', align: 'right', render: (r) => `$${r.delta}` },
  { key: 'pct', label: '%', align: 'right' },
];

const firstColumn = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((tr) => within(tr).getAllByRole('cell')[0].textContent);

describe('DataTable', () => {
  it('renders rows with custom cells, right-aligning number columns', () => {
    render(<DataTable columns={columns} rows={rows} rowKey="key" caption="Drivers" />);
    expect(screen.getByRole('table', { name: 'Drivers' })).toBeInTheDocument();
    expect(firstColumn()).toEqual(['Amazon S3', 'Amazon EC2', 'Amazon RDS', 'AWS Lambda']);
    expect(screen.getByText('$155.65')).toHaveClass('num');
  });

  it('starts with the initial sort and toggles direction on header click', () => {
    render(<DataTable columns={columns} rows={rows} rowKey="key" initialSort={{ key: 'delta', dir: 'asc' }} />);
    expect(firstColumn()).toEqual(['Amazon RDS', 'AWS Lambda', 'Amazon EC2', 'Amazon S3']);
    const header = screen.getByRole('columnheader', { name: /Change/ });
    expect(header).toHaveAttribute('aria-sort', 'ascending');

    fireEvent.click(within(header).getByRole('button'));
    expect(header).toHaveAttribute('aria-sort', 'descending');
    expect(firstColumn()).toEqual(['Amazon S3', 'Amazon EC2', 'AWS Lambda', 'Amazon RDS']);
  });

  it('sorts text, and puts missing values last in both directions', () => {
    render(<DataTable columns={columns} rows={rows} rowKey="key" />);
    fireEvent.click(screen.getByRole('button', { name: /^%/ }));
    expect(firstColumn()).toEqual(['AWS Lambda', 'Amazon EC2', 'Amazon S3', 'Amazon RDS']);
    fireEvent.click(screen.getByRole('button', { name: /^%/ }));
    expect(firstColumn()).toEqual(['Amazon S3', 'Amazon EC2', 'AWS Lambda', 'Amazon RDS']);

    fireEvent.click(screen.getByRole('button', { name: /Service/ }));
    expect(firstColumn()).toEqual(['Amazon EC2', 'Amazon RDS', 'Amazon S3', 'AWS Lambda']);
  });

  it('uses sortValue when given and can make a column unsortable', () => {
    const cols = [
      { key: 'key', label: 'Service', sortable: false },
      { key: 'size', label: 'Size', sortValue: (r) => Math.abs(r.delta), render: (r) => Math.abs(r.delta) },
    ];
    render(<DataTable columns={cols} rows={rows} rowKey="key" initialSort={{ key: 'size', dir: 'desc' }} />);
    expect(firstColumn()).toEqual(['Amazon S3', 'Amazon EC2', 'Amazon RDS', 'AWS Lambda']);
    expect(within(screen.getByRole('columnheader', { name: 'Service' })).queryByRole('button')).toBeNull();
  });

  it('shows a message when there are no rows', () => {
    render(<DataTable columns={columns} rows={[]} emptyMessage="No imports yet." />);
    expect(screen.getByText('No imports yet.')).toBeInTheDocument();
  });
});

describe('PeriodPicker', () => {
  it('builds presets from the anchor day', () => {
    expect(presetRanges('2024-09-29')).toEqual([
      { id: '7d', label: 'Last 7 days', from: '2024-09-23', to: '2024-09-29' },
      { id: '30d', label: 'Last 30 days', from: '2024-08-31', to: '2024-09-29' },
      { id: 'mtd', label: 'Month to date', from: '2024-09-01', to: '2024-09-29' },
      { id: 'last-month', label: 'Last month', from: '2024-08-01', to: '2024-08-31' },
    ]);
    expect(presetRanges('2024-01-15').at(-1)).toMatchObject({ from: '2023-12-01', to: '2023-12-31' });
  });

  it('applies a preset and marks it pressed', () => {
    const onChange = vi.fn();
    const { rerender } = render(<PeriodPicker from="2024-09-01" to="2024-09-29" anchor="2024-09-29" onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Month to date' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Last month' }));
    expect(onChange).toHaveBeenCalledWith({ from: '2024-08-01', to: '2024-08-31' });
    rerender(<PeriodPicker from="2024-08-01" to="2024-08-31" anchor="2024-09-29" onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Last month' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('From')).toHaveValue('2024-08-01');
  });

  it('reports typed dates, but not a reversed range', () => {
    const onChange = vi.fn();
    render(<PeriodPicker from="2024-09-01" to="2024-09-29" anchor="2024-09-29" onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2024-09-15' } });
    expect(onChange).toHaveBeenLastCalledWith({ from: '2024-09-01', to: '2024-09-15' });

    onChange.mockClear();
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2024-09-20' } });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('The start date must not be after the end date.');
  });
});

describe('CostChart', () => {
  it('names the chart by its title and says when there is no data', () => {
    render(<CostChart type="line" title="Daily cost" data={[]} xKey="date" yKey="cost" />);
    expect(screen.getByRole('figure', { name: 'Daily cost' })).toBeInTheDocument();
    expect(screen.getByText('No data for this period.')).toBeInTheDocument();
  });

  it('renders line and bar charts without errors', () => {
    const data = [
      { date: '2024-09-01', cost: 242.1 },
      { date: '2024-09-02', cost: -10 },
    ];
    for (const type of ['line', 'bar']) {
      const { unmount } = render(<CostChart type={type} title={`Chart ${type}`} data={data} xKey="date" yKey="cost" colorBy="sign" />);
      expect(screen.getByRole('figure', { name: `Chart ${type}` })).toBeInTheDocument();
      expect(screen.queryByText('No data for this period.')).toBeNull();
      unmount();
    }
  });
});
