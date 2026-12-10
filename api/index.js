import app from '../Backend/src/app.js';

const REWRITTEN_ENTRY_PATH = '/api/index.js';
const REWRITE_PATH_PARAM = '__opsflow_path';
const INVALID_URL_ERROR = Object.freeze({
  success: false,
  code: 'INVALID_REQUEST_PATH',
  message: 'Malformed or disallowed API request path.',
});

function hasUnsafePathSegments(subPath) {
  if (typeof subPath !== 'string') {
    return true;
  }
  if (/[\x00-\x1f\x7f\\]/.test(subPath)) {
    return true;
  }
  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(subPath)) {
    return true;
  }
  if (/%2f|%5c|%00/i.test(subPath)) {
    return true;
  }

  let decoded;
  try {
    decoded = decodeURIComponent(subPath);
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
 * Reconstructs and strictly validates `/api/...` URLs when Vercel's catch-all rewrite
 * routes `/api/:path*` to `/api/index.js?__opsflow_path=:path*`.
 *
 * Security guarantees:
 * - Rejects duplicate `__opsflow_path` parameters (prevents client query override).
 * - Rejects client-supplied `__opsflow_path` on non-rewritten `/api/*` paths.
 * - Rejects malformed percent-encoding, backslashes, control chars, schemes, and `.`/`..` segments.
 * - Preserves all legitimate API query parameters intact.
 * - Guarantees rewritten paths remain strictly scoped under `/api`.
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

  let parsed;
  try {
    parsed = new URL(rawUrl, 'http://localhost');
  } catch {
    return { valid: false, reason: 'MALFORMED_URL' };
  }

  const rewriteParams = parsed.searchParams.getAll(REWRITE_PATH_PARAM);

  if (parsed.pathname !== REWRITTEN_ENTRY_PATH) {
    if (rewriteParams.length > 0) {
      return { valid: false, reason: 'UNEXPECTED_REWRITE_PARAM' };
    }
    if (hasUnsafePathSegments(parsed.pathname)) {
      return { valid: false, reason: 'UNSAFE_PATH' };
    }
    return { valid: true, url: `${parsed.pathname}${parsed.search}` };
  }

  if (rewriteParams.length === 0) {
    return { valid: true, url: REWRITTEN_ENTRY_PATH };
  }

  // Duplicate `__opsflow_path` means a client supplied a conflicting routing parameter alongside Vercel's rewrite.
  if (rewriteParams.length > 1) {
    return { valid: false, reason: 'DUPLICATE_REWRITE_PARAM' };
  }

  const rawSubPath = rewriteParams[0];
  if (hasUnsafePathSegments(rawSubPath)) {
    return { valid: false, reason: 'UNSAFE_SUBPATH' };
  }

  parsed.searchParams.delete(REWRITE_PATH_PARAM);

  const normalizedSubPath = rawSubPath.replace(/^\/+/, '');
  const reconstructedPath = normalizedSubPath ? `/api/${normalizedSubPath}` : '/api';
  const remainingQuery = parsed.searchParams.toString();

  return {
    valid: true,
    url: remainingQuery ? `${reconstructedPath}?${remainingQuery}` : reconstructedPath,
  };
}

/**
 * Backward-compatible string helper returning reconstructed path or `/api/__invalid_request_path`.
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
