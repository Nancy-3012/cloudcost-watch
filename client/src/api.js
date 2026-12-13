// Talks to the Express API under /api (proxied by Vite in development).
import { useCallback, useEffect, useState } from 'react';

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

// Adds ?a=1&b=2, skipping empty values.
export function withQuery(path, params = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
  }
  const qs = query.toString();
  return qs ? `${path}?${qs}` : path;
}

async function request(path, { method = 'GET', body, formData, signal } = {}) {
  const init = { method, signal, headers: {} };
  if (formData) {
    init.body = formData; // the browser sets the multipart boundary itself
  } else if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  const res = await fetch(`/api${path}`, init);
  if (res.status === 204) return null;
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`, data?.details);
  return data;
}

export const api = {
  get: (path, params, options) => request(withQuery(path, params), options),
  post: (path, body) => request(path, { method: 'POST', body }),
  put: (path, body) => request(path, { method: 'PUT', body }),
  del: (path) => request(path, { method: 'DELETE' }),
  upload: (path, file, field = 'file') => {
    const formData = new FormData();
    formData.append(field, file);
    return request(path, { method: 'POST', formData });
  },
};

/**
 * The last day with imported data, as "YYYY-MM-DD", from GET /imports.
 * Bills are historical, so pages count their default periods back from this day, not today.
 */
export function latestDataDay(imports) {
  const ends = (imports ?? [])
    .filter((i) => i.status === 'completed' && i.periodEnd)
    .map((i) => i.periodEnd.slice(0, 10))
    .sort();
  return ends.at(-1) ?? null;
}

/**
 * Loads GET `path` with `params` and returns { data, error, loading, reload }.
 * Refetches when the path or params change; pass a null path to skip loading.
 */
export function useApi(path, params) {
  const key = path === null ? null : withQuery(path, params);
  // `key` records which request the state belongs to.
  const [state, setState] = useState({ data: null, error: null, loading: key !== null, key });
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    if (key === null) {
      setState({ data: null, error: null, loading: false, key });
      return undefined;
    }
    const controller = new AbortController();
    setState((s) => ({ ...s, error: null, loading: true }));
    request(key, { signal: controller.signal })
      .then((data) => setState({ data, error: null, loading: false, key }))
      .catch((error) => {
        if (error.name !== 'AbortError') setState({ data: null, error, loading: false, key });
      });
    return () => controller.abort();
  }, [key, version]);

  // In the render where the path first changes the effect hasn't run yet; report loading
  // then, so callers never mistake "not fetched yet" for "fetched and empty".
  const loading = key !== null && (state.loading || state.key !== key);
  return { data: state.data, error: state.error, loading, reload };
}
