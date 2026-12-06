export const SESSION_CSRF_COOKIE_NAME = 'opsflow_csrf';
const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Safely reads a named cookie from a document.cookie string without throwing on malformed encoding.
 *
 * @param {string} name
 * @param {string} [cookieSource]
 * @returns {string | null}
 */
export function readCookie(name, cookieSource = typeof document !== 'undefined' ? document.cookie : '') {
  if (typeof name !== 'string' || !name || typeof cookieSource !== 'string' || !cookieSource) {
    return null;
  }

  const pairs = cookieSource.split(';');
  for (const rawPair of pairs) {
    const eqIndex = rawPair.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }

    const cookieName = rawPair.slice(0, eqIndex).trim();
    if (cookieName !== name) {
      continue;
    }

    const rawValue = rawPair.slice(eqIndex + 1).trim();
    try {
      return decodeURIComponent(rawValue);
    } catch (_err) {
      return rawValue;
    }
  }

  return null;
}

/**
 * Resolves configured API base URL (supports Vite VITE_API_BASE_URL or same-origin/Vite proxy '').
 */
export function getApiBaseUrl() {
  const configured =
    typeof import.meta !== 'undefined' && import.meta?.env?.VITE_API_BASE_URL
      ? String(import.meta.env.VITE_API_BASE_URL).trim()
      : '';
  return configured.replace(/\/+$/, '');
}

/**
 * Normalized API error raised for HTTP non-2xx responses and transport failures.
 */
export class ApiError extends Error {
  /**
   * @param {{ status: number, code: string, message: string, errors?: Array<{field: string, message: string}>, isNetworkError?: boolean }} details
   */
  constructor({ status = 0, code = 'API_ERROR', message = 'Request failed.', errors = [], isNetworkError = false }) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.errors = Array.isArray(errors) ? errors : [];
    this.isNetworkError = Boolean(isNetworkError);
  }
}

/**
 * Factory creating a cookie-session + CSRF-aware JSON API client.
 * Never persists session tokens or credentials in browser storage.
 *
 * @param {Object} [options]
 */
function buildQueryString(params = {}) {
  const qs = new URLSearchParams();
  for (const [key, val] of Object.entries(params || {})) {
    if (val !== undefined && val !== null && val !== '') {
      qs.set(key, String(val));
    }
  }
  const encoded = qs.toString();
  return encoded ? `?${encoded}` : '';
}

export function createApiClient(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const getCookieSource =
    options.getCookieSource ||
    (() => (typeof document !== 'undefined' ? document.cookie : ''));
  const baseUrl =
    typeof options.baseUrl === 'string'
      ? options.baseUrl.replace(/\/+$/, '')
      : getApiBaseUrl();

  async function request(
    path,
    { method = 'GET', body, headers = {}, organizationId, signal } = {}
  ) {
    if (typeof fetchImpl !== 'function') {
      throw new ApiError({
        status: 0,
        code: 'TRANSPORT_UNAVAILABLE',
        message: 'Network client is unavailable.',
        isNetworkError: true,
      });
    }

    const normalizedMethod = String(method).toUpperCase();
    const requestHeaders = {
      Accept: 'application/json',
      ...headers,
    };

    if (typeof organizationId === 'string' && organizationId.trim().length > 0) {
      requestHeaders['X-Organization-Id'] = organizationId.trim();
    }

    if (body !== undefined) {
      requestHeaders['Content-Type'] = 'application/json';
    }

    if (STATE_CHANGING_METHODS.has(normalizedMethod)) {
      const csrfToken = readCookie(SESSION_CSRF_COOKIE_NAME, getCookieSource());
      if (csrfToken) {
        requestHeaders['X-CSRF-Token'] = csrfToken;
      }
    }

    let response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method: normalizedMethod,
        credentials: 'include',
        headers: requestHeaders,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        ...(signal ? { signal } : {}),
      });
    } catch (_networkErr) {
      throw new ApiError({
        status: 0,
        code: 'NETWORK_ERROR',
        message: 'Unable to reach OpsFlow services. Please check your connection and try again.',
        isNetworkError: true,
      });
    }

    let payload = null;
    try {
      const contentType = response.headers?.get?.('content-type') || '';
      if (contentType.includes('application/json')) {
        payload = await response.json();
      }
    } catch (_parseErr) {
      payload = null;
    }

    if (!response.ok) {
      throw new ApiError({
        status: response.status,
        code: payload?.code || (response.status === 429 ? 'RATE_LIMIT_EXCEEDED' : 'REQUEST_FAILED'),
        message:
          payload?.message ||
          (response.status >= 500
            ? 'An unexpected server error occurred. Please try again.'
            : 'Unable to complete your request.'),
        errors: Array.isArray(payload?.errors) ? payload.errors : [],
      });
    }

    return payload;
  }

  return {
    request,
    register(payload) {
      return request('/api/auth/register', { method: 'POST', body: payload });
    },
    verifyEmail(token) {
      return request('/api/auth/verify-email', { method: 'POST', body: { token } });
    },
    resendVerification(email) {
      return request('/api/auth/resend-verification', { method: 'POST', body: { email } });
    },
    login(payload) {
      return request('/api/auth/login', { method: 'POST', body: payload });
    },
    getMe(optionsArg = {}) {
      return request('/api/auth/me', { method: 'GET', ...optionsArg });
    },
    logout() {
      return request('/api/auth/logout', { method: 'POST', body: {} });
    },
    projects: {
      list(organizationId, params = {}) {
        return request(`/api/projects${buildQueryString(params)}`, { method: 'GET', organizationId });
      },
      eligibleMembers(organizationId) {
        return request('/api/projects/eligible-members', { method: 'GET', organizationId });
      },
      create(organizationId, payload) {
        return request('/api/projects', { method: 'POST', body: payload, organizationId });
      },
      get(organizationId, projectId) {
        return request(`/api/projects/${encodeURIComponent(projectId)}`, {
          method: 'GET',
          organizationId,
        });
      },
      update(organizationId, projectId, payload) {
        return request(`/api/projects/${encodeURIComponent(projectId)}`, {
          method: 'PATCH',
          body: payload,
          organizationId,
        });
      },
      archive(organizationId, projectId) {
        return request(`/api/projects/${encodeURIComponent(projectId)}/archive`, {
          method: 'POST',
          body: {},
          organizationId,
        });
      },
      assignMember(organizationId, projectId, payload) {
        return request(`/api/projects/${encodeURIComponent(projectId)}/members`, {
          method: 'POST',
          body: payload,
          organizationId,
        });
      },
      removeMember(organizationId, projectId, membershipId) {
        return request(
          `/api/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(membershipId)}`,
          { method: 'DELETE', body: {}, organizationId }
        );
      },
    },
    tasks: {
      listWorkspace(organizationId, params = {}) {
        return request(`/api/tasks${buildQueryString(params)}`, { method: 'GET', organizationId });
      },
      listByProject(organizationId, projectId, params = {}) {
        return request(
          `/api/projects/${encodeURIComponent(projectId)}/tasks${buildQueryString(params)}`,
          { method: 'GET', organizationId }
        );
      },
      create(organizationId, projectId, payload) {
        return request(`/api/projects/${encodeURIComponent(projectId)}/tasks`, {
          method: 'POST',
          body: payload,
          organizationId,
        });
      },
      get(organizationId, taskId) {
        return request(`/api/tasks/${encodeURIComponent(taskId)}`, {
          method: 'GET',
          organizationId,
        });
      },
      update(organizationId, taskId, payload) {
        return request(`/api/tasks/${encodeURIComponent(taskId)}`, {
          method: 'PATCH',
          body: payload,
          organizationId,
        });
      },
      transition(organizationId, taskId, payload) {
        return request(`/api/tasks/${encodeURIComponent(taskId)}/transition`, {
          method: 'POST',
          body: payload,
          organizationId,
        });
      },
      addComment(organizationId, taskId, body) {
        return request(`/api/tasks/${encodeURIComponent(taskId)}/comments`, {
          method: 'POST',
          body: { body },
          organizationId,
        });
      },
    },
    dashboard: {
      getOverview(organizationId) {
        return request('/api/dashboards/overview', { method: 'GET', organizationId });
      },
    },
    analytics: {
      get(organizationId, params = {}) {
        return request(`/api/analytics${buildQueryString(params)}`, { method: 'GET', organizationId });
      },
    },
  };
}

export const authApi = createApiClient();
