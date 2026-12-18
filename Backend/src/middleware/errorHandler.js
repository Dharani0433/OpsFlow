import { Prisma } from '@prisma/client';
import { env } from '../config/env.js';
import { sanitizeDatabaseErrorMessage } from '../config/database.js';
import {
  RequestValidationError,
  getPublicValidationErrorPayload,
} from './validateRequest.js';
import {
  RegistrationError,
  REGISTRATION_ERROR_CODES,
} from '../services/registration.service.js';
import {
  VerificationError,
  VERIFICATION_ERROR_CODES,
} from '../services/verification.service.js';
import { AuthError, AUTH_ERROR_CODES } from '../services/auth.service.js';
import {
  PasswordRecoveryError,
  PASSWORD_RECOVERY_ERROR_CODES,
  GENERIC_INVALID_RESET_TOKEN_MESSAGE,
} from '../services/passwordRecovery.service.js';
import { EmailDeliveryError } from '../services/email.service.js';
import { GoogleAuthError, GOOGLE_AUTH_ERROR_CODES } from '../services/googleAuth.service.js';
import { GoogleOidcError } from '../services/googleOidc.service.js';
import { BusinessError, BUSINESS_ERROR_CODES } from '../utils/businessError.js';

const ALLOWED_LOG_METHODS = new Set([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'OPTIONS',
  'HEAD',
]);

const SAFE_STATIC_BASE_URLS = new Set(['', '/api', '/api/auth']);

/**
 * Unexported WeakMap scoping body-parser error recognition strictly to errors
 * emitted by `createScopedBodyParser` wrappers configured in app.js.
 */
const trustedBodyParserErrors = new WeakMap();

/**
 * Wraps an Express body-parser middleware (`express.json`, `express.urlencoded`)
 * so only genuine errors produced inside that parser boundary are recognized
 * as body-parser errors by `errorHandler`.
 *
 * @param {import('express').RequestHandler} parserMiddleware
 * @param {'json'|'urlencoded'|string} [parserKind='json']
 * @returns {import('express').RequestHandler}
 */
export function createScopedBodyParser(parserMiddleware, parserKind = 'json') {
  if (typeof parserMiddleware !== 'function') {
    throw new TypeError('Body parser middleware must be a function');
  }

  const label = parserKind === 'urlencoded' ? 'urlencoded' : 'json';

  return function scopedBodyParserMiddleware(req, res, next) {
    try {
      return parserMiddleware(req, res, (err) => {
        if (!err) {
          return next();
        }
        if (typeof err === 'object') {
          trustedBodyParserErrors.set(err, label);
        }
        return next(err);
      });
    } catch (err) {
      if (err && typeof err === 'object') {
        trustedBodyParserErrors.set(err, label);
      }
      return next(err);
    }
  };
}

function safeGetProp(obj, prop) {
  if (!obj || typeof obj !== 'object') {
    return undefined;
  }
  try {
    return obj[prop];
  } catch (_err) {
    return undefined;
  }
}

function safeHasOwnOrProtoProp(obj, prop) {
  if (!obj || typeof obj !== 'object') {
    return false;
  }
  try {
    return prop in obj;
  } catch (_err) {
    return false;
  }
}

function safeInstanceOf(value, Ctor) {
  if (!value || (typeof value !== 'object' && typeof value !== 'function')) {
    return false;
  }
  try {
    return value instanceof Ctor;
  } catch (_err) {
    return false;
  }
}

/**
 * Builds a safe, token-free operation label for server error logs without
 * ever reading query strings, cookies, request bodies, or raw path segments.
 *
 * @param {import('express').Request | undefined} req
 * @param {string | undefined} parserKind
 * @returns {{ method: string, routeLabel: string }}
 */
function buildSafeLogContext(req, parserKind) {
  const rawMethodVal = safeGetProp(req, 'method');
  const rawMethod = typeof rawMethodVal === 'string' ? rawMethodVal.toUpperCase() : '';
  const method = ALLOWED_LOG_METHODS.has(rawMethod) ? rawMethod : 'UNKNOWN_METHOD';

  if (parserKind) {
    return {
      method,
      routeLabel: `body-parser:${parserKind}`,
    };
  }

  const routeObj = safeGetProp(req, 'route');
  const rawRoutePath = safeGetProp(routeObj, 'path');
  const routePattern =
    typeof rawRoutePath === 'string' && rawRoutePath.length > 0
      ? rawRoutePath.split('?')[0]
      : null;

  if (routePattern) {
    const rawBaseUrl = safeGetProp(req, 'baseUrl');
    const baseUrl =
      typeof rawBaseUrl === 'string' && SAFE_STATIC_BASE_URLS.has(rawBaseUrl)
        ? rawBaseUrl
        : '';
    return {
      method,
      routeLabel: `${baseUrl}${routePattern}`,
    };
  }

  return {
    method,
    routeLabel: 'unmatched-route',
  };
}

/**
 * Factory creating OpsFlow's centralized Express error-handling middleware.
 *
 * Security guarantees:
 * - Recognizes body-parser errors ONLY when emitted from `createScopedBodyParser`.
 * - Reads `RequestValidationError` responses exclusively from its immutable WeakMap snapshot.
 * - Maps `RegistrationError` strictly by allowlisted error code without forwarding arbitrary messages or statusCode.
 * - Recognizes Prisma errors ONLY via `instanceof` against installed `@prisma/client` error classes.
 * - Logs static route labels and allowlisted diagnostics (never `req.originalUrl`, query strings, bodies, headers, or stacks).
 *
 * @param {Object} [options]
 * @param {{ error: Function }} [options.logger]
 * @param {boolean} [options.logErrors]
 * @returns {import('express').ErrorRequestHandler}
 */
export function createErrorHandler(options = {}) {
  const logger = options.logger && typeof options.logger.error === 'function' ? options.logger : console;

  return function opsFlowErrorHandler(err, req, res, next) {
    if (safeGetProp(res, 'headersSent') === true) {
      return next(err);
    }

    const parserKind =
      err && typeof err === 'object' ? trustedBodyParserErrors.get(err) : undefined;

    // 1. Handle genuine errors emitted by configured body parsers ONLY
    if (parserKind) {
      const errStatus = safeGetProp(err, 'status');
      const errType = safeGetProp(err, 'type');

      if (
        safeInstanceOf(err, SyntaxError) &&
        errStatus === 400 &&
        safeHasOwnOrProtoProp(err, 'body')
      ) {
        return res.status(400).json({
          success: false,
          message: 'Malformed JSON payload in request body',
        });
      }

      if (errType === 'entity.too.large' || errStatus === 413) {
        return res.status(413).json({
          success: false,
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Request payload exceeds size limit',
        });
      }

      if (errType === 'charset.unsupported' || errType === 'encoding.unsupported' || errStatus === 415) {
        return res.status(415).json({
          success: false,
          code: 'UNSUPPORTED_MEDIA_TYPE',
          message: 'Unsupported request content encoding or charset',
        });
      }

      return res.status(400).json({
        success: false,
        code: 'BAD_REQUEST',
        message: 'Invalid request body',
      });
    }

    // 2. Handle trusted RequestValidationError via immutable controlled snapshot
    if (safeInstanceOf(err, RequestValidationError)) {
      const publicPayload = getPublicValidationErrorPayload(err);
      return res.status(400).json({
        success: false,
        code: publicPayload.code,
        message: publicPayload.message,
        errors: publicPayload.errors.map((entry) => ({
          field: entry.field,
          message: entry.message,
        })),
      });
    }

    // 3. Handle trusted RegistrationError instances via explicit allowlist mapping ONLY
    if (safeInstanceOf(err, RegistrationError)) {
      const regCode = safeGetProp(err, 'code');
      if (regCode === REGISTRATION_ERROR_CODES.VALIDATION_ERROR) {
        return res.status(400).json({
          success: false,
          code: 'VALIDATION_ERROR',
          message: 'Please check your registration details.',
        });
      }

      if (regCode === REGISTRATION_ERROR_CODES.REGISTRATION_CONFLICT) {
        return res.status(409).json({
          success: false,
          code: 'REGISTRATION_CONFLICT',
          message: 'Unable to complete registration.',
        });
      }

      if (regCode === REGISTRATION_ERROR_CODES.REGISTRATION_DISABLED) {
        return res.status(403).json({
          success: false,
          code: 'REGISTRATION_DISABLED',
          message:
            'Public organization registration is currently disabled. Please contact your administrator for an invitation.',
        });
      }

      return res.status(500).json({
        success: false,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Unable to complete registration due to an internal error.',
      });
    }

    // 3b. Handle trusted VerificationError instances via explicit allowlist mapping ONLY
    if (safeInstanceOf(err, VerificationError)) {
      const verifyCode = safeGetProp(err, 'code');
      if (verifyCode === VERIFICATION_ERROR_CODES.INVALID_OR_EXPIRED_TOKEN) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_OR_EXPIRED_TOKEN',
          message: 'Verification link is invalid or has expired.',
        });
      }

      if (verifyCode === VERIFICATION_ERROR_CODES.VALIDATION_ERROR) {
        return res.status(400).json({
          success: false,
          code: 'VALIDATION_ERROR',
          message: 'Please check your verification details.',
        });
      }

      return res.status(500).json({
        success: false,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Unable to process verification request due to an internal error.',
      });
    }

    // 3c. Handle sanitized EmailDeliveryError without leaking SMTP/provider details
    if (safeInstanceOf(err, EmailDeliveryError)) {
      return res.status(503).json({
        success: false,
        code: 'EMAIL_DELIVERY_FAILED',
        message: 'Unable to send email at this time. Please try again later.',
      });
    }

    // 3d. Handle trusted AuthError instances via explicit allowlist mapping ONLY
    if (safeInstanceOf(err, AuthError)) {
      const authCode = safeGetProp(err, 'code');
      if (authCode === AUTH_ERROR_CODES.INVALID_CREDENTIALS) {
        return res.status(401).json({
          success: false,
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid email or password.',
        });
      }

      if (authCode === AUTH_ERROR_CODES.EMAIL_NOT_VERIFIED) {
        return res.status(403).json({
          success: false,
          code: 'EMAIL_NOT_VERIFIED',
          message: 'Please verify your email address before logging in.',
        });
      }

      if (authCode === AUTH_ERROR_CODES.UNAUTHENTICATED) {
        return res.status(401).json({
          success: false,
          code: 'UNAUTHENTICATED',
          message: 'Authentication required.',
        });
      }

      if (authCode === AUTH_ERROR_CODES.CSRF_VALIDATION_FAILED) {
        return res.status(403).json({
          success: false,
          code: 'CSRF_VALIDATION_FAILED',
          message: 'Invalid or missing CSRF token.',
        });
      }

      if (authCode === AUTH_ERROR_CODES.VALIDATION_ERROR) {
        return res.status(400).json({
          success: false,
          code: 'VALIDATION_ERROR',
          message: 'Please check your login credentials.',
        });
      }

      return res.status(500).json({
        success: false,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Unable to process authentication request due to an internal error.',
      });
    }

    // 3d-bis. Handle trusted PasswordRecoveryError instances via explicit allowlist mapping ONLY
    if (safeInstanceOf(err, PasswordRecoveryError)) {
      const recoveryCode = safeGetProp(err, 'code');
      if (recoveryCode === PASSWORD_RECOVERY_ERROR_CODES.INVALID_RESET_TOKEN) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_RESET_TOKEN',
          message: GENERIC_INVALID_RESET_TOKEN_MESSAGE,
        });
      }

      if (recoveryCode === PASSWORD_RECOVERY_ERROR_CODES.VALIDATION_ERROR) {
        const rawMessage = safeGetProp(err, 'message');
        return res.status(400).json({
          success: false,
          code: 'VALIDATION_ERROR',
          message:
            typeof rawMessage === 'string' && rawMessage.length > 0
              ? rawMessage
              : 'Please check your password reset details.',
        });
      }

      return res.status(500).json({
        success: false,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Unable to process password recovery request due to an internal error.',
      });
    }

    // 3d-ter. Handle trusted GoogleAuthError & GoogleOidcError via explicit allowlist mapping ONLY
    if (safeInstanceOf(err, GoogleAuthError)) {
      const gCode = safeGetProp(err, 'code');
      const gStatusMap = {
        [GOOGLE_AUTH_ERROR_CODES.DISABLED]: 503,
        [GOOGLE_AUTH_ERROR_CODES.UNAUTHENTICATED]: 401,
        [GOOGLE_AUTH_ERROR_CODES.REAUTH_REQUIRED]: 403,
        [GOOGLE_AUTH_ERROR_CODES.CHALLENGE_INVALID]: 400,
        [GOOGLE_AUTH_ERROR_CODES.REGISTRATION_DISABLED]: 403,
        [GOOGLE_AUTH_ERROR_CODES.EMAIL_NOT_VERIFIED]: 403,
        [GOOGLE_AUTH_ERROR_CODES.INVITE_EMAIL_MISMATCH]: 403,
        [GOOGLE_AUTH_ERROR_CODES.INVITE_INVALID]: 400,
        [GOOGLE_AUTH_ERROR_CODES.INVALID_CREDENTIALS]: 401,
        [GOOGLE_AUTH_ERROR_CODES.CONFLICT]: 409,
        [GOOGLE_AUTH_ERROR_CODES.LAST_AUTH_METHOD]: 400,
        [GOOGLE_AUTH_ERROR_CODES.FORBIDDEN]: 403,
        [GOOGLE_AUTH_ERROR_CODES.VALIDATION_ERROR]: 400,
        [GOOGLE_AUTH_ERROR_CODES.INTERNAL_SERVER_ERROR]: 500,
      };
      const status = gStatusMap[gCode] || 500;
      const safeCode = gStatusMap[gCode] ? gCode : 'INTERNAL_SERVER_ERROR';
      const rawMessage = safeGetProp(err, 'message');
      const safeMessage =
        typeof rawMessage === 'string' && rawMessage.length > 0 && status < 500
          ? rawMessage
          : status === 503
            ? 'Google Sign-In is currently unavailable.'
            : 'Unable to complete Google authentication due to an internal error.';

      return res.status(status).json({
        success: false,
        code: safeCode,
        message: safeMessage,
      });
    }

    if (safeInstanceOf(err, GoogleOidcError)) {
      const rawStatus = Number(safeGetProp(err, 'statusCode'));
      const status = rawStatus === 503 || rawStatus === 502 || rawStatus === 403 || rawStatus === 400 ? rawStatus : 401;
      const rawCode = safeGetProp(err, 'code');
      const safeCode = typeof rawCode === 'string' && rawCode.length > 0 ? rawCode : 'GOOGLE_OIDC_ERROR';
      const rawMessage = safeGetProp(err, 'message');
      const safeMessage =
        typeof rawMessage === 'string' && rawMessage.length > 0
          ? rawMessage
          : 'Google identity verification failed.';

      return res.status(status).json({
        success: false,
        code: safeCode,
        message: safeMessage,
      });
    }

    // 3e. Handle trusted BusinessError instances via explicit allowlist mapping ONLY
    if (safeInstanceOf(err, BusinessError)) {
      const bizCode = safeGetProp(err, 'code');
      const statusMap = {
        [BUSINESS_ERROR_CODES.VALIDATION_ERROR]: 400,
        [BUSINESS_ERROR_CODES.UNAUTHENTICATED]: 401,
        [BUSINESS_ERROR_CODES.FORBIDDEN]: 403,
        [BUSINESS_ERROR_CODES.SELF_APPROVAL_FORBIDDEN]: 403,
        [BUSINESS_ERROR_CODES.NOT_FOUND]: 404,
        [BUSINESS_ERROR_CODES.CONFLICT]: 409,
        [BUSINESS_ERROR_CODES.INVALID_STATE_TRANSITION]: 409,
        [BUSINESS_ERROR_CODES.WORKSPACE_AUTH_NOT_CONFIGURED]: 503,
        [BUSINESS_ERROR_CODES.INTERNAL_SERVER_ERROR]: 500,
      };
      const status = statusMap[bizCode] || 500;
      const safeCode = statusMap[bizCode] ? bizCode : 'INTERNAL_SERVER_ERROR';
      const rawMessage = safeGetProp(err, 'message');
      const safeMessage =
        typeof rawMessage === 'string' && rawMessage.length > 0 && status < 500
          ? rawMessage
          : status === 503
            ? 'Workspace authorization service is not connected.'
            : 'Unable to complete request due to an internal error.';

      return res.status(status).json({
        success: false,
        code: safeCode,
        message: safeMessage,
      });
    }

    // 4. Safe server logging without URLs, query strings, tokens, headers, bodies, or raw error text
    const shouldLog =
      typeof options.logErrors === 'boolean' ? options.logErrors : env.NODE_ENV !== 'test';

    if (shouldLog) {
      try {
        const { method, routeLabel } = buildSafeLogContext(req, parserKind);
        logger.error(`[Error] ${method} ${routeLabel}:`, sanitizeDatabaseErrorMessage(err));
      } catch (_ignoreLoggerFailure) {
        // Logging failure must never break sanitized HTTP error response delivery
      }
    }

    // 5. Recognize genuine installed Prisma 7.10.1 error classes via instanceof ONLY
    if (safeInstanceOf(err, Prisma.PrismaClientInitializationError)) {
      return res.status(503).json({
        success: false,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database service unavailable',
      });
    }

    if (
      safeInstanceOf(err, Prisma.PrismaClientKnownRequestError) &&
      safeGetProp(err, 'code') === 'P2002'
    ) {
      return res.status(409).json({
        success: false,
        code: 'CONFLICT',
        message: 'A resource with this identifier already exists',
      });
    }

    if (
      safeInstanceOf(err, Prisma.PrismaClientKnownRequestError) &&
      safeGetProp(err, 'code') === 'P2025'
    ) {
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'Requested resource not found',
      });
    }

    // 6. All unhandled Prisma errors, unknown errors, and spoofed objects ALWAYS return sanitized HTTP 500
    return res.status(500).json({
      success: false,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected internal error occurred',
    });
  };
}

export const errorHandler = createErrorHandler();