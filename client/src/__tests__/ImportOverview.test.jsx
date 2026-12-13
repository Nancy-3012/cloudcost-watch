import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ImportPage from '../pages/ImportPage.jsx';
import OverviewPage from '../pages/OverviewPage.jsx';
import { latestDataDay } from '../api.js';

const json = (status, body) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// A fake API: `routes` maps "METHOD /path" (without query) to a handler(url, init) returning a Response.
function mockApi(routes) {
  const fetch = vi.fn(async (url, init = {}) => {
    const path = url.replace(/^\/api/, '').split('?')[0];
    const handler = routes[`${init.method ?? 'GET'} ${path}`];
    if (!handler) throw new Error(`Unexpected request ${init.method ?? 'GET'} ${url}`);
    return handler(url, init);
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const IMPORT = {
  _id: 'a1',
  fileName: 'focus-sample.csv',
  status: 'completed',
  rowCount: 240,
  rejectedCount: 0,
  currency: 'USD',
  provider: 'AWS',
  periodStart: '2024-08-01T00:00:00.000Z',
  periodEnd: '2024-09-29T00:00:00.000Z',
  totalEffectiveCost: 14289.55,
  createdAt: '2026-12-12T10:00:00.000Z',
};

const renderPage = (page) => render(<MemoryRouter>{page}</MemoryRouter>);

// Block body on purpose: a function returned from beforeEach is run as cleanup.
beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('latestDataDay', () => {
  it('is the latest period end of completed imports', () => {
    expect(
      latestDataDay([
        IMPORT,
        { ...IMPORT, periodEnd: '2024-10-05T00:00:00.000Z', status: 'failed' },
        { ...IMPORT, periodEnd: '2024-06-03T00:00:00.000Z' },
      ]),
    ).toBe('2024-09-29');
    expect(latestDataDay([])).toBeNull();
  });
});

describe('ImportPage', () => {
  it('uploads a file, shows what was imported, and refreshes the list', async () => {
    let imports = [];
    const fetch = mockApi({
      'GET /imports': () => json(200, imports),
      'POST /imports': () => {
        imports = [IMPORT];
        return json(201, { ...IMPORT, rejectedCount: 2, rowErrors: [{ line: 3, message: 'ServiceName is empty' }], anomalies: { detected: 1 } });
      },
    });
    renderPage(<ImportPage />);
    expect(await screen.findByText('No imports yet.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import' })).toBeDisabled();

    const file = new File(['csv'], 'focus-sample.csv', { type: 'text/csv' });
    fireEvent.change(screen.getByLabelText('FOCUS billing CSV'), { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('Imported 240 rows from focus-sample.csv (AWS, USD, 1 Aug 2024 – 29 Sep 2024).');
    expect(status).toHaveTextContent('2 rows were skipped. 1 anomaly found.');
    expect(status).toHaveTextContent('Line 3: ServiceName is empty');
    expect(fetch.mock.calls.find(([, init]) => init?.method === 'POST')[1].body.get('file').name).toBe('focus-sample.csv');

    const row = await screen.findByRole('row', { name: /focus-sample\.csv/ });
    expect(within(row).getByText('$14,289.55')).toBeInTheDocument();
  });

  it.each([
    [0, '0 anomalies found.'],
    [1, '1 anomaly found.'],
    [2, '2 anomalies found.'],
  ])('says "%s" anomalies in the right form', async (detected, text) => {
    mockApi({
      'GET /imports': () => json(200, []),
      'POST /imports': () => json(201, { ...IMPORT, rowErrors: [], anomalies: { detected } }),
    });
    renderPage(<ImportPage />);
    fireEvent.change(screen.getByLabelText('FOCUS billing CSV'), { target: { files: [new File(['x'], 'bill.csv')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(await screen.findByRole('status')).toHaveTextContent(`No rows were skipped. ${text}`);
  });

  it('lists the missing columns when the header is wrong', async () => {
    mockApi({
      'GET /imports': () => json(200, []),
      'POST /imports': () =>
        json(400, {
          error: 'Missing required FOCUS columns: ServiceName, EffectiveCost',
          details: { missing: ['ServiceName', 'EffectiveCost'], found: ['BilledCost'] },
        }),
    });
    renderPage(<ImportPage />);
    fireEvent.change(screen.getByLabelText('FOCUS billing CSV'), { target: { files: [new File(['x'], 'bad.csv')] } });
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Import failed: Missing required FOCUS columns: ServiceName, EffectiveCost');
    expect(within(alert).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['ServiceName', 'EffectiveCost']);
  });

  it('deletes an import after confirming', async () => {
    let imports = [IMPORT];
    const fetch = mockApi({
      'GET /imports': () => json(200, imports),
      'DELETE /imports/a1': () => {
        imports = [];
        return new Response(null, { status: 204 });
      },
    });
    renderPage(<ImportPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete focus-sample.csv' }));
    expect(window.confirm).toHaveBeenCalled();
    expect(await screen.findByText('No imports yet.')).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith('/api/imports/a1', expect.objectContaining({ method: 'DELETE' }));
  });
});

describe('OverviewPage', () => {
  const SUMMARY = {
    from: '2024-08-31',
    to: '2024-09-29',
    days: 30,
    currency: 'USD',
    groupBy: 'serviceName',
    total: 7556.25,
    rows: 120,
    daily: [
      { date: '2024-09-28', cost: 248.7 },
      { date: '2024-09-29', cost: 256.1 },
    ],
    top: [
      { key: 'Amazon EC2', cost: 3366.65, share: 0.4455 },
      { key: 'Amazon RDS', cost: 2250, share: 0.2978 },
    ],
    otherCost: 1939.6,
    groupCount: 4,
  };

  it('asks for data when nothing is imported', async () => {
    mockApi({ 'GET /imports': () => json(200, []) });
    renderPage(<OverviewPage />);
    expect(await screen.findByRole('link', { name: 'Import a FOCUS CSV' })).toHaveAttribute('href', '/import');
  });

  it('shows the last 30 days up to the latest data, with the top services and Other', async () => {
    const fetch = mockApi({ 'GET /imports': () => json(200, [IMPORT]), 'GET /costs/summary': () => json(200, SUMMARY) });
    renderPage(<OverviewPage />);

    expect(await screen.findByText('$7,556.25')).toBeInTheDocument();
    const summaryUrl = fetch.mock.calls.map(([url]) => url).find((u) => u.startsWith('/api/costs/summary'));
    expect(summaryUrl).toBe('/api/costs/summary?from=2024-08-31&to=2024-09-29&groupBy=serviceName&top=10');
    expect(screen.getByRole('button', { name: 'Last 30 days' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('figure', { name: 'Daily cost' })).toBeInTheDocument();

    const table = screen.getByRole('table', { name: 'Top service by cost' });
    const names = within(table).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0].textContent);
    expect(names).toEqual(['Amazon EC2', 'Amazon RDS', 'Other']);
    expect(within(table).getByText('$1,939.60')).toBeInTheDocument();
  });

  it('writes "1 day" for a one-day period and "30 days" otherwise', async () => {
    mockApi({ 'GET /imports': () => json(200, [IMPORT]), 'GET /costs/summary': () => json(200, SUMMARY) });
    const { unmount } = renderPage(<OverviewPage />);
    expect(await screen.findByText('31 Aug 2024 – 29 Sep 2024 (30 days)')).toBeInTheDocument();
    unmount();

    vi.unstubAllGlobals();
    mockApi({
      'GET /imports': () => json(200, [IMPORT]),
      'GET /costs/summary': () => json(200, { ...SUMMARY, from: '2024-09-29', to: '2024-09-29', days: 1 }),
    });
    renderPage(<OverviewPage />);
    expect(await screen.findByText('29 Sep 2024 – 29 Sep 2024 (1 day)')).toBeInTheDocument();
  });

  it('re-queries when the grouping changes', async () => {
    const fetch = mockApi({ 'GET /imports': () => json(200, [IMPORT]), 'GET /costs/summary': () => json(200, SUMMARY) });
    renderPage(<OverviewPage />);
    await screen.findByText('$7,556.25');
    fireEvent.change(screen.getByLabelText('Group by'), { target: { value: 'regionId' } });
    await waitFor(() => expect(fetch.mock.calls.some(([url]) => url.includes('groupBy=regionId'))).toBe(true));
  });

  it('lets the user pick a currency when the period has several', async () => {
    const fetch = mockApi({
      'GET /imports': () => json(200, [IMPORT]),
      'GET /costs/summary': (url) =>
        url.includes('currency=EUR')
          ? json(200, { ...SUMMARY, currency: 'EUR', total: 14.7 })
          : json(400, { error: 'The selected dates contain more than one currency (EUR, USD); choose one with ?currency=', details: { currencies: ['EUR', 'USD'] } }),
    });
    renderPage(<OverviewPage />);
    expect(await screen.findByText(/more than one currency/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Currency'), { target: { value: 'EUR' } });
    expect(await screen.findByText('€14.70')).toBeInTheDocument();
    expect(fetch.mock.calls.at(-1)[0]).toContain('currency=EUR');
  });
});
