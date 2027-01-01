(function initVoxoraAuthClient() {
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }

  const nativeFetch = window.fetch.bind(window);
  let inFlightRefresh = null;

  function getCsrfToken() {
    const meta = document.querySelector('meta[name="csrf-token"]');
    return meta ? String(meta.getAttribute('content') || '') : '';
  }

  function setCsrfToken(token) {
    if (!token) {
      return;
    }
    const meta = document.querySelector('meta[name="csrf-token"]');
    if (meta) {
      meta.setAttribute('content', token);
    }
    document.querySelectorAll('input[name="_csrf"]').forEach((input) => {
      input.value = token;
    });
  }

  function isProtectedApiUrl(input) {
    const url = typeof input === 'string' ? input : input && input.url ? input.url : '';
    if (!url.startsWith('/api/v1/')) {
      return false;
    }
    if (
      url.startsWith('/api/v1/auth/login') ||
      url.startsWith('/api/v1/auth/register') ||
      url.startsWith('/api/v1/auth/refresh') ||
      url.startsWith('/api/v1/auth/csrf') ||
      url.startsWith('/api/v1/auth/otp/') ||
      url.startsWith('/api/v1/auth/password-reset/') ||
      url.startsWith('/api/v1/auth/forgot-password') ||
      url.startsWith('/api/v1/auth/reset-password')
    ) {
      return false;
    }
    return true;
  }

  async function refreshSession() {
    if (inFlightRefresh) {
      return inFlightRefresh;
    }

    inFlightRefresh = (async () => {
      const response = await nativeFetch('/api/v1/auth/refresh', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'X-CSRF-Token': getCsrfToken(),
        },
      });

      if (!response.ok) {
        if (response.status === 409) {
          return true;
        }
        return false;
      }

      const payload = await response.json().catch(() => null);
      const nextCsrf = payload && payload.data && payload.data.csrfToken;
      if (nextCsrf) {
        setCsrfToken(nextCsrf);
      }
      return true;
    })().finally(() => {
      inFlightRefresh = null;
    });

    return inFlightRefresh;
  }

  window.fetch = async function wrappedFetch(input, init) {
    const response = await nativeFetch(input, init);
    if (response.status !== 401 || !isProtectedApiUrl(input)) {
      return response;
    }

    const refreshed = await refreshSession();
    if (!refreshed) {
      const nextUrl = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.assign(`/login?next=${nextUrl}`);
      return response;
    }

    const retryInit = init ? { ...init } : {};
    if (retryInit.headers) {
      const headers = new Headers(retryInit.headers);
      if (headers.has('X-CSRF-Token') || headers.has('x-csrf-token')) {
        headers.set('X-CSRF-Token', getCsrfToken());
      }
      retryInit.headers = headers;
    }

    return nativeFetch(input, retryInit);
  };
})();
