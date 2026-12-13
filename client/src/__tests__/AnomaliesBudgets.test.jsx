import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AnomaliesPage from '../pages/AnomaliesPage.jsx';
import BudgetsPage from '../pages/BudgetsPage.jsx';

const json = (status, body) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// routes: "METHOD /path" -> handler(url, init)
function mockApi(routes) {
  const fetch = vi.fn(async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const path = url.replace(/^\/api/, '').split('?')[0];
    const handler = routes[`${method} ${path}`];
    if (!handler) throw new Error(`Unexpected request ${method} ${url}`);
    return handler(url, init);
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const renderPage = (page) => render(<MemoryRouter>{page}</MemoryRouter>);
const bodyRows = (table) => within(table).getAllByRole('row').slice(1);
const cellsOf = (row) => within(row).getAllByRole('cell').map((c) => c.textContent);

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ANOMALIES = [
  { _id: 'x1', date: '2024-09-20T00:00:00.000Z', key: 'Amazon EC2', actualCost: 315, median: 105, mad: 2.1, robustZ: 67.45, pctOverMedian: 2, method: 'robust_z', severity: 'high' },
  { _id: 'x2', date: '2024-09-12T00:00:00.000Z', key: 'Amazon RDS', actualCost: 120, median: 75, mad: 0, robustZ: null, pctOverMedian: 0.6, method: 'pct_over_median', severity: 'medium' },
  { _id: 'x3', date: '2024-09-09T00:00:00.000Z', key: 'Amazon S3', actualCost: 80, median: 0, mad: 0, robustZ: null, pctOverMedian: null, method: 'new_spend', severity: 'high' },
];

describe('AnomaliesPage', () => {
  it('lists anomalies with a text severity label and the rule that flagged each', async () => {
    mockApi({ 'GET /anomalies': () => json(200, ANOMALIES) });
    renderPage(<AnomaliesPage />);
    const table = await screen.findByRole('table', { name: '3 anomalies' });
    expect(bodyRows(table).map(cellsOf)).toEqual([
      ['20 Sep 2024', 'Amazon EC2', 'High', '$315.00', '$105.00', '$210.00', 'Unusual spike (z 67.5)'],
      ['12 Sep 2024', 'Amazon RDS', 'Medium', '$120.00', '$75.00', '$45.00', '+60% over a flat baseline'],
      ['9 Sep 2024', 'Amazon S3', 'High', '$80.00', '$0.00', '$80.00', 'New spend'],
    ]);
    expect(within(table).getAllByText('High')[0]).toHaveClass('severity', 'severity-high');
    // Read-only: no edit or acknowledge controls.
    expect(within(table).queryByRole('button', { name: /acknowledge|dismiss|edit|delete/i })).toBeNull();
  });

  it('filters by date and severity on the server and by service here', async () => {
    const fetch = mockApi({
      'GET /anomalies': (url) => json(200, url.includes('severity=high') ? ANOMALIES.filter((a) => a.severity === 'high') : ANOMALIES),
    });
    renderPage(<AnomaliesPage />);
    await screen.findByRole('table', { name: '3 anomalies' });

    fireEvent.change(screen.getByLabelText('Severity'), { target: { value: 'high' } });
    await screen.findByRole('table', { name: '2 anomalies' });

    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2024-09-10' } });
    await waitFor(() => expect(fetch.mock.calls.at(-1)[0]).toBe('/api/anomalies?from=2024-09-10&severity=high'));

    fireEvent.change(screen.getByLabelText('Service'), { target: { value: 'Amazon S3' } });
    const table = await screen.findByRole('table', { name: '1 anomaly' });
    expect(cellsOf(bodyRows(table)[0])[1]).toBe('Amazon S3');

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await screen.findByRole('table', { name: '3 anomalies' });
    expect(fetch.mock.calls.at(-1)[0]).toBe('/api/anomalies');
  });

  it('does not query a reversed date range, and explains an empty result', async () => {
    const fetch = mockApi({ 'GET /anomalies': () => json(200, []) });
    renderPage(<AnomaliesPage />);
    expect(await screen.findByText('No anomalies found. Import billing data to check for spikes.')).toBeInTheDocument();

    const calls = fetch.mock.calls.length;
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2024-09-20' } });
    await waitFor(() => expect(fetch.mock.calls.length).toBeGreaterThan(calls));
    const afterFrom = fetch.mock.calls.length;
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2024-09-01' } });
    expect(screen.getByRole('alert')).toHaveTextContent('The start date must not be after the end date.');
    expect(fetch.mock.calls.length).toBe(afterFrom);
  });
});

const IMPORTS = [{ _id: 'i1', status: 'completed', periodEnd: '2024-09-29T00:00:00.000Z' }];
const B_TOTAL = { _id: 'b1', name: 'Total', scopeType: 'total', amount: 7000, currency: 'USD', alertThresholdPct: 80 };
const B_EC2 = { _id: 'b2', name: 'EC2', scopeType: 'service', scopeValue: 'Amazon EC2', amount: 4000, currency: 'USD', alertThresholdPct: 80 };
const FORECAST = {
  month: '2024-09',
  budgets: [
    { budget: B_EC2, month: '2024-09', asOf: '2024-09-29', daysInMonth: 30, monthToDate: 3268.65, projected: 3374.1, projectedPct: 84.35, status: 'at_risk' },
    { budget: B_TOTAL, month: '2024-09', asOf: '2024-09-29', daysInMonth: 30, monthToDate: 7315.75, projected: 7566.242857, projectedPct: 108.09, status: 'over' },
  ],
};

describe('BudgetsPage', () => {
  it('shows each budget’s projection for the latest data month, with a text status', async () => {
    const fetch = mockApi({ 'GET /imports': () => json(200, IMPORTS), 'GET /budgets/forecast': () => json(200, FORECAST) });
    renderPage(<BudgetsPage />);
    const table = await screen.findByRole('table', { name: 'Budgets' });

    expect(fetch.mock.calls.map(([u]) => u)).toContain('/api/budgets/forecast?month=2024-09');
    expect(screen.getByLabelText('Month')).toHaveValue('2024-09');
    expect(screen.getByText(/Projected from costs up to 29 Sep 2024/)).toBeInTheDocument();
    expect(screen.getByRole('figure', { name: 'Projected month-end spend, % of budget' })).toBeInTheDocument();

    expect(bodyRows(table).map((r) => cellsOf(r).slice(0, 7))).toEqual([
      ['EC2', 'Service: Amazon EC2', '$4,000.00', '$3,268.65', '$3,374.10', '84.3%', 'At risk'],
      ['Total', 'All costs', '$7,000.00', '$7,315.75', '$7,566.24', '108.1%', 'Over budget'],
    ]);
    expect(within(table).getByText('Over budget')).toHaveClass('status', 'status-over');
  });

  it('adds a budget, sending numbers, and refreshes', async () => {
    let created = false;
    const fetch = mockApi({
      'GET /imports': () => json(200, IMPORTS),
      'GET /budgets/forecast': () => json(200, created ? FORECAST : { month: '2024-09', budgets: [] }),
      'POST /budgets': () => {
        created = true;
        return json(201, B_EC2);
      },
    });
    renderPage(<BudgetsPage />);
    expect(await screen.findByText('No budgets yet. Add one below.')).toBeInTheDocument();

    const form = screen.getByRole('form', { name: 'New budget' });
    fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'EC2' } });
    fireEvent.change(within(form).getByLabelText('Covers'), { target: { value: 'service' } });
    fireEvent.change(within(form).getByLabelText('Service name'), { target: { value: 'Amazon EC2' } });
    fireEvent.change(within(form).getByLabelText('Monthly amount'), { target: { value: '4000' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Add budget' }));

    await screen.findByText('Over budget');
    const post = fetch.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(post[1].body)).toEqual({
      name: 'EC2',
      scopeType: 'service',
      scopeValue: 'Amazon EC2',
      amount: 4000,
      currency: 'USD',
      alertThresholdPct: 80,
    });
  });

  it('shows the server’s validation errors', async () => {
    mockApi({
      'GET /imports': () => json(200, IMPORTS),
      'GET /budgets/forecast': () => json(200, { month: '2024-09', budgets: [] }),
      'POST /budgets': () => json(400, { error: 'Invalid request', details: [{ in: 'body', path: 'amount', message: 'Too small: expected number to be >0' }] }),
    });
    renderPage(<BudgetsPage />);
    const form = await screen.findByRole('form', { name: 'New budget' });
    // A value the browser's own checks accept, so the request reaches the (mocked) server, which rejects it.
    fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'Tiny' } });
    fireEvent.change(within(form).getByLabelText('Monthly amount'), { target: { value: '5' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Add budget' }));

    const alert = await within(form).findByRole('alert');
    expect(alert).toHaveTextContent('Could not save: Invalid request');
    expect(alert).toHaveTextContent('amount: Too small: expected number to be >0');
  });

  it('edits with PUT and deletes after confirming', async () => {
    const fetch = mockApi({
      'GET /imports': () => json(200, IMPORTS),
      'GET /budgets/forecast': () => json(200, FORECAST),
      'PUT /budgets/b1': () => json(200, { ...B_TOTAL, amount: 8000 }),
      'DELETE /budgets/b2': () => new Response(null, { status: 204 }),
    });
    renderPage(<BudgetsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Total' }));

    const form = screen.getByRole('form', { name: 'Edit budget Total' });
    expect(within(form).getByLabelText('Name')).toHaveValue('Total');
    fireEvent.change(within(form).getByLabelText('Monthly amount'), { target: { value: '8000' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save changes' }));
    await screen.findByRole('form', { name: 'New budget' });
    const put = fetch.mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(JSON.parse(put[1].body)).toMatchObject({ name: 'Total', scopeType: 'total', amount: 8000 });
    expect(JSON.parse(put[1].body)).not.toHaveProperty('scopeValue');

    fireEvent.click(screen.getByRole('button', { name: 'Delete EC2' }));
    expect(window.confirm).toHaveBeenCalledWith('Delete the budget “EC2”?');
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/budgets/b2', expect.objectContaining({ method: 'DELETE' })));
  });

  it('re-queries when the month changes, and lists budgets even with no data', async () => {
    const fetch = mockApi({ 'GET /imports': () => json(200, IMPORTS), 'GET /budgets/forecast': () => json(200, FORECAST) });
    renderPage(<BudgetsPage />);
    await screen.findByRole('table', { name: 'Budgets' });
    fireEvent.change(screen.getByLabelText('Month'), { target: { value: '2024-08' } });
    await waitFor(() => expect(fetch.mock.calls.at(-1)[0]).toBe('/api/budgets/forecast?month=2024-08'));

    vi.unstubAllGlobals();
    mockApi({ 'GET /imports': () => json(200, []), 'GET /budgets': () => json(200, [B_TOTAL]) });
    renderPage(<BudgetsPage />);
    expect(await screen.findByText(/No billing data yet/)).toBeInTheDocument();
    expect(await screen.findByText('No data')).toHaveClass('status-no_data');
  });
});
