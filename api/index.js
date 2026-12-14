import app from '../Backend/src/app.js';

const FORBIDDEN_REWRITE_PARAM = '__opsflow_path';
const INVALID_URL_ERROR = Object.freeze({
  success: false,
  code: 'INVALID_REQUEST_PATH',
  message: 'Malformed or disallowed API request path.',
});

function hasUnsafePathSegments(rawPath) {
  if (typeof rawPath !== 'string' || rawPath.length === 0) {
    return true;
  }
  if (/[\x00-\x1f\x7f\\]/.test(rawPath)) {
    return true;
  }
  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(rawPath)) {
    return true;
  }
  if (/%2f|%5c|%00/i.test(rawPath)) {
    return true;
  }

  let decoded;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return true;
  }

  if (/[\x00-\x1f\x7f\\]/.test(decoded) || decoded.includes('//')) {
    return true;
  }

  const segments = decoded.split('/');
  for (const segment of segments) {
    if (segment === '.' || segment === '..') {
      return true;
    }
  }

  return false;
}

/**
 * Validates and preserves incoming `/api/*` request URLs routed to `/api/index.js`
 * by Vercel rewrites (`"destination": "/api/index.js"`).
 *
 * Vercel preserves the original `/api/...` pathname and legitimate query parameters
 * (such as pagination filters, tokens, or `utm_source`) in `req.url`.
 *
 * Security guarantees:
 * - Enforces raw-path validation prior to URL normalization (blocking `/../`, `%2e%2e`, `%2f`, `%5c`, `//`, control chars).
 * - Rejects protocol-relative (`//...`), cross-origin, and non-`/api` paths.
 * - Rejects any client-supplied `__opsflow_path` query parameter (single or duplicate) to prevent route override confusion.
 * - Preserves legitimate query parameters, UUID path parameters, HTTP methods, bodies, cookies, and CSRF headers.
 *
 * @param {string} rawUrl
 * @returns {{ valid: true, url: string } | { valid: false, reason: string }}
 */
export function resolveVercelApiRequestUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0) {
    return { valid: true, url: '/api' };
  }

  if (/[\x00-\x1f\x7f]/.test(rawUrl)) {
    return { valid: false, reason: 'CONTROL_CHARACTERS' };
  }

  if (!rawUrl.startsWith('/') || rawUrl.startsWith('//')) {
    return { valid: false, reason: 'INVALID_RELATIVE_URL' };
  }

  const sepIdx = rawUrl.search(/[?#]/);
  const rawPathname = sepIdx === -1 ? rawUrl : rawUrl.slice(0, sepIdx);
  if (hasUnsafePathSegments(rawPathname)) {
    return { valid: false, reason: 'UNSAFE_PATH' };
  }

  let parsed;
  try {
    parsed = new URL(rawUrl, 'http://localhost');
  } catch {
    return { valid: false, reason: 'MALFORMED_URL' };
  }

  if (parsed.pathname !== '/api' && !parsed.pathname.startsWith('/api/')) {
    return { valid: false, reason: 'NON_API_PATH' };
  }

  if (parsed.searchParams.has(FORBIDDEN_REWRITE_PARAM)) {
    return { valid: false, reason: 'FORBIDDEN_INTERNAL_PARAM' };
  }

  return {
    valid: true,
    url: `${parsed.pathname}${parsed.search}`,
  };
}

/**
 * Normalizes validated `/api/...` URLs or returns a sentinel invalid path.
 *
 * @param {string} rawUrl
 * @returns {string}
 */
export function normalizeVercelApiRequestUrl(rawUrl) {
  const result = resolveVercelApiRequestUrl(rawUrl);
  return result.valid ? result.url : '/api/__invalid_request_path';
}

/**
 * Creates a Vercel Node.js Serverless Function handler wrapping an Express application
 * without ever invoking `app.listen()`.
 *
 * @param {(req: any, res: any) => any} expressApp
 */
export function createVercelHandler(expressApp = app) {
  return function vercelHandler(req, res) {
    const resolution = resolveVercelApiRequestUrl(req?.url);
    if (!resolution.valid) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
      res.end(JSON.stringify(INVALID_URL_ERROR));
      return;
    }

    req.url = resolution.url;
    req.originalUrl = resolution.url;
    return expressApp(req, res);
  };
}

export default createVercelHandler(app);
