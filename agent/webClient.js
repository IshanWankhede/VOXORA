'use strict';

const DEFAULT_TIMEOUT_MS = 5000;

/**
 * HTTP client used by the LiveKit agent worker to call the Express internal API.
 * Always sends Authorization: Bearer <INTERNAL_API_TOKEN> with a 5 s timeout.
 */
function createWebClient(options = {}) {
  const baseUrl = String(options.baseUrl || '').replace(/\/+$/, '');
  const token = options.token || '';
  const timeoutMs = typeof options.timeoutMs === 'number' ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
  const fetchFn = options.fetchFn || globalThis.fetch;

  if (!baseUrl) {
    throw new Error('WEB_INTERNAL_URL is required for webClient');
  }
  if (!token) {
    throw new Error('INTERNAL_API_TOKEN is required for webClient');
  }

  async function request(method, pathname, body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    timer.unref?.();

    try {
      const headers = {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      };
      const init = {
        method,
        headers,
        signal: controller.signal,
      };
      if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
      }

      const res = await fetchFn(`${baseUrl}${pathname}`, init);
      if (res.status === 204) {
        return { ok: true, status: 204, data: null };
      }

      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        const err = new Error(
          (payload && payload.error && payload.error.message) || `Internal API error (${res.status})`
        );
        err.status = res.status;
        err.code = (payload && payload.error && payload.error.code) || 'INTERNAL_API_ERROR';
        throw err;
      }

      return { ok: true, status: res.status, data: payload ? payload.data : null };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    baseUrl,
    timeoutMs,
    request,
    ping: () => request('GET', '/internal/v1/ping'),
  };
}

module.exports = {
  createWebClient,
  DEFAULT_TIMEOUT_MS,
};
