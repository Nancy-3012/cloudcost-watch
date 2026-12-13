import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from '../App.jsx';
import { api, ApiError, useApi, withQuery } from '../api.js';
import { formatChange, formatDate, formatMoney, formatPct, plural } from '../format.js';

function jsonResponse(status, body) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('App shell', () => {
  it('shows the five pages in the navigation and marks the current one', async () => {
    // The Compare page loads the import list first; with no imports it shows its heading and a link to Import.
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, [])));
    render(
      <MemoryRouter initialEntries={['/compare']}>
        <App />
      </MemoryRouter>,
    );
    const nav = screen.getByRole('navigation', { name: 'Main' });
    const links = within(nav).getAllByRole('link').map((a) => a.textContent);
    expect(links).toEqual(['Overview', 'Compare', 'Anomalies', 'Budgets', 'Import']);
    expect(within(nav).getByRole('link', { name: 'Compare' })).toHaveClass('active');
    expect(within(nav).getByRole('link', { name: 'Overview' })).not.toHaveClass('active');
    expect(await screen.findByRole('heading', { name: 'Compare' })).toBeInTheDocument();
  });

  it('shows a not-found page for unknown paths', () => {
    render(
      <MemoryRouter initialEntries={['/nope']}>
        <App />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });
});

describe('api', () => {
  it('builds query strings, skipping empty values', () => {
    expect(withQuery('/costs/summary', { from: '2024-09-01', to: '', top: 5, currency: undefined })).toBe(
      '/costs/summary?from=2024-09-01&top=5',
    );
    expect(withQuery('/budgets')).toBe('/budgets');
  });

  it('sends JSON and returns the parsed body', async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse(201, { _id: '1' }));
    vi.stubGlobal('fetch', fetch);
    await expect(api.post('/budgets', { name: 'B', amount: 1 })).resolves.toEqual({ _id: '1' });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('/api/budgets');
    expect(init).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"name":"B","amount":1}' });
  });

  it('turns an error response into an ApiError with the server message and details', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(400, { error: 'Missing required FOCUS columns: ServiceName', details: { missing: ['ServiceName'] } })));
    const error = await api.get('/imports').catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 400, message: 'Missing required FOCUS columns: ServiceName', details: { missing: ['ServiceName'] } });
  });

  it('uploads a file as multipart form data and handles 204', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(jsonResponse(201, { rowCount: 3 })).mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);
    const file = new File(['a,b\n'], 'bill.csv', { type: 'text/csv' });
    await expect(api.upload('/imports', file)).resolves.toEqual({ rowCount: 3 });
    const body = fetch.mock.calls[0][1].body;
    expect(body).toBeInstanceOf(FormData);
    expect(body.get('file').name).toBe('bill.csv');
    await expect(api.del('/imports/1')).resolves.toBeNull();
  });
});

describe('useApi', () => {
  function Probe({ path, params }) {
    const { data, error, loading } = useApi(path, params);
    if (loading) return <p>loading</p>;
    if (error) return <p>error: {error.message}</p>;
    return <p>data: {JSON.stringify(data)}</p>;
  }

  it('loads data, then shows it', async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse(200, { total: 5 }));
    vi.stubGlobal('fetch', fetch);
    render(<Probe path="/costs/summary" params={{ from: '2024-09-01' }} />);
    expect(screen.getByText('loading')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('data: {"total":5}')).toBeInTheDocument());
    expect(fetch.mock.calls[0][0]).toBe('/api/costs/summary?from=2024-09-01');
  });

  it('shows the server error message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(400, { error: 'from must not be after to' })));
    render(<Probe path="/costs/summary" />);
    await waitFor(() => expect(screen.getByText('error: from must not be after to')).toBeInTheDocument());
  });

  it('does nothing for a null path', () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    render(<Probe path={null} />);
    expect(screen.getByText('data: null')).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('plural', () => {
  it('uses the singular only for exactly one', () => {
    expect(plural(1, 'day')).toBe('1 day');
    expect(plural(0, 'day')).toBe('0 days');
    expect(plural(30, 'day')).toBe('30 days');
    expect(plural(1, 'anomaly', 'anomalies')).toBe('1 anomaly');
    expect(plural(2, 'anomaly', 'anomalies')).toBe('2 anomalies');
  });
});

describe('format', () => {
  it('formats money, percentages, changes and dates', () => {
    expect(formatMoney(7315.75)).toBe('$7,315.75');
    expect(formatMoney(-1, 'EUR')).toBe('-€1.00');
    expect(formatMoney(0.0000008)).toBe('$0.00');
    expect(formatMoney(null)).toBe('—');
    expect(formatPct(0.446796)).toBe('44.7%');
    expect(formatChange(0.6)).toBe('+60.0%');
    expect(formatChange(-0.032)).toBe('−3.2%');
    expect(formatChange(null)).toBe('—');
    expect(formatDate('2024-09-20')).toBe('20 Sep 2024');
    expect(formatDate('2024-09-20T00:00:00.000Z')).toBe('20 Sep 2024');
  });
});
