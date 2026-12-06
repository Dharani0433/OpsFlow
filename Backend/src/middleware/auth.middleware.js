import crypto from 'crypto';
import { env } from '../config/env.js';
import {
  getAuthenticatedSession as defaultGetAuthenticatedSession,
  AuthError,
  AUTH_ERROR_CODES,
  SESSION_DURATION_MS,
} from '../services/auth.service.js';

export const SESSION_COOKIE_NAME = 'opsflow_sid';
export const CSRF_COOKIE_NAME = 'opsflow_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';

const DANGEROUS_COOKIE_NAMES = new Set(['__proto__', 'constructor', 'prototype']);
const CSRF_HEX_REGEX = /^[a-f0-9]{64}$/;
const SAFE_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Parses an HTTP Cookie header into a null-prototype map safely without prototype pollution
 * or throwing on malformed percent-encoded sequences.
 *
 * @param {string | undefined} cookieHeader
 * @returns {Record<string, string>}
 */
export function parseCookies(cookieHeader) {
  const result = Object.create(null);
  if (typeof cookieHeader !== 'string' || cookieHeader.trim().length === 0) {
    return result;
  }

  const seen = new Set();
  const duplicateNames = new Set();
  const pairs = cookieHeader.split(';');

  for (const rawPair of pairs) {
    const eqIndex = rawPair.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }

    const name = rawPair.slice(0, eqIndex).trim();
    if (!name || DANGEROUS_COOKIE_NAMES.has(name) || /[\r\n\0]/.test(name)) {
      continue;
    }

    if (seen.has(name)) {
      duplicateNames.add(name);
      delete result[name];
      continue;
    }
    seen.add(name);

    let rawValue = rawPair.slice(eqIndex + 1).trim();
    if (/[\r\n\0]/.test(rawValue)) {
      continue;
    }

    if (rawValue.length >= 2 && rawValue.startsWith('"') && rawValue.endsWith('"')) {
      rawValue = rawValue.slice(1, -1);
    }

    try {
      result[name] = decodeURIComponent(rawValue);
    } catch (_err) {
      result[name] = rawValue;
    }
  }

  for (const dup of duplicateNames) {
    delete result[dup];
  }

  return result;
}

/**
 * Returns hardened Express cookie options for the opaque HttpOnly session identifier.
 *
 * @param {{ expiresAt: Date, rememberMe?: boolean, isProduction?: boolean }} params
 */
export function getSessionCookieOptions({
  expiresAt,
  rememberMe = false,
  isProduction = env.NODE_ENV === 'production',
}) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: Boolean(isProduction),
    maxAge: rememberMe ? SESSION_DURATION_MS.rememberMe : SESSION_DURATION_MS.standard,
    expires: expiresAt,
  };
}

/**
 * Returns Express cookie options for the double-submit CSRF token cookie.
 * Readable by the first-party SPA (`httpOnly: false`) and echoed in `X-CSRF-Token`.
 *
 * @param {{ expiresAt: Date, rememberMe?: boolean, isProduction?: boolean }} params
 */
export function getCsrfCookieOptions({
  expiresAt,
  rememberMe = false,
  isProduction = env.NODE_ENV === 'production',
}) {
  return {
    httpOnly: false,
    sameSite: 'lax',
    path: '/',
    secure: Boolean(isProduction),
    maxAge: rememberMe ? SESSION_DURATION_MS.rememberMe : SESSION_DURATION_MS.standard,
    expires: expiresAt,
  };
}

/**
 * Returns matching cookie clearing options so `res.clearCookie` reliably clears auth cookies.
 *
 * @param {{ httpOnly: boolean, isProduction?: boolean }} params
 */
export function getClearCookieOptions({
  httpOnly,
  isProduction = env.NODE_ENV === 'production',
}) {
  return {
    httpOnly: Boolean(httpOnly),
    sameSite: 'lax',
    path: '/',
    secure: Boolean(isProduction),
  };
}

function constantTimeHexEquals(a, b) {
  if (
    typeof a !== 'string' ||
    typeof b !== 'string' ||
    !CSRF_HEX_REGEX.test(a) ||
    !CSRF_HEX_REGEX.test(b)
  ) {
    return false;
  }

  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Factory creating reusable session authentication middleware.
 * Validates the `opsflow_sid` HttpOnly cookie against PostgreSQL session state and
 * attaches sanitized `req.auth = { user, session }` context for downstream handlers.
 *
 * @param {Object} [dependencies]
 */
export function createAuthenticateSessionMiddleware(dependencies = {}) {
  const getAuthenticatedSessionFn =
    dependencies.getAuthenticatedSessionFn || defaultGetAuthenticatedSession;

  return async function authenticateSession(req, _res, next) {
    try {
      const cookies = parseCookies(req?.headers?.cookie);
      const rawSessionToken = cookies[SESSION_COOKIE_NAME];

      if (typeof rawSessionToken !== 'string' || rawSessionToken.length === 0) {
        return next(
          new AuthError(AUTH_ERROR_CODES.UNAUTHENTICATED, 'Authentication required.', 401)
        );
      }

      const authContext = await getAuthenticatedSessionFn(rawSessionToken);
      req.auth = authContext;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export const authenticateSession = createAuthenticateSessionMiddleware();

function getTrustedOriginString(configuredFrontendUrl) {
  try {
    return new URL(configuredFrontendUrl).origin;
  } catch (_err) {
    return configuredFrontendUrl;
  }
}

function validateTrustedBrowserSource(req, trustedOrigin) {
  const originHeader = typeof req?.get === 'function' ? req.get('origin') : undefined;
  if (typeof originHeader === 'string') {
    return originHeader.trim() === trustedOrigin;
  }

  const refererHeader = typeof req?.get === 'function' ? req.get('referer') : undefined;
  if (typeof refererHeader === 'string' && refererHeader.trim().length > 0) {
    try {
      return new URL(refererHeader.trim()).origin === trustedOrigin;
    } catch (_err) {
      return false;
    }
  }

  return true;
}

/**
 * Rejects unauthorized cross-origin browser requests (`Origin` or `Referer` mismatch)
 * on state-changing authentication endpoints (including unauthenticated `POST /api/auth/login`
 * to prevent Login CSRF), while allowing non-browser CLI/server clients without Origin headers.
 */
export function createOriginProtectionMiddleware(options = {}) {
  const trustedOrigin = getTrustedOriginString(options.trustedOrigin || env.FRONTEND_URL);

  return function requireTrustedOrigin(req, _res, next) {
    const method = typeof req?.method === 'string' ? req.method.toUpperCase() : 'GET';
    if (SAFE_HTTP_METHODS.has(method)) {
      return next();
    }

    if (!validateTrustedBrowserSource(req, trustedOrigin)) {
      return next(
        new AuthError(
          AUTH_ERROR_CODES.CSRF_VALIDATION_FAILED,
          'Cross-origin request rejected.',
          403
        )
      );
    }

    return next();
  };
}

export const requireTrustedOrigin = createOriginProtectionMiddleware();

/**
 * Double-submit CSRF + trusted-Origin validation middleware for cookie-authenticated
 * state-changing endpoints (such as POST /api/auth/logout and future workspace mutations).
 */
export function createCsrfProtectionMiddleware(options = {}) {
  const trustedOrigin = getTrustedOriginString(options.trustedOrigin || env.FRONTEND_URL);

  return function requireCsrfProtection(req, _res, next) {
    const method = typeof req?.method === 'string' ? req.method.toUpperCase() : 'GET';
    if (SAFE_HTTP_METHODS.has(method)) {
      return next();
    }

    if (!validateTrustedBrowserSource(req, trustedOrigin)) {
      return next(
        new AuthError(
          AUTH_ERROR_CODES.CSRF_VALIDATION_FAILED,
          'Cross-origin request rejected by CSRF protection.',
          403
        )
      );
    }

    const cookies = parseCookies(req?.headers?.cookie);
    const cookieToken = cookies[CSRF_COOKIE_NAME];
    const headerTokenRaw = typeof req?.get === 'function' ? req.get(CSRF_HEADER_NAME) : undefined;
    const headerToken = typeof headerTokenRaw === 'string' ? headerTokenRaw.trim() : '';

    if (!constantTimeHexEquals(cookieToken, headerToken)) {
      return next(
        new AuthError(
          AUTH_ERROR_CODES.CSRF_VALIDATION_FAILED,
          'Invalid or missing CSRF token.',
          403
        )
      );
    }

    return next();
  };
}

export const requireCsrfProtection = createCsrfProtectionMiddleware();
