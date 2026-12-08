# OpsFlow — Phase 2.4 (B4.5–B4.10) Final Organization Registration Verification Report

**Project:** OpsFlow — Multi-tenant SaaS for Project, Issue & Incident Management
**Developer:** Developer A
**Working Branch:** `feature/auth-registration`
**Committed HEAD:** `d9a2013` (`feat(auth): implement secure Argon2id password hashing`)
**Date:** December 5, 2026
**Installed Runtime Key Dependencies:** Node.js `v24.12.0` | Express `5.3.0` | `express-rate-limit` `8.7.5` | `content-type` `2.1.0` (direct production dependency) | Zod `4.6.7` | `@prisma/client` `7.10.1` | Argon2 `0.45.2`

---

## 1. Executive Summary

All remaining B4.8 targeted security corrections (`F01`–`F05`), B4.9 functional HTTP + PostgreSQL verification scenarios (`1`–`12`), Postman collection authoring (`docs/postman/OpsFlow-Registration.postman_collection.json`), final shared middleware documentation for Developer B, and B4.10 Git checkpoint preparation are complete.

- **Total Automated Tests Passed:** **`660` passed, `0` failed** (`exit code 0` across every suite):
  - Backend unit & API suite (`npm test`): `16 / 16` suites, **`448 / 448` passed** (`16.11 s`)
  - Guarded PostgreSQL integration suite (`npm run test:integration`): `22 / 22` suites, **`151 / 151` passed** (`39.493 s`, `0` residual rows across all `6` tables)
  - Frontend validation suite (`Frontend`: `npm test -- --run`): `14` suites, **`61 / 61` passed** (`201.3451 ms`)
- **Frontend Vite Production Build (`npm run build`):** `78` modules built cleanly in `3.63 s` (`exit code 0`).
- **Git Status:** Working tree on `feature/auth-registration` contains the explicit tracked modifications and untracked B4.5–B4.10 registration files prepared for review, passes `git diff --check` with `0` whitespace errors, and has zero staged, committed, pushed, or branch-switched changes.

---

## 2. F01–F06 Resolution Status

| Finding | Status | Implementation & Verification Summary |
| :--- | :--- | :--- |
| **F01 — Rate-limiter logging** | **Resolved (with documented library caveat)** | `createSafeRateLimitLogger()` in `Backend/src/middleware/rateLimiter.js` uses `ALLOWLISTED_RATE_LIMIT_CODES` and `ALLOWLISTED_RATE_LIMIT_MESSAGES` exclusively, suppressing arbitrary `err.code`, `err.message`, stacks, headers, IPs, credentials, and tokens, and wraps logger sink calls in `try/catch`. Verified directly against `express-rate-limit@8.7.5` source (`dist/index.mjs`): `options.logger` receives `ValidationError` (`getValidations`) and store lifecycle errors, whereas `express-rate-limit`'s opt-in `debug` package (`DEBUG=express-rate-limit` / `DEBUG=*`) logs `request.originalUrl`, `request.ip`, and `key` independently of `options.logger`. |
| **F02 — Store failure classification** | **Resolved** | `createRateLimiter()` wraps `limiter(req, res, cb)` and maps ANY failure thrown/rejected inside the limiter/store into `new RateLimitStoreError()`, guaranteeing `errorHandler` always returns sanitized HTTP `500 INTERNAL_SERVER_ERROR` rather than misclassifying store-thrown `PrismaClientKnownRequestError`, `PrismaClientInitializationError`, `RegistrationError`, or `RequestValidationError`. Downstream route/service classifications remain untouched. |
| **F03 — JSON content-type enforcement** | **Resolved** | Updated `requireJsonContentType()` in `Backend/src/middleware/validateRequest.js` to parse `req.headers['content-type']` via direct production dependency `content-type@2.1.0` (`contentType.parse(...)`, RFC 9110 media-type parsing) independent of body presence. Missing/malformed/non-`application/json` `Content-Type` returns `415 UNSUPPORTED_MEDIA_TYPE` before parsing; empty `application/json` body proceeds through body parsing to `validateRequest` and returns `400 VALIDATION_ERROR`. Rate limiter remains ahead of `requireJsonContentType()`. |
| **F04 — Centralized error handler** | **Resolved** | Added `if (safeGetProp(res, 'headersSent') === true) return next(err);` at the entry of `opsFlowErrorHandler(err, req, res, next)` and `safeInstanceOf(value, Ctor)` guarding all `instanceof` checks against hostile `Proxy` traps (`getPrototypeOf`, `get`, `has`, `ownKeys`) and null-prototype/throwing-getter objects. |
| **F05 — Store ownership and lifecycle** | **Resolved** | Verified `express-rate-limit@8.7.5` enforces `validations.unsharedStore` (`ERR_ERL_STORE_REUSE`): one `Store` object cannot be shared across multiple limiter instances. `createRateLimiter` defaults each instance to an isolated `new MemoryStore()` with `.shutdown()`, requires independent store wrappers with distinct `policy.name` namespaces for shared backing storage, and prefixes keys `${policy.name}:`. Updated `rateLimiter.test.js` accordingly (`0` `ERR_ERL_STORE_REUSE` warnings). |
| **F06 — Transitive dependency audit risk (`prisma` / `effect`)** | **Unresolved Deployment-Stage Dependency Risk** | `npm audit --omit=dev` reports `3 high` severity findings in `effect <= 3.22.0` (`@prisma/config` -> `prisma`, GHSA-7589-6fvf-x4pw), which remain unresolved without a breaking Prisma downgrade (`prisma@6.12.0`). Tracked as an unresolved deployment-stage risk (`npm audit fix --force` was not run; `express-rate-limit@8.7.5` and direct `content-type@2.1.0` introduced `0` new vulnerabilities). |

---

## 3. Exact Source of Production Functions Changed During Final Correction

### A. `Backend/src/middleware/rateLimiter.js` (`ALLOWLISTED_RATE_LIMIT_CODES`, `RateLimitStoreError`, `createSafeRateLimitLogger`, `createRateLimiter`)
```javascript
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

  const store = validatedOptions.store ?? new MemoryStore();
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
```

### B. `Backend/src/middleware/validateRequest.js` (`requireJsonContentType`)
```javascript
export function requireJsonContentType() {
  return function requireJsonContentTypeMiddleware(req, res, next) {
    const rawContentType = req?.headers?.['content-type'];
    if (typeof rawContentType !== 'string' || rawContentType.trim().length === 0) {
      return res.status(415).json({
        success: false,
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'Content-Type must be application/json.',
      });
    }

    let parsedType;
    try {
      parsedType = contentType.parse(rawContentType);
    } catch (_err) {
      return res.status(415).json({
        success: false,
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'Content-Type must be application/json.',
      });
    }

    if (parsedType?.type?.toLowerCase() !== 'application/json') {
      return res.status(415).json({
        success: false,
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'Content-Type must be application/json.',
      });
    }

    return next();
  };
}
```

### C. `Backend/src/middleware/errorHandler.js` (`safeInstanceOf`, `opsFlowErrorHandler`)
```javascript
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

      return res.status(500).json({
        success: false,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Unable to complete registration due to an internal error.',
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
```

---

## 4. New and Updated Tests Relevant to F01–F05

### A. `Backend/tests/rateLimiter.test.js` (F01, F02, F05)
```javascript
test('maintains independent counters across distinct feature policies using separate store wrappers over a common backing map', async () => {
    const sharedBackingMap = new Map();
    const createNamespacedStore = () => ({
      localKeys: false,
      async increment(key) {
        const next = (sharedBackingMap.get(key) ?? 0) + 1;
        sharedBackingMap.set(key, next);
        return {
          totalHits: next,
          resetTime: new Date(Date.now() + 60000),
        };
      },
      async decrement(key) {
        const cur = sharedBackingMap.get(key) ?? 0;
        if (cur > 0) sharedBackingMap.set(key, cur - 1);
      },
      async resetKey(key) {
        sharedBackingMap.delete(key);
      },
    });

    const spyLogger = { error: jest.fn(), warn: jest.fn() };
    const limiterA = trackLimiter(
      createRateLimiter(
        { name: 'feature-alpha', windowMs: 60000, limit: 2 },
        { store: createNamespacedStore(), logger: spyLogger }
      )
    );
    const limiterB = trackLimiter(
      createRateLimiter(
        { name: 'feature-beta', windowMs: 60000, limit: 2 },
        { store: createNamespacedStore(), logger: spyLogger }
      )
    );

    const app = express();
    app.post('/a', limiterA, (_req, res) => res.status(200).json({ ok: 'a' }));
    app.post('/b', limiterB, (_req, res) => res.status(200).json({ ok: 'b' }));

    await request(app).post('/a').expect(200);
    await request(app).post('/a').expect(200);
    await request(app).post('/a').expect(429);

    // Exhausting feature-alpha must NOT consume feature-beta quota
    await request(app).post('/b').expect(200);
    await request(app).post('/b').expect(200);
    await request(app).post('/b').expect(429);

    expect(spyLogger.error).not.toHaveBeenCalled();
  });

test('F01: createSafeRateLimitLogger suppresses sentinel codes, messages, stacks, tokens, and handles throwing target loggers', () => {
    const mockTarget = { error: jest.fn(), warn: jest.fn() };
    const safeLogger = createSafeRateLimitLogger(mockTarget);

    const sentinelErr = Object.assign(new Error('postgres://admin:SecretPass99@db/opsflow'), {
      code: 'SENTINEL_UNALLOWLISTED_CODE',
      stack: 'Error: SentinelStackSecret',
    });

    safeLogger.error(sentinelErr, 'Authorization: Bearer TopSecretJwt123');
    safeLogger.warn({ code: 'SENTINEL_WARN_CODE', message: '198.51.100.44' }, 'x-api-key=secret');

    const allowlistedErr = Object.assign(new Error('An invalid request.ip (203.0.113.77) was detected'), {
      code: 'ERR_ERL_INVALID_IP_ADDRESS',
    });
    safeLogger.error(allowlistedErr);

    const combinedLogs = [...mockTarget.error.mock.calls, ...mockTarget.warn.mock.calls]
      .flat()
      .join(' ');

    expect(combinedLogs).toContain('[RateLimiter] RATE_LIMIT_ERROR: Rate limiter store or internal error');
    expect(combinedLogs).toContain('[RateLimiter] RATE_LIMIT_WARN: Rate limiter diagnostic warning');
    expect(combinedLogs).toContain('[RateLimiter] ERR_ERL_INVALID_IP_ADDRESS: Rate limiter received invalid client IP');

    expect(combinedLogs).not.toContain('SENTINEL_UNALLOWLISTED_CODE');
    expect(combinedLogs).not.toContain('SENTINEL_WARN_CODE');
    expect(combinedLogs).not.toContain('SecretPass99');
    expect(combinedLogs).not.toContain('SentinelStackSecret');
    expect(combinedLogs).not.toContain('TopSecretJwt123');
    expect(combinedLogs).not.toContain('198.51.100.44');
    expect(combinedLogs).not.toContain('203.0.113.77');
    expect(combinedLogs).not.toContain('x-api-key');

    const throwingLogger = {
      error: jest.fn(() => {
        throw new Error('Logger sink failed');
      }),
      warn: jest.fn(() => {
        throw new Error('Logger warn sink failed');
      }),
    };
    const resilientLogger = createSafeRateLimitLogger(throwingLogger);
    expect(() => resilientLogger.error(sentinelErr)).not.toThrow();
    expect(() => resilientLogger.warn(sentinelErr)).not.toThrow();
  });

  test('F02: store failures resembling domain or Prisma errors always fail closed as sanitized HTTP 500 without breaking downstream route classifications', async () => {
    const disguisedErrors = [
      new RegistrationError(
        REGISTRATION_ERROR_CODES.REGISTRATION_CONFLICT,
        'Should not return 409 from store',
        409
      ),
      new RequestValidationError('Should not return 400 from store', []),
      new Prisma.PrismaClientKnownRequestError('Should not return 409 P2002 from store', {
        code: 'P2002',
        clientVersion: '7.10.1',
      }),
      new Prisma.PrismaClientInitializationError(
        'Should not return 503 from store',
        '7.10.1',
        'P1001'
      ),
      new Error('Generic store outage'),
    ];

    for (const storeErr of disguisedErrors) {
      const badStore = {
        async increment() {
          throw storeErr;
        },
        async decrement() {},
        async resetKey() {},
      };
      const limiter = trackLimiter(
        createRateLimiter(
          { name: 'f02-disguised-store', windowMs: 60000, limit: 5 },
          { store: badStore, logger: { error: jest.fn(), warn: jest.fn() } }
        )
      );

      const app = express();
      app.post('/test', limiter, (_req, res) => res.status(200).json({ ok: true }));
      app.use(errorHandler);

      const res = await request(app).post('/test').expect(500);
      expect(res.body).toEqual({
        success: false,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected internal error occurred',
      });
    }

    // Genuine Prisma P2002 error downstream of rate-limiter must preserve HTTP 409 CONFLICT
    const healthyLimiter = trackLimiter(
      createRateLimiter({ name: 'f02-healthy', windowMs: 60000, limit: 5 })
    );
    const healthyApp = express();
    healthyApp.post('/downstream-prisma', healthyLimiter, (_req, _res, next) => {
      next(
        new Prisma.PrismaClientKnownRequestError('Constraint', {
          code: 'P2002',
          clientVersion: '7.10.1',
        })
      );
    });
    healthyApp.use(errorHandler);

    const prismaRes = await request(healthyApp).post('/downstream-prisma').expect(409);
    expect(prismaRes.body).toEqual({
      success: false,
      code: 'CONFLICT',
      message: 'A resource with this identifier already exists',
    });
    expect(RateLimitStoreError.prototype instanceof Error).toBe(true);
  });
});
```

### B. `Backend/tests/registration.security.test.js` (F03 Empty JSON & Malformed Content-Type)
```javascript
// F03: Empty JSON body with Content-Type: application/json must pass media-type guard and return 400 (NOT 415)
    const emptyJsonRes = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .expect(400);
    expect(emptyJsonRes.body).toEqual({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Please check your registration details.',
      errors: [
        { field: 'companyName', message: 'Company name is required.' },
        { field: 'fullName', message: 'Full name is required.' },
        { field: 'email', message: 'Email address is required.' },
        { field: 'password', message: 'Password is required.' },
        { field: 'confirmPassword', message: 'Password confirmation is required.' },
        { field: 'acceptTerms', message: 'You must accept the terms of service to register.' },
      ],
    });

    // Rejects malformed Content-Type parameter/media-type syntax with 415
    for (const malformedCt of ['invalid/media/type', 'application/']) {
      const malformedCtRes = await request(app)
        .post('/api/auth/register')
        .set('Content-Type', malformedCt)
        .send('{}')
        .expect(415);
      expect(malformedCtRes.body).toEqual({
        success: false,
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'Content-Type must be application/json.',
      });
    }
```

### C. `Backend/tests/errorHandler.test.js` (F04 `res.headersSent` & Hostile `Proxy` Error Traps)
```javascript
test('F04: delegates to next(err) when res.headersSent is true and survives hostile Proxy error traps', () => {
      const next = jest.fn();
      const startedRes = {
        headersSent: true,
        status: jest.fn(),
        json: jest.fn(),
      };
      const upstreamErr = new Error('Stream failure after headers sent');

      errorHandler(upstreamErr, { method: 'POST' }, startedRes, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(next).toHaveBeenCalledWith(upstreamErr);
      expect(startedRes.status).not.toHaveBeenCalled();
      expect(startedRes.json).not.toHaveBeenCalled();

      // Hostile Proxy throwing on getPrototypeOf, get, has, and ownKeys traps
      const hostileProxyErr = new Proxy(
        {},
        {
          getPrototypeOf() {
            throw new Error('hostile getPrototypeOf');
          },
          get() {
            throw new Error('hostile get secret');
          },
          has() {
            throw new Error('hostile has');
          },
          ownKeys() {
            throw new Error('hostile ownKeys');
          },
        }
      );

      const mockLogger = { error: jest.fn() };
      const loggingHandler = createErrorHandler({ logger: mockLogger, logErrors: true });
      const res = createMockRes();
      const proxyNext = jest.fn();

      expect(() =>
        loggingHandler(hostileProxyErr, { method: 'POST' }, res, proxyNext)
      ).not.toThrow();

      expect(proxyNext).not.toHaveBeenCalled();
      expect(res.statusCode).toBe(500);
      expect(res.payload).toEqual({
        success: false,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected internal error occurred',
      });
      expect(mockLogger.error.mock.calls.flat().join(' ')).not.toContain('hostile');
    });
  });
```

---

## 5. Actual Final Verification Results & Exit Codes

| Check | Command / Scope | Result | Time | Exit Code |
| :--- | :--- | :--- | :---: | :---: |
| **JS Syntax Checks** | `node --check` on `18` created/modified backend JS files | `18 / 18` passed | — | `0` |
| **Postman Collection JSON** | `JSON.parse(docs/postman/OpsFlow-Registration.postman_collection.json)` | Valid JSON | — | `0` |
| **Focused Security Regression** | `rateLimiter.test.js`, `registration.security.test.js`, `errorHandler.test.js` | `3 / 3` suites, **`31 / 31` passed** | `2.474 s` | `0` |
| **Full Backend Unit/API Suite** | `Backend`: `npm test` (`--runInBand`) | `16 / 16` suites, **`448 / 448` passed** | `16.11 s` | `0` |
| **Guarded PostgreSQL Integration** | `Backend`: `npm run test:integration` | `22 / 22` suites, **`151 / 151` passed** | `39.493 s` | `0` |
| **Full Frontend Validation** | `Frontend`: `npm test -- --run` | `14` suites, **`61 / 61` passed** | `201.3451 ms` | `0` |
| **Frontend Production Build** | `Frontend`: `npm run build` (`vite build`) | `78` modules built | `3.63 s` | `0` |
| **Git Diff Check** | `Backend`: `git diff --check` | `0` whitespace errors | — | `0` |
| **Untracked JS Whitespace** | `Select-String -Pattern '[ \t]+$'` across `19` untracked JS files | `0` matches | — | `0` |

---

## 6. B4.9 Registration Functional Verification Results

All `12` required HTTP + PostgreSQL scenarios executed inside `Backend/tests/integration/registration.api.integration.test.js` against real `opsflow_test`:

1. **Successful organization registration (`201`):** Created `1` `User`, `1` `Organization`, `1` `OWNER`/`ACTIVE` `Membership` with real Argon2id hash (`$argon2id$v=19$m=19456,t=2,p=1$...`, verified against plaintext via `verifyPassword`), `emailVerified: false`, `nextAction: VERIFY_EMAIL`, `0` sessions, `0` auth tokens, `0` invitations, and no `set-cookie` or `passwordHash`.
2. **Invalid email (`400`):** Returned `VALIDATION_ERROR` with `0` rows across all 6 tables.
3. **Password mismatch (`400`):** Returned `VALIDATION_ERROR` with `0` rows persisted.
4. **Missing terms acceptance (`400`):** Returned `VALIDATION_ERROR` with `0` rows persisted.
5. **Unexpected `role` / verification fields (`400`):** Returned `VALIDATION_ERROR` without reflecting unexpected property names; `0` rows persisted.
6. **Duplicate normalized email (`409`):** Returned `REGISTRATION_CONFLICT` (`"Unable to complete registration."`) with only the original 1 user/org/membership remaining.
7. **Organization slug collision:** Distinct email + identical company name created suffixed slug `-2` deterministically (`technova-shared-<tag>`, `technova-shared-<tag>-2`).
8. **Malformed JSON (`400`):** Returned `"Malformed JSON payload in request body"` with `0` rows persisted.
9. **Oversized JSON (`413`):** Returned `PAYLOAD_TOO_LARGE` with `0` rows persisted.
10. **Unsupported content type (`415`):** Returned `UNSUPPORTED_MEDIA_TYPE` (`"Content-Type must be application/json."`) with `0` rows persisted.
11. **Sixth registration request (`429`):** Tested against `createApp()` with default `REGISTRATION_RATE_LIMIT` (`5 / 900000 ms`): requests `1..5` returned `201` (creating `5` users, `5` organizations, and `5` memberships — `15` total database rows), request `6` returned `429 RATE_LIMIT_EXCEEDED` with `Retry-After > 0` and `0` additional database records created.
12. **Unexpected service failure (`500`):** Injected failing service returned sanitized `INTERNAL_SERVER_ERROR` without connection strings or stack trace, persisting `0` rows.

---

## 7. Database Identity and Cleanup Evidence

Observed verbatim from `Backend/src/run-integration-tests.js`:
```text
[Lock Runner] Connection identity verified: db="opsflow_test", user="opsflow_test_app", backend_pid=17712.
[Lock Runner] Exclusive advisory lock acquired successfully. Holding continuously across all suites.
[Lock Runner] Pre-flight check passed: all application tables verified empty.
[Lock Runner] Jest exited. Verifying final database state in opsflow_test...
[Lock Runner] Post-flight check passed: all 6 application tables confirmed clean (0 rows).
[Lock Runner] Releasing exclusive session advisory lock...
[Lock Runner] Advisory lock released successfully.
[Lock Runner] Dedicated lock connection closed.
```

---

## 8. Postman Collection Status

- **Collection Path:** `docs/postman/OpsFlow-Registration.postman_collection.json`
- **Includes:** Configurable `baseUrl` (`http://localhost:5000`), `GET /api/health`, `GET /api/ready`, `POST /api/auth/register` functional success/failure scenarios with synthetic data only, and a separated rate-limit `429` folder documenting the 5-per-15-minute IP limit (no reset/bypass endpoint exists).
- **Actual Execution Status:** Validated with `JSON.parse` (valid JSON v2.1 collection); **not executed** against a live HTTP server via Postman or Newman.

---

## 9. Dependency Audit Results

- `npm audit --omit=dev` (exit `1` due to findings, zero new findings from `express-rate-limit@8.7.5`): `3 high` severity vulnerabilities in `effect <= 3.22.0` (`@prisma/config` -> `prisma`, GHSA-7589-6fvf-x4pw).
- `npm audit` metadata: `{"info":0,"low":0,"moderate":19,"high":3,"critical":0,"total":22}` (`19` moderate in `jest`/`nodemon` dev trees + `3` high in `prisma`/`effect`).
- **Deployment-stage risk note:** The `3` high Prisma/`effect` findings remain unresolved without breaking Prisma downgrade; `npm audit fix --force` was not run.

---

## 10. Final Shared Middleware Contract (Developer B Guide)

- **`createRateLimiter(policy, options)` & `REGISTRATION_RATE_LIMIT`:** Pass frozen feature policy `{ name, windowMs, limit, ipv6Subnet = 56, standardHeaders = 'draft-7', message }`; optional `{ store, logger }` only (security overrides throw). Each limiter MUST own an independent `Store` object (`ERR_ERL_STORE_REUSE` forbids sharing one object); when backed by Redis/common store, instantiate one store adapter wrapper per feature with distinct `policy.name` namespace (`keyGenerator` also prefixes `${policy.name}:`). Expose/call `.shutdown()` in test teardown.
- **Middleware Placement:** Mount rate limiter and `requireJsonContentType()` **before** `createScopedBodyParser` (or route-scoped parser) so `429` and `415` reject before body parsing, hashing, or DB work.
- **`createValidationPolicy(config)` + `validateRequest(schema, policy)` + `req.validatedBody`:** Register approved public fields (`allowedFields`), `summaryMessage`, `allowedFieldMessages`, and `allowedRootMessages` once in validator module; handler reads sanitized payload from `req.validatedBody` exclusively.
- **Centralized Domain Error Mapping:** Add `safeInstanceOf(err, YourDomainError)` with explicit `code` allowlist inside `createErrorHandler` (`Backend/src/middleware/errorHandler.js`); never forward raw `err.message`, `err.statusCode`, `req.originalUrl`, or `res` mutations once `res.headersSent` is true.

**Illustrative Interface Usage Example (NOT an Approved Policy — Future Password-Recovery Placeholder Only):**
*(The numeric `limit` and `windowMs` below are illustrative syntax examples only and do not represent an approved product or security policy for password recovery.)*
```javascript
import { createRateLimiter } from '../middleware/rateLimiter.js';
import { RATE_LIMIT_ERROR_RESPONSE } from '../config/rateLimit.config.js';

export const FORGOT_PASSWORD_RATE_LIMIT = Object.freeze({
  name: 'auth-forgot-password',
  windowMs: 15 * 60 * 1000,
  limit: 3,
  ipv6Subnet: 56,
  standardHeaders: 'draft-7',
  message: RATE_LIMIT_ERROR_RESPONSE,
});

// Usage when mounting Developer B route before body parsers:
// const forgotPasswordLimiter = createRateLimiter(FORGOT_PASSWORD_RATE_LIMIT);
```

---

## 11. Complete Git Status, Diff Summary & Secret Scan

- **Branch:** `## feature/auth-registration...origin/feature/auth-registration`
- **HEAD:** `d9a2013 feat(auth): implement secure Argon2id password hashing`
- **Tracked Modified Files (`5`):** `Backend/package.json` (`+2` direct dependencies: `content-type` `^2.1.0`, `express-rate-limit` `^8.7.5`), `Backend/package-lock.json` (`+31`), `Backend/src/app.js`, `Backend/src/config/database.js`, `Backend/src/middleware/errorHandler.js` (`5 files changed, 439 insertions(+), 76 deletions(-)`).
- **`git diff --check`:** Exited `0` (0 whitespace errors).
- **Untracked Files (`??`):** B4.5 (`utils/slug.js`, `tests/slug.test.js`), B4.6 (`services/registration.service.js`, `tests/registration.service.test.js`, `tests/integration/registration.service.integration.test.js`), B4.7–B4.10 (`config/rateLimit.config.js`, `controllers/registration.controller.js`, `middleware/rateLimiter.js`, `middleware/validateRequest.js`, `routes/auth.routes.js`, `validators/registration.validator.js`, unit & integration test files, `docs/milestone-*.md`, `docs/postman/OpsFlow-Registration.postman_collection.json`), plus untouched `docs/designs/` and `docs/screenshots/`.
- **Untracked JS Trailing Whitespace Check:** `19` untracked JS files inspected (`0` trailing whitespace matches).
- **Real Secret Scan:** Verified all proposed production/config staging files contain zero hardcoded credentials or database URLs (only `Backend/src/config/database.js:182` references `env.DATABASE_URL` at runtime).

---

## 12. Proposed Explicit Staging File List & Exclusions

### Proposed Staging Files (B4.5–B4.10 Registration & Shared Auth Infrastructure)
```text
Backend/package.json
Backend/package-lock.json
Backend/src/app.js
Backend/src/config/database.js
Backend/src/config/rateLimit.config.js
Backend/src/controllers/registration.controller.js
Backend/src/middleware/errorHandler.js
Backend/src/middleware/rateLimiter.js
Backend/src/middleware/validateRequest.js
Backend/src/routes/auth.routes.js
Backend/src/services/registration.service.js
Backend/src/utils/slug.js
Backend/src/validators/registration.validator.js
Backend/tests/errorHandler.test.js
Backend/tests/integration/registration.api.integration.test.js
Backend/tests/integration/registration.service.integration.test.js
Backend/tests/rateLimiter.test.js
Backend/tests/registration.api.test.js
Backend/tests/registration.controller.test.js
Backend/tests/registration.security.test.js
Backend/tests/registration.service.test.js
Backend/tests/registration.validator.test.js
Backend/tests/slug.test.js
Backend/tests/validateRequest.test.js
docs/milestone-b4-5-report.md
docs/milestone-b4-6-report.md
docs/milestone-b4-7-report.md
docs/milestone-b4-7-correction-report.md
docs/milestone-b4-7-final-source-review.md
docs/milestone-b4-8-report.md
docs/milestone-b4-final-report.md
docs/postman/OpsFlow-Registration.postman_collection.json
```

### Explicitly Excluded
- `.env`, `.env.test`, and all environment/credential files
- `Backend/node_modules/` and `Frontend/node_modules/`
- `Frontend/dist/` build artifacts
- `docs/designs/` and `docs/screenshots/` (unrelated design assets)
- All Developer B branches/files (`feature/auth-recovery`)

---

## 13. Suggested Commit Message

```text
feat(auth): complete organization registration pipeline with rate limiting and security hardening
```

---

## 14. Remaining Production Limitations & Blockers/Deviations

- **Production Limitations (Not Production-Ready):**
  1. In-memory rate-limit counters reset on restart and do not synchronize across horizontal instances (distributed Redis store adapter required for multi-instance production).
  2. Fixed-window boundary bursts and shared-NAT IP false positives remain inherent to IP fixed-window limiting.
  3. No global Argon2id concurrency cap exists yet beyond per-IP rate limiting.
  4. `409 REGISTRATION_CONFLICT` still allows limited account enumeration on unauthenticated registration probes until deferred/opaque email verification workflows are implemented.
  5. `trust proxy` is `false` locally and must be calibrated per production reverse-proxy topology.
  6. `express-rate-limit` `debug` logs (`DEBUG=express-rate-limit`) bypass `options.logger` if enabled in environment variables.
  7. Unresolved `3` high `npm audit` findings in `prisma`/`@prisma/config`/`effect` (`GHSA-7589-6fvf-x4pw`) remain a deployment-stage risk.
  8. Email verification token issuance/delivery (`VERIFY_EMAIL`), session creation, login, and durable `acceptTerms` consent persistence belong to B5+.
- **Blockers:** None.
- **Deviations:** None; all changes stayed strictly within registration security, error-handler/logging hardening, integration tests, Postman collection, and final reporting.
