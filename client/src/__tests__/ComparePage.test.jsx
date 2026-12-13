import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ComparePage from '../pages/ComparePage.jsx';

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function mockApi(routes) {
  const fetch = vi.fn(async (url) => {
    const path = url.replace(/^\/api/, '').split('?')[0];
    const handler = routes[path];
    if (!handler) throw new Error(`Unexpected request ${url}`);
    return handler(url);
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const IMPORTS = [{ _id: 'a1', status: 'completed', periodEnd: '2024-09-29T00:00:00.000Z', fileName: 'focus-sample.csv' }];

// What the server returns for the synthetic fixture, August vs September 1-29 (see costs.api.test.js).
const COMPARE = {
  groupBy: 'serviceName',
  currency: 'USD',
  basePeriod: { from: '2024-08-01', to: '2024-08-31', days: 31 },
  currentPeriod: { from: '2024-09-01', to: '2024-09-29', days: 29 },
  base: { total: 6973.8, days: 31, dailyAvg: 224.96129 },
  current: { total: 7315.75, days: 29, dailyAvg: 252.267241 },
  change: { delta: 341.95, pctChange: 0.049033, dailyAvgDelta: 27.305951, dailyAvgPctChange: 0.121381 },
  drivers: [
    { key: 'Amazon S3', status: 'increased', base: 1472.5, current: 1812.5, delta: 340, pctChange: 0.230900, dailyAvg: { base: 47.5, current: 62.5, delta: 15 }, split: null },
    {
      key: 'Amazon EC2',
      status: 'increased',
      base: 3113,
      current: 3268.65,
      delta: 155.65,
      pctChange: 0.05,
      dailyAvg: { base: 100.419355, current: 112.712069, delta: 12.292714 },
      split: { unit: 'Hours', baseQuantity: 31130, currentQuantity: 31130, baseUnitPrice: 0.1, currentUnitPrice: 0.105, volume: 0, rate: 155.65 },
    },
    { key: 'Amazon RDS', status: 'decreased', base: 2325, current: 2175, delta: -150, pctChange: -0.064516, dailyAvg: { base: 75, current: 75, delta: 0 }, split: null },
    { key: 'AWS Lambda', status: 'decreased', base: 63.3, current: 59.6, delta: -3.7, pctChange: -0.058452, dailyAvg: { base: 2.041935, current: 2.055172, delta: 0.013237 }, split: null },
  ],
  otherDelta: 0,
  driverCount: 4,
};

const renderPage = () =>
  render(
    <MemoryRouter>
      <ComparePage />
    </MemoryRouter>,
  );

afterEach(() => vi.unstubAllGlobals());

describe('ComparePage', () => {
  it('compares this month so far with last month by default, counted from the latest data', async () => {
    const fetch = mockApi({ '/imports': () => json(200, IMPORTS), '/costs/compare': () => json(200, COMPARE) });
    renderPage();
    await screen.findByText('$6,973.80');

    const url = fetch.mock.calls.map(([u]) => u).find((u) => u.startsWith('/api/costs/compare'));
    expect(url).toBe(
      '/api/costs/compare?baseFrom=2024-08-01&baseTo=2024-08-31&curFrom=2024-09-01&curTo=2024-09-29&groupBy=serviceName&top=10',
    );
    const base = screen.getByRole('group', { name: 'Base period' });
    const current = screen.getByRole('group', { name: 'Current period' });
    expect(within(base).getByRole('button', { name: 'Last month' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(current).getByRole('button', { name: 'Month to date' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('explains the change in words and figures', async () => {
    mockApi({ '/imports': () => json(200, IMPORTS), '/costs/compare': () => json(200, COMPARE) });
    renderPage();
    expect(await screen.findByText(/^Cost rose by \$341\.95 \(\+4\.9%\)\./)).toHaveTextContent(
      'The biggest driver is Amazon S3 (+$340.00).',
    );
    expect(screen.getByText('+$341.95')).toBeInTheDocument();
    expect(screen.getByText('+4.9% in total, +12.1% a day')).toBeInTheDocument();
    expect(screen.getByText(/different lengths \(31 and 29 days\)/)).toBeInTheDocument();
    expect(screen.getByRole('figure', { name: 'Change by service' })).toBeInTheDocument();
  });

  it('lists the drivers with status, daily averages and the usage/price split', async () => {
    mockApi({ '/imports': () => json(200, IMPORTS), '/costs/compare': () => json(200, COMPARE) });
    renderPage();
    const table = await screen.findByRole('table', { name: 'What drove the change' });
    const cells = (name) => within(within(table).getByRole('row', { name: new RegExp(name) })).getAllByRole('cell').map((c) => c.textContent);

    expect(cells('Amazon S3')).toEqual(['Amazon S3', 'Increased', '$1,472.50', '$1,812.50', '+$340.00', '+23.1%', '$47.50 → $62.50', '—']);
    // EC2 used the same hours; the whole change is the price rise.
    expect(cells('Amazon EC2').at(-1)).toBe('Usage $0.00, price +$155.65');
    // RDS only fell because September is shorter: same $75 a day.
    expect(cells('Amazon RDS').slice(1, 7)).toEqual(['Decreased', '$2,325.00', '$2,175.00', '−$150.00', '−6.5%', '$75.00 → $75.00']);
  });

  it('shows Other when drivers were cut to the top N, and re-queries on regroup', async () => {
    const fetch = mockApi({
      '/imports': () => json(200, IMPORTS),
      '/costs/compare': () => json(200, { ...COMPARE, drivers: COMPARE.drivers.slice(0, 2), otherDelta: -153.7, driverCount: 4 }),
    });
    renderPage();
    const table = await screen.findByRole('table', { name: 'What drove the change' });
    expect(within(table).getByRole('row', { name: /Other/ })).toHaveTextContent('−$153.70');
    expect(screen.getByText('Showing the 2 biggest of 4; the rest are summed as Other.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Group by'), { target: { value: 'chargeCategory' } });
    await waitFor(() => expect(fetch.mock.calls.some(([u]) => u.includes('groupBy=chargeCategory'))).toBe(true));
  });

  it('sends a new request when a period changes', async () => {
    const fetch = mockApi({ '/imports': () => json(200, IMPORTS), '/costs/compare': () => json(200, COMPARE) });
    renderPage();
    await screen.findByText('$6,973.80');
    const current = screen.getByRole('group', { name: 'Current period' });
    fireEvent.click(within(current).getByRole('button', { name: 'Last 7 days' }));
    await waitFor(() =>
      expect(fetch.mock.calls.some(([u]) => u.includes('curFrom=2024-09-23&curTo=2024-09-29') && u.includes('baseFrom=2024-08-01'))).toBe(true),
    );
  });

  it('points to Import when there is no data', async () => {
    mockApi({ '/imports': () => json(200, []) });
    renderPage();
    expect(await screen.findByRole('link', { name: 'Import a FOCUS CSV' })).toHaveAttribute('href', '/import');
  });
});
