import { rateLimit, MemoryStore, ipKeyGenerator } from 'express-rate-limit';
import { getPool } from '../config/database.js';
import { env } from '../config/env.js';
import { PostgresRateLimitStore } from './pgRateLimitStore.js';
import {
  RATE_LIMIT_ERROR_RESPONSE,
  REGISTRATION_RATE_LIMIT,
  VERIFY_EMAIL_RATE_LIMIT,
  RESEND_VERIFICATION_RATE_LIMIT,
  LOGIN_RATE_LIMIT,
  LOGOUT_RATE_LIMIT,
  FORGOT_PASSWORD_RATE_LIMIT,
  RESET_PASSWORD_RATE_LIMIT,
  INVITATION_PREVIEW_RATE_LIMIT,
  INVITATION_ACCEPT_RATE_LIMIT,
  INVITATION_MANAGE_RATE_LIMIT,
  WORKSPACE_RATE_LIMIT,
  BUSINESS_API_RATE_LIMIT,
  SESSION_ME_RATE_LIMIT,
  GOOGLE_AUTH_RATE_LIMIT,
} from '../config/rateLimit.config.js';

const MAX_SET_INTERVAL_MS = 2 ** 31 - 1;
const SUPPORTED_STANDARD_HEADERS = new Set(['draft-6', 'draft-7', 'draft-8']);

/**
 * Security-critical options that callers MUST NOT silently override via `options`.
 */
const FORBIDDEN_OPTION_OVERRIDES = new Set([
  'windowMs',
  'limit',
  'max',
  'message',
  'statusCode',
  'legacyHeaders',
  'headers',
  'standardHeaders',
  'skipFailedRequests',
  'skipSuccessfulRequests',
  'requestWasSuccessful',
  'skip',
  'keyGenerator',
  'ipv6Subnet',
  'handler',
  'passOnStoreError',
  'validate',
  'identifier',
  'requestPropertyName',
  'retryAfter',
  'draft_polli_ratelimit_headers',
  'onLimitReached',
]);

const ALLOWED_FACTORY_OPTIONS = new Set([
  'store',
  'storeType',
  'poolProvider',
  'hashSecret',
  'logger',
]);

/**
 * Strict static diagnostic catalog for known express-rate-limit validation/runtime codes.
 * Any unrecognized code or arbitrary message is suppressed cleanly.
 */
const ALLOWLISTED_RATE_LIMIT_CODES = Object.freeze({
  ERR_ERL_UNDEFINED_IP_ADDRESS: 'Rate limiter received undefined client IP',
  ERR_ERL_INVALID_IP_ADDRESS: 'Rate limiter received invalid client IP',
  ERR_ERL_PERMISSIVE_TRUST_PROXY: 'Rate limiter detected permissive trust proxy setting',
  ERR_ERL_UNEXPECTED_X_FORWARDED_FOR:
    'Rate limiter ignored X-Forwarded-For header because trust proxy is disabled',
  ERR_ERL_FORWARDED_HEADER:
    'Rate limiter ignored Forwarded header because trust proxy is disabled',
  ERR_ERL_INVALID_HITS: 'Rate limiter store returned invalid hit count',
  ERR_ERL_STORE_REUSE: 'Rate limiter detected duplicate store instance reuse',
  ERR_ERL_DOUBLE_COUNT: 'Rate limiter detected duplicate hit increment for single request',
  ERR_ERL_HEADERS_UNSUPPORTED_DRAFT_VERSION:
    'Rate limiter received unsupported headers draft version',
  ERR_ERL_HEADERS_NO_RESET: 'Rate limiter store did not return resetTime',
  ERR_ERL_WINDOW_MS: 'Rate limiter received invalid windowMs configuration',
  ERR_ERL_IPV6_SUBNET: 'Rate limiter received invalid ipv6Subnet configuration',
  ERR_ERL_IPV6SUBNET_OR_KEYGENERATOR:
    'Rate limiter received conflicting ipv6Subnet and keyGenerator options',
  ERR_ERL_KEY_GEN_IPV6: 'Rate limiter custom keyGenerator must use ipKeyGenerator',
  ERR_ERL_CREATED_IN_REQUEST_HANDLER:
    'Rate limiter must be created at app initialization, not inside a request handler',
  ERR_ERL_UNKNOWN_OPTION: 'Rate limiter received unknown configuration option',
  ERR_ERL_UNKNOWN_VALIDATION: 'Rate limiter received unknown validate option',
});

const ALLOWLISTED_RATE_LIMIT_MESSAGES = new Set([
  'express-rate-limit: async error during store initialization.',
  'express-rate-limit: error during store initialization.',
]);

/**
 * Dedicated internal error class wrapping ANY failure originating inside the
 * rate-limit store or limiter pipeline so `errorHandler` always fails closed
 * with HTTP 500 rather than misclassifying store errors as domain/Prisma errors.
 */
export class RateLimitStoreError extends Error {
  constructor() {
    super('Rate limiter store error');
    this.name = 'RateLimitStoreError';
  }
}

function isPlainObject(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function safeReadAllowlistedRateLimitCode(err) {
  if (!err || typeof err !== 'object') {
    return null;
  }
  try {
    const code = err.code;
    if (
      typeof code === 'string' &&
      Object.prototype.hasOwnProperty.call(ALLOWLISTED_RATE_LIMIT_CODES, code)
    ) {
      return code;
    }
    return null;
  } catch (_ignore) {
    return null;
  }
}

/**
 * Validates a feature rate-limit policy fail-fast before creating middleware.
 *
 * @param {unknown} policy
 */
function validateRateLimitPolicy(policy) {
  if (!policy || typeof policy !== 'object') {
    throw new TypeError('Rate limit policy must be a non-null object');
  }

  if (typeof policy.name !== 'string' || policy.name.trim().length === 0) {
    throw new TypeError('Rate limit policy must specify a non-empty string "name"');
  }
  const name = policy.name.trim();

  if (
    typeof policy.windowMs !== 'number' ||
    !Number.isSafeInteger(policy.windowMs) ||
    policy.windowMs < 1 ||
    policy.windowMs > MAX_SET_INTERVAL_MS
  ) {
    throw new TypeError(
      `Rate limit policy "${name}" windowMs must be a positive safe integer <= ${MAX_SET_INTERVAL_MS}`
    );
  }

  if (
    typeof policy.limit !== 'number' ||
    !Number.isSafeInteger(policy.limit) ||
    policy.limit < 1
  ) {
    throw new TypeError(`Rate limit policy "${name}" limit must be a positive safe integer`);
  }

  let ipv6Subnet = 56;
  if (policy.ipv6Subnet !== undefined) {
    if (policy.ipv6Subnet === false) {
      ipv6Subnet = false;
    } else if (
      !Number.isInteger(policy.ipv6Subnet) ||
      policy.ipv6Subnet < 32 ||
      policy.ipv6Subnet > 64
    ) {
      throw new TypeError(
        `Rate limit policy "${name}" ipv6Subnet must be an integer between 32 and 64, or false`
      );
    } else {
      ipv6Subnet = policy.ipv6Subnet;
    }
  }

  let standardHeaders = 'draft-7';
  if (policy.standardHeaders !== undefined) {
    if (policy.standardHeaders === true) {
      standardHeaders = 'draft-6';
    } else if (
      typeof policy.standardHeaders === 'string' &&
      SUPPORTED_STANDARD_HEADERS.has(policy.standardHeaders)
    ) {
      standardHeaders = policy.standardHeaders;
    } else {
      throw new TypeError(
        `Rate limit policy "${name}" standardHeaders must be "draft-6", "draft-7", "draft-8", or true`
      );
    }
  }

  let publicMessage = RATE_LIMIT_ERROR_RESPONSE;
  if (policy.message !== undefined) {
    if (
      !policy.message ||
      typeof policy.message !== 'object' ||
      policy.message.success !== false ||
      typeof policy.message.code !== 'string' ||
      policy.message.code.length === 0 ||
      typeof policy.message.message !== 'string' ||
      policy.message.message.length === 0
    ) {
      throw new TypeError(
        `Rate limit policy "${name}" message must be a static { success: false, code, message } object`
      );
    }
    publicMessage = Object.freeze({
      success: false,
      code: policy.message.code,
      message: policy.message.message,
    });
  }

  return {
    name,
    windowMs: policy.windowMs,
    limit: policy.limit,
    ipv6Subnet,
    standardHeaders,
    message: publicMessage,
  };
}

/**
 * Validates optional factory dependencies (`store`, `logger`) and rejects any
 * attempt to override essential rate-limiter security settings.
 *
 * @param {unknown} options
 */
function validateRateLimiterOptions(options) {
  if (options === undefined) {
    return {};
  }

  if (!isPlainObject(options)) {
    throw new TypeError('Rate limiter options must be a plain object when provided');
  }

  for (const key of Object.keys(options)) {
    if (FORBIDDEN_OPTION_OVERRIDES.has(key)) {
      throw new Error(`Cannot override protected rate limiter security option "${key}"`);
    }
    if (!ALLOWED_FACTORY_OPTIONS.has(key)) {
      throw new TypeError(`Unsupported rate limiter option "${key}"`);
    }
  }

  if (options.store !== undefined) {
    const store = options.store;
    if (
      !store ||
      typeof store !== 'object' ||
      typeof store.increment !== 'function' ||
      typeof store.decrement !== 'function' ||
      typeof store.resetKey !== 'function'
    ) {
      throw new TypeError(
        'Injected rate limiter store must implement increment, decrement, and resetKey'
      );
    }
  }

  if (options.storeType !== undefined) {
    if (options.storeType !== 'memory' && options.storeType !== 'postgres') {
      throw new TypeError('Rate limiter storeType must be "memory" or "postgres"');
    }
  }

  if (options.logger !== undefined) {
    const logger = options.logger;
    if (
      !logger ||
      typeof logger !== 'object' ||
      typeof logger.error !== 'function' ||
      typeof logger.warn !== 'function'
    ) {
      throw new TypeError('Injected rate limiter logger must implement error and warn functions');
    }
  }

  return options;
}

/**
 * Creates a sanitized logger adapter for express-rate-limit that suppresses
 * arbitrary error codes, messages, stacks, request headers, IPs, credentials, and tokens.
 * Note: express-rate-limit@8.7.5 routes ValidationError and store lifecycle errors through
 * `options.logger`, whereas its opt-in `debug` package (`DEBUG=express-rate-limit`) logs
 * independently of `options.logger` when enabled via environment configuration.
 *
 * @param {{ error: Function, warn: Function }} [targetLogger]
 * @returns {{ error: Function, warn: Function }}
 */
export function createSafeRateLimitLogger(targetLogger = console) {
  const safeTarget =
    targetLogger &&
    typeof targetLogger === 'object' &&
    typeof targetLogger.error === 'function' &&
    typeof targetLogger.warn === 'function'
      ? targetLogger
      : console;

  function emit(level, err, message) {
    const allowlistedCode = safeReadAllowlistedRateLimitCode(err);
    const codeLabel = allowlistedCode || (level === 'warn' ? 'RATE_LIMIT_WARN' : 'RATE_LIMIT_ERROR');

    let safeDetail;
    if (allowlistedCode) {
      safeDetail = ALLOWLISTED_RATE_LIMIT_CODES[allowlistedCode];
    } else if (typeof message === 'string' && ALLOWLISTED_RATE_LIMIT_MESSAGES.has(message)) {
      safeDetail = message;
    } else {
      safeDetail =
        level === 'warn'
          ? 'Rate limiter diagnostic warning'
          : 'Rate limiter store or internal error';
    }

    try {
      safeTarget[level](`[RateLimiter] ${codeLabel}: ${safeDetail}`);
    } catch (_ignoreLoggerError) {
      // Logger failures must never throw out of error handling or bypass rate limiting
    }
  }

  return {
    error(err, message) {
      emit('error', err, message);
    },
    warn(err, message) {
      emit('warn', err, message);
    },
  };
}

/**
 * Reusable fixed-window Express rate limiter factory backed by `express-rate-limit@8.7.5`.
 *
 * Store ownership & lifecycle contract:
 * - express-rate-limit tracks Store instances globally (`ERR_ERL_STORE_REUSE`) and requires
 *   an independent Store object per limiter instance.
 * - Each call defaults to a dedicated `new MemoryStore()` with `.shutdown()` exposed to stop
 *   its cleanup interval cleanly on teardown.
 * - When injecting a custom external store (e.g., Redis), callers MUST instantiate a separate
 *   Store wrapper instance per feature policy configured with an isolated `policy.name`
 *   namespace; `keyGenerator` also prefixes keys with `${policy.name}:` as defense-in-depth.
 *
 * Security invariants:
 * - Uses express-rate-limit's `ipKeyGenerator` with IPv6 subnet normalization (`/56` default).
 * - Counts both successful and unsuccessful requests (`skipFailedRequests: false`, `skipSuccessfulRequests: false`).
 * - Enables standard rate-limit headers (`draft-7` default) and disables legacy `X-RateLimit-*` headers.
 * - Fails closed on store errors (`passOnStoreError: false`) by wrapping ANY limiter failure into
 *   `RateLimitStoreError` so `errorHandler` returns sanitized HTTP 500 without misclassification.
 *
 * @param {Object} policy - Validated rate-limit policy object (e.g. `REGISTRATION_RATE_LIMIT`)
 * @param {Object} [options] - Optional controlled dependency injection (`{ store, logger }`)
 * @returns {import('express').RequestHandler & { resetKey: Function, getKey: Function, shutdown: () => void }}
 */
export function createRateLimiter(policy, options = {}) {
  const validatedPolicy = validateRateLimitPolicy(policy);
  const validatedOptions = validateRateLimiterOptions(options);

  const resolvedStoreType = validatedOptions.storeType || env.RATE_LIMIT_STORE || 'memory';
  const store =
    validatedOptions.store ??
    (resolvedStoreType === 'postgres'
      ? new PostgresRateLimitStore({
          policyName: validatedPolicy.name,
          windowMs: validatedPolicy.windowMs,
          poolProvider: validatedOptions.poolProvider || getPool,
          hashSecret: validatedOptions.hashSecret ?? env.RATE_LIMIT_HASH_SECRET,
          requireHashSecret: env.NODE_ENV === 'production',
        })
      : new MemoryStore());
  const safeLogger = createSafeRateLimitLogger(validatedOptions.logger ?? console);

  const limiter = rateLimit({
    windowMs: validatedPolicy.windowMs,
    limit: validatedPolicy.limit,
    standardHeaders: validatedPolicy.standardHeaders,
    legacyHeaders: false,
    skipFailedRequests: false,
    skipSuccessfulRequests: false,
    passOnStoreError: false,
    store,
    logger: safeLogger,
    keyGenerator: (req) => {
      const rawIp = typeof req?.ip === 'string' && req.ip.length > 0 ? req.ip : 'unknown';
      const normalizedIpKey =
        rawIp === 'unknown'
          ? 'unknown'
          : ipKeyGenerator(rawIp, validatedPolicy.ipv6Subnet);
      return `${validatedPolicy.name}:${normalizedIpKey}`;
    },
    handler: (_req, res) => {
      if (!res.writableEnded) {
        return res.status(429).json({
          success: validatedPolicy.message.success,
          code: validatedPolicy.message.code,
          message: validatedPolicy.message.message,
        });
      }
      return undefined;
    },
  });

  function rateLimiterMiddleware(req, res, next) {
    try {
      return limiter(req, res, (err) => {
        if (!err) {
          return next();
        }
        safeLogger.error(err);
        return next(new RateLimitStoreError());
      });
    } catch (err) {
      safeLogger.error(err);
      return next(new RateLimitStoreError());
    }
  }

  rateLimiterMiddleware.resetKey = limiter.resetKey;
  rateLimiterMiddleware.getKey = limiter.getKey;
  rateLimiterMiddleware.shutdown = () => {
    if (typeof store.shutdown === 'function') {
      store.shutdown();
    }
  };

  return rateLimiterMiddleware;
}

/**
 * Factory creating the canonical OpsFlow public organization registration rate limiter
 * (5 requests per 900000 ms per client IP).
 *
 * @param {Object} [options]
 */
export function createRegistrationRateLimiter(options = {}) {
  return createRateLimiter(REGISTRATION_RATE_LIMIT, options);
}

/**
 * Factory creating the email verification endpoint rate limiter.
 *
 * @param {Object} [options]
 */
export function createVerifyEmailRateLimiter(options = {}) {
  return createRateLimiter(VERIFY_EMAIL_RATE_LIMIT, options);
}

/**
 * Factory creating the resend verification endpoint rate limiter.
 *
 * @param {Object} [options]
 */
export function createResendVerificationRateLimiter(options = {}) {
  return createRateLimiter(RESEND_VERIFICATION_RATE_LIMIT, options);
}

/**
 * Factory creating the login endpoint rate limiter.
 *
 * @param {Object} [options]
 */
export function createLoginRateLimiter(options = {}) {
  return createRateLimiter(LOGIN_RATE_LIMIT, options);
}

/**
 * Factory creating the logout endpoint rate limiter.
 *
 * @param {Object} [options]
 */
export function createLogoutRateLimiter(options = {}) {
  return createRateLimiter(LOGOUT_RATE_LIMIT, options);
}

export function createForgotPasswordRateLimiter(options = {}) {
  return createRateLimiter(FORGOT_PASSWORD_RATE_LIMIT, options);
}

export function createResetPasswordRateLimiter(options = {}) {
  return createRateLimiter(RESET_PASSWORD_RATE_LIMIT, options);
}

export function createInvitationPreviewRateLimiter(options = {}) {
  return createRateLimiter(INVITATION_PREVIEW_RATE_LIMIT, options);
}

export function createInvitationAcceptRateLimiter(options = {}) {
  return createRateLimiter(INVITATION_ACCEPT_RATE_LIMIT, options);
}

export function createInvitationManageRateLimiter(options = {}) {
  return createRateLimiter(INVITATION_MANAGE_RATE_LIMIT, options);
}

export function createWorkspaceRateLimiter(options = {}) {
  return createRateLimiter(WORKSPACE_RATE_LIMIT, options);
}

export function createBusinessApiRateLimiter(options = {}) {
  return createRateLimiter(BUSINESS_API_RATE_LIMIT, options);
}

export function createSessionMeRateLimiter(options = {}) {
  return createRateLimiter(SESSION_ME_RATE_LIMIT, options);
}

export function createGoogleAuthRateLimiter(options = {}) {
  return createRateLimiter(GOOGLE_AUTH_RATE_LIMIT, options);
}
