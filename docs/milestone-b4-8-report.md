# OpsFlow — Milestone B4.8: Complete Registration Security Hardening Report

**Project:** OpsFlow — Multi-tenant SaaS for Project, Issue & Incident Management
**Developer:** Developer A
**Working Branch:** `feature/auth-registration`
**Committed HEAD:** `d9a2013` (`feat(auth): implement secure Argon2id password hashing`)
**Milestone:** Phase 2.4, Milestone B4.8 — Registration Rate Limiting, JSON Content-Type Enforcement & Remaining Security Hardening
**Date:** December 5, 2026 
**Environment:** Windows | Node.js v24.12.0 | ES Modules | Express 5.3.0 | `express-rate-limit` 8.7.5 | Zod 4.6.7 | PostgreSQL 18.6 | `@prisma/client` 7.10.1 | Argon2 0.45.2 | Jest 30.5.2

---

## 1. Executive Summary

Milestone B4.8 completes registration endpoint hardening for `POST /api/auth/register` while resolving all remaining B4.7 review items:
- Installed and verified `express-rate-limit@8.7.5` (`0` newly introduced security advisories).
- Built reusable fixed-window rate-limiting infrastructure (`Backend/src/config/rateLimit.config.js` and `Backend/src/middleware/rateLimiter.js`) exporting `createRateLimiter(policy, options)`, `createRegistrationRateLimiter(options)`, and `REGISTRATION_RATE_LIMIT` (`5` requests per `900000` ms).
- Added pre-parser registration protections in `Backend/src/app.js` executing strictly in order: Helmet/CORS -> registration rate limiter -> registration JSON content-type enforcement (`415`) -> scoped body parsers (`100 KB`) -> router/validation -> controller -> service -> PostgreSQL transaction.
- Hardened `sanitizeDatabaseErrorMessage` (`Backend/src/config/database.js`) and `errorHandler.js` against null-prototype errors and throwing getters, tightened `registration.controller.js` response invariants (`emailVerified: false`, `OWNER`, `ACTIVE`, `VERIFY_EMAIL`), strengthened integration cleanup resilience, and added comprehensive `415` and rate-limiting regression coverage.
- Verified with **445 / 445** backend unit/API tests (`16` suites), **149 / 149** PostgreSQL integration tests (`22` suites, `0` residual rows across all `6` tables), **61 / 61** frontend validation tests (`14` suites), and a clean Vite frontend production build.

---

## 2. Implementation Decisions

1. **Pre-Parser Execution Scope (`app.js`):** Mounted `app.post('/api/auth/register', registrationRateLimiter, requireJsonContentType())` directly before global `createScopedBodyParser` middlewares so blocked `429` and unsupported `415` registration requests never execute JSON parsing, Zod validation, Argon2id hashing, or database transactions—while preserving Express 5 case-insensitive and trailing-slash route matching (`/api/auth/register`, `/api/auth/register/`, `/API/AUTH/REGISTER`, `/api/auth/register?...`) identically to `authRoutes` and leaving `/api/health`, `/api/ready`, `404` handling, and unrelated `application/x-www-form-urlencoded` routes intact.
2. **Strict Override Lockout (`rateLimiter.js`):** `createRateLimiter(policy, options)` rejects attempts to override security-critical keys (`passOnStoreError`, `legacyHeaders`, `skip`, `skipFailedRequests`, `skipSuccessfulRequests`, `windowMs`, `limit`, `keyGenerator`, `ipv6Subnet`, `standardHeaders`, `handler`, `statusCode`, `message`, `validate`) and permits only controlled dependency injection of `{ store, logger }`.
3. **Policy-Scoped Client Keys:** Uses `express-rate-limit`'s built-in `ipKeyGenerator(ip, ipv6Subnet)` (`56` default IPv6 subnet) prefixed with `${policy.name}:` so IPv4-mapped IPv6 and `/56` IPv6 addresses normalize consistently and distinct policies maintain independent counters even if sharing an external store.
4. **Local Proxy Posture:** `app.set('trust proxy', false)` remains explicitly set so `X-Forwarded-For` and `Forwarded` headers cannot spoof local client IP identity.
5. **Fail-Closed Store Errors:** `passOnStoreError: false` forces store failures into `next(err)` -> centralized `errorHandler`, returning sanitized HTTP `500`.

---

## 3. Exact Installed Dependency Version

- **Package:** `express-rate-limit`
- **Installed Version (`npm ls express-rate-limit`):** `express-rate-limit@8.7.5` (declared `"express-rate-limit": "^8.7.5"` in `Backend/package.json`)
- **Compatibility:** `engines.node >= 16` (Node.js `v24.12.0`), `peerDependencies.express >= 4.11` (Express `5.3.0`), `license: MIT`
- **Sub-dependencies added:** `ip-address@^10.2.0` (used by `ipKeyGenerator`), `debug@^4.4.3` (2 packages added total; `537` audited packages).

---

## 4. Dependency Audit Comparison

| Audit Command | Pre-Install Baseline | Post-Install Result | Newly Introduced |
| :--- | :--- | :--- | :---: |
| `npm audit --omit=dev` | `3 high` (`effect` <= 3.22.0 via `@prisma/config` / `prisma`) | `3 high` (`effect` <= 3.22.0 via `@prisma/config` / `prisma`) | **0** |
| `npm audit` | `22 vulnerabilities` (`19 moderate`, `3 high`: `effect`, `glob`, `minimatch` via `prisma`, `jest`, `nodemon`) | `22 vulnerabilities` (`19 moderate`, `3 high`: `effect`, `glob`, `minimatch` via `prisma`, `jest`, `nodemon`) | **0** |

No unrelated dependencies were modified and `npm audit fix --force` was not executed.

---

## 5. Created and Modified File Inventory

### Created
- `Backend/src/config/rateLimit.config.js` — Frozen `RATE_LIMIT_ERROR_RESPONSE` and `REGISTRATION_RATE_LIMIT` (`900000` ms, `5` requests).
- `Backend/src/middleware/rateLimiter.js` — Reusable `createRateLimiter(policy, options)` and `createRegistrationRateLimiter(options)`.
- `Backend/tests/rateLimiter.test.js` — Shared rate-limiter unit & security tests (`9` tests).
- `Backend/tests/registration.security.test.js` — End-to-end registration rate-limit, budget consumption, bypass resistance, store failure, and `415` HTTP security tests (`12` tests).
- `docs/milestone-b4-8-report.md` — This consolidated report.

### Modified
- `Backend/package.json` & `Backend/package-lock.json` — Added `express-rate-limit@^8.7.5`.
- `Backend/src/app.js` — Disabled `trust proxy`, mounted registration pre-parser rate limit + JSON content-type guard before scoped parsers, and preserved `createApp` injection.
- `Backend/src/middleware/validateRequest.js` — Added reusable `requireJsonContentType()` middleware (`415` static contract).
- `Backend/src/middleware/errorHandler.js` — Hardened property reads (`safeGetProp`, `safeHasOwnOrProtoProp`) and logging error handling (`try/catch`) against malformed error/request objects.
- `Backend/src/config/database.js` — Hardened `sanitizeDatabaseErrorMessage(err)` against null-prototype objects and throwing getters.
- `Backend/src/controllers/registration.controller.js` — Enforced projection invariants (`emailVerified === false`, `role === OWNER`, `status === ACTIVE`, `nextAction === VERIFY_EMAIL`).
- `Backend/tests/errorHandler.test.js` — Added malformed error / throwing getter safe-logging and genuine `415` charset/encoding + spoofed `415` tests.
- `Backend/tests/registration.controller.test.js` — Added invariant violation rejection tests (`4` additional tests).
- `Backend/tests/registration.api.test.js` — Added per-test limiter cleanup and updated `/api/auth/register` urlencoded request expectation from `413` to `415 UNSUPPORTED_MEDIA_TYPE`.
- `Backend/tests/integration/registration.api.integration.test.js` — Configured isolated test limiter for multi-request functional integration suite and reinforced per-test `pendingScope` recovery + non-swallowing cleanup/disconnect teardown.

---

## 6. Final Shared Rate-Limiter Interface

- `createRateLimiter(policy, options)` (`Backend/src/middleware/rateLimiter.js`):
  - `policy` (required): `{ name, windowMs, limit, ipv6Subnet = 56, standardHeaders = 'draft-7', message = RATE_LIMIT_ERROR_RESPONSE }`
  - `options` (optional): `{ store, logger }` ONLY (any protected security override throws `Error`, unknown keys throw `TypeError`).
  - Returned middleware exposes Express `RequestHandler`, `resetKey(key)`, `getKey(key)`, and `shutdown()` (releases `MemoryStore` cleanup timer).
- `REGISTRATION_RATE_LIMIT` (`Backend/src/config/rateLimit.config.js`): frozen object with `windowMs: 900000`, `limit: 5`, `ipv6Subnet: 56`, `standardHeaders: 'draft-7'`.
- `requireJsonContentType()` (`Backend/src/middleware/validateRequest.js`): rejects missing or non-`application/json` `Content-Type` with HTTP `415` prior to body parsing.

---

## 7. Registration Middleware Execution Order (`POST /api/auth/register`)

1. `helmet()` and `cors(...)` (`app.js`)
2. `registrationRateLimiter` (`app.post('/api/auth/register', ...)` in `app.js`)
3. `requireJsonContentType()` (`app.post('/api/auth/register', ...)` in `app.js`)
4. `createScopedBodyParser(express.json({ limit: '100kb' }), 'json')` and `urlencoded` (`app.js`)
5. `validateRequest(registrationSchema, REGISTRATION_VALIDATION_POLICY)` (`auth.routes.js`)
6. `registerHandler` (`registration.controller.js`)
7. `registerOrganization` (`registration.service.js`)
8. Atomic PostgreSQL transaction (`User`, `Organization`, `OWNER`/`ACTIVE` `Membership`)
9. Safe HTTP `201` projected JSON response (or centralized `errorHandler`)

---

## 8. Exact HTTP Response Contracts

### Rate Limit Exceeded (`429 Too Many Requests` + `Retry-After`, `RateLimit`, `RateLimit-Policy`)
```json
{"success":false,"code":"RATE_LIMIT_EXCEEDED","message":"Too many requests. Please try again later."}
```
### Registration Unsupported Content-Type (`415 Unsupported Media Type`)
```json
{"success":false,"code":"UNSUPPORTED_MEDIA_TYPE","message":"Content-Type must be application/json."}
```
### Unsupported Body-Parser Charset or Content-Encoding (`415 Unsupported Media Type`)
```json
{"success":false,"code":"UNSUPPORTED_MEDIA_TYPE","message":"Unsupported request content encoding or charset"}
```
### Malformed JSON (`400 Bad Request`)
```json
{"success":false,"message":"Malformed JSON payload in request body"}
```
### Oversized Body (`413 Payload Too Large`)
```json
{"success":false,"code":"PAYLOAD_TOO_LARGE","message":"Request payload exceeds size limit"}
```
### Validation Failure (`400 Bad Request`)
```json
{"success":false,"code":"VALIDATION_ERROR","message":"Please check your registration details.","errors":[{"field":"email","message":"Please provide a valid email address."}]}
```
### Registration Conflict (`409 Conflict`)
```json
{"success":false,"code":"REGISTRATION_CONFLICT","message":"Unable to complete registration."}
```
### Registration Success (`201 Created`)
```json
{"success":true,"message":"Registration successful.","data":{"user":{"id":"uuid","fullName":"Alice Johnson","email":"alice@technova.example","emailVerified":false},"organization":{"id":"uuid","name":"TechNova Solutions","slug":"technova-solutions"},"membership":{"role":"OWNER","status":"ACTIVE"},"nextAction":"VERIFY_EMAIL"}}
```
### Sanitized Store / Internal Failure (`500 Internal Server Error`)
```json
{"success":false,"code":"INTERNAL_SERVER_ERROR","message":"An unexpected internal error occurred"}
```

---

## 9. Complete Source of Newly Created and Modified Production Files

### 1. Backend/src/config/rateLimit.config.js
- **Lines:** `21` | **SHA-256:** `1737a9f949b92bc24ed04b5ab9c579fa619ba5231113394bddd8106d8e1ccfc8`

```javascript
/**
 * Standard static public error payload returned when any OpsFlow rate limit is exceeded.
 */
export const RATE_LIMIT_ERROR_RESPONSE = Object.freeze({
  success: false,
  code: 'RATE_LIMIT_EXCEEDED',
  message: 'Too many requests. Please try again later.',
});

/**
 * Authoritative fixed-window rate-limit policy for public organization registration:
 * POST /api/auth/register — 5 requests per 15 minutes (900000 ms) per trusted client IP.
 */
export const REGISTRATION_RATE_LIMIT = Object.freeze({
  name: 'auth-registration',
  windowMs: 15 * 60 * 1000, // 900000 ms
  limit: 5,
  ipv6Subnet: 56,
  standardHeaders: 'draft-7',
  message: RATE_LIMIT_ERROR_RESPONSE,
});
```

### 2. Backend/src/middleware/rateLimiter.js
- **Lines:** `319` | **SHA-256:** `0b50b4bc4649aeb368f55bd92f9006888517552ed5a8cc971db4826f9dfcd799`

```javascript
import { rateLimit, MemoryStore, ipKeyGenerator } from 'express-rate-limit';
import {
  RATE_LIMIT_ERROR_RESPONSE,
  REGISTRATION_RATE_LIMIT,
} from '../config/rateLimit.config.js';
import { sanitizeDatabaseErrorMessage } from '../config/database.js';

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

const ALLOWED_FACTORY_OPTIONS = new Set(['store', 'logger']);

function isPlainObject(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Validates a feature rate-limit policy fail-fast before creating middleware.
 *
 * @param {unknown} policy
 * @returns {{
 *   name: string,
 *   windowMs: number,
 *   limit: number,
 *   ipv6Subnet: number | false,
 *   standardHeaders: 'draft-6' | 'draft-7' | 'draft-8',
 *   message: { success: false, code: string, message: string }
 * }}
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
 * sensitive request properties, tokens, headers, bodies, and raw error strings.
 *
 * @param {{ error: Function, warn: Function }} [targetLogger]
 */
function createSafeRateLimitLogger(targetLogger = console) {
  return {
    error(err, message) {
      let code = 'RATE_LIMIT_INTERNAL';
      try {
        if (err && typeof err === 'object' && typeof err.code === 'string') {
          code = err.code;
        }
      } catch (_ignore) {
        code = 'RATE_LIMIT_INTERNAL';
      }
      const safeDetail = typeof message === 'string' && message.length > 0 ? message : sanitizeDatabaseErrorMessage(err);
      targetLogger.error(`[RateLimiter] ${code}: ${safeDetail}`);
    },
    warn(err, message) {
      let code = 'RATE_LIMIT_WARN';
      try {
        if (err && typeof err === 'object' && typeof err.code === 'string') {
          code = err.code;
        }
      } catch (_ignore) {
        code = 'RATE_LIMIT_WARN';
      }
      const safeDetail = typeof message === 'string' && message.length > 0 ? message : 'Rate limiter configuration notice';
      targetLogger.warn(`[RateLimiter] ${code}: ${safeDetail}`);
    },
  };
}

/**
 * Reusable fixed-window Express rate limiter factory backed by `express-rate-limit`.
 *
 * Locked security invariants:
 * - Fixed-window tracking with isolated MemoryStore by default (or injected Store).
 * - Uses express-rate-limit's `ipKeyGenerator` with IPv6 subnet normalization and policy-name prefixing
 *   so feature counters remain isolated even across shared stores.
 * - Counts both successful and unsuccessful requests (`skipFailedRequests: false`, `skipSuccessfulRequests: false`).
 * - Enables standard rate-limit headers (`draft-7` default) and disables legacy `X-RateLimit-*` headers.
 * - Fails closed on store errors (`passOnStoreError: false`), forwarding sanitized errors to Express `errorHandler`.
 *
 * @param {Object} policy - Validated rate-limit policy object (e.g. `REGISTRATION_RATE_LIMIT`)
 * @param {Object} [options] - Optional controlled dependency injection (`{ store, logger }`)
 * @returns {import('express-rate-limit').RateLimitRequestHandler & { shutdown: () => void }}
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
      // Rely strictly on Express trusted `req.ip` (never arbitrary forwarded headers when trust proxy is off)
      // and express-rate-limit's built-in `ipKeyGenerator` for IPv4/IPv6 normalization.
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

  /**
   * Releases any background cleanup timers owned by the limiter's store.
   */
  limiter.shutdown = () => {
    if (typeof store.shutdown === 'function') {
      store.shutdown();
    }
  };

  return limiter;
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

### 3. Backend/src/app.js
- **Lines:** `90` | **SHA-256:** `39cc517ef40ab4724475d3841057b27459d8810d8b39956379b6f5cbbe088b92`

```javascript
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { env } from './config/env.js';
import healthRoutes from './routes/health.routes.js';
import authRoutes from './routes/auth.routes.js';
import { notFoundHandler } from './middleware/notFound.js';
import { createScopedBodyParser, errorHandler } from './middleware/errorHandler.js';
import { createRegistrationRateLimiter } from './middleware/rateLimiter.js';
import { requireJsonContentType } from './middleware/validateRequest.js';

/**
 * Express application factory.
 * Supports optional router and registration rate limiter injection for isolated tests
 * while preserving canonical defaults (`trust proxy` disabled, 100 KB parsers, and
 * `REGISTRATION_RATE_LIMIT` on POST /api/auth/register).
 *
 * Execution order for POST /api/auth/register:
 * 1. Helmet security headers and CORS
 * 2. Registration rate limiter (before body parsing, hashing, or DB work)
 * 3. Registration JSON content-type enforcement (before body parsing)
 * 4. Scoped JSON and URL-encoded body parsers (100 KB limit)
 * 5. Auth router -> validateRequest -> registerController -> registerOrganization -> PostgreSQL
 *
 * @param {Object} [options]
 * @param {import('express').Router} [options.authRouter]
 * @param {import('express').RequestHandler} [options.registrationRateLimiter]
 * @returns {import('express').Express}
 */
export function createApp(options = {}) {
  const app = express();

  // Keep proxy trust explicitly disabled for current local deployment
  app.set('trust proxy', false);

  const registrationRateLimiter =
    options.registrationRateLimiter || createRegistrationRateLimiter();
  app.locals.registrationRateLimiter = registrationRateLimiter;

  // 1. Helmet security headers
  app.use(helmet());

  // 2. Explicit CORS origin configuration
  // Allows only configured frontend origin and avoids wildcard '*' with credentials
  const allowedOrigins = [env.FRONTEND_URL];

  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow requests with no origin (e.g. server-to-server, curl, Postman)
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    })
  );

  // 3. Registration-only pre-parser guards (rate limit -> JSON content-type)
  // Matches the exact route variants accepted by authRouter POST /register
  app.post('/api/auth/register', registrationRateLimiter, requireJsonContentType());

  // 4. Scoped JSON body parser with strict 100kb size limit
  app.use(createScopedBodyParser(express.json({ limit: '100kb' }), 'json'));

  // 5. Scoped URL-encoded body parser with strict 100kb size limit (preserved for unrelated routes)
  app.use(
    createScopedBodyParser(express.urlencoded({ extended: true, limit: '100kb' }), 'urlencoded')
  );

  // 6. API Routes
  app.use('/api', healthRoutes);
  app.use('/api/auth', options.authRouter || authRoutes);

  // 7. 404 Catch-All Handler
  app.use(notFoundHandler);

  // 8. Centralized Error Handler
  app.use(errorHandler);

  return app;
}

const app = createApp();

export default app;
```

### 4. Backend/src/middleware/validateRequest.js
- **Lines:** `461` | **SHA-256:** `7afd2e4ae65582a78b6db298f467cafecb5bff44f93fbda7a64f196470d7a39a`

```javascript
const DEFAULT_SUMMARY_MESSAGE = 'Please check your submitted details.';
const DEFAULT_ROOT_TYPE_MESSAGE = 'Request body must be a valid JSON object.';
const DEFAULT_UNRECOGNIZED_KEYS_MESSAGE = 'Unexpected fields are not allowed.';
const DEFAULT_ROOT_GENERIC_MESSAGE = 'Invalid request payload.';
const DEFAULT_FIELD_GENERIC_MESSAGE = 'Invalid field value.';

const SAFE_DEFAULT_ROOT_MESSAGES = Object.freeze([
  DEFAULT_ROOT_TYPE_MESSAGE,
  DEFAULT_UNRECOGNIZED_KEYS_MESSAGE,
  DEFAULT_ROOT_GENERIC_MESSAGE,
]);

/**
 * Tracks validation policies genuinely constructed via `createValidationPolicy`
 * and stores immutable public error snapshots keyed by `RequestValidationError` instance.
 */
const registeredValidationPolicies = new WeakSet();
const policyLookups = new WeakMap();
const publicValidationPayloads = new WeakMap();

/**
 * Normalizes a non-empty summary string or returns the safe default summary.
 *
 * @param {unknown} value
 * @returns {string}
 */
function normalizeStaticString(value, fallback) {
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

/**
 * Creates a frozen, internally registered feature validation policy defining:
 * - Approved public summary message
 * - Exact public field allowlist (no regex authorization)
 * - Exact approved static error messages per field and for root `body`
 *
 * @param {Object} config
 * @param {string} [config.summaryMessage]
 * @param {Iterable<string>} [config.allowedFields]
 * @param {Record<string, Iterable<string>>} [config.allowedFieldMessages]
 * @param {Iterable<string>} [config.allowedRootMessages]
 * @returns {Object} Immutable registered validation policy
 */
export function createValidationPolicy(config = {}) {
  const safeConfig = config && typeof config === 'object' ? config : {};

  const summaryMessage = normalizeStaticString(
    safeConfig.summaryMessage,
    DEFAULT_SUMMARY_MESSAGE
  );

  const allowedFieldsList = [];
  const allowedFieldsSet = new Set();
  if (safeConfig.allowedFields && typeof safeConfig.allowedFields[Symbol.iterator] === 'function') {
    for (const field of safeConfig.allowedFields) {
      if (typeof field === 'string' && field.length > 0 && field !== 'body' && !allowedFieldsSet.has(field)) {
        allowedFieldsSet.add(field);
        allowedFieldsList.push(field);
      }
    }
  }

  const allowedFieldMessagesMap = new Map();
  const rawFieldMessages =
    safeConfig.allowedFieldMessages && typeof safeConfig.allowedFieldMessages === 'object'
      ? safeConfig.allowedFieldMessages
      : {};

  for (const field of allowedFieldsList) {
    const entries = rawFieldMessages[field];
    const messageSet = new Set([DEFAULT_FIELD_GENERIC_MESSAGE]);
    if (entries && typeof entries[Symbol.iterator] === 'function') {
      for (const msg of entries) {
        if (typeof msg === 'string' && msg.length > 0) {
          messageSet.add(msg);
        }
      }
    }
    allowedFieldMessagesMap.set(field, messageSet);
  }

  const allowedRootMessagesSet = new Set(SAFE_DEFAULT_ROOT_MESSAGES);
  if (
    safeConfig.allowedRootMessages &&
    typeof safeConfig.allowedRootMessages[Symbol.iterator] === 'function'
  ) {
    for (const msg of safeConfig.allowedRootMessages) {
      if (typeof msg === 'string' && msg.length > 0) {
        allowedRootMessagesSet.add(msg);
      }
    }
  }

  const frozenAllowedFields = Object.freeze(allowedFieldsList);
  const frozenFieldMessagesObj = {};
  for (const [field, msgSet] of allowedFieldMessagesMap.entries()) {
    frozenFieldMessagesObj[field] = Object.freeze(Array.from(msgSet));
  }

  const policy = Object.freeze({
    summaryMessage,
    allowedFields: frozenAllowedFields,
    allowedFieldMessages: Object.freeze(frozenFieldMessagesObj),
    allowedRootMessages: Object.freeze(Array.from(allowedRootMessagesSet)),
  });

  registeredValidationPolicies.add(policy);
  policyLookups.set(policy, {
    summaryMessage,
    allowedFieldsSet,
    allowedFieldMessagesMap,
    allowedRootMessagesSet,
  });

  return policy;
}

export const DEFAULT_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: DEFAULT_SUMMARY_MESSAGE,
  allowedFields: [],
  allowedFieldMessages: {},
  allowedRootMessages: SAFE_DEFAULT_ROOT_MESSAGES,
});

/**
 * Resolves a trusted policy lookup structure; any unrecognized/untrusted object
 * falls back strictly to `DEFAULT_VALIDATION_POLICY`.
 *
 * @param {unknown} candidatePolicy
 */
function resolveTrustedPolicyLookup(candidatePolicy) {
  if (
    candidatePolicy &&
    typeof candidatePolicy === 'object' &&
    registeredValidationPolicies.has(candidatePolicy)
  ) {
    return policyLookups.get(candidatePolicy);
  }
  return policyLookups.get(DEFAULT_VALIDATION_POLICY);
}

/**
 * Sanitizes and deduplicates `{ field, message }` entries strictly against a trusted policy.
 * Never echoes unapproved fields, dynamic paths, extra properties, or arbitrary messages.
 *
 * @param {Array<Object>} rawEntries
 * @param {ReturnType<typeof resolveTrustedPolicyLookup>} policyLookup
 * @returns {ReadonlyArray<Readonly<{ field: string, message: string }>>}
 */
function buildControlledErrorEntries(rawEntries, policyLookup) {
  const source = Array.isArray(rawEntries) ? rawEntries : [];
  const deduplicated = [];
  const seen = new Set();

  for (const entry of source) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }

    const candidateField = entry.field;
    const isApprovedField =
      typeof candidateField === 'string' && policyLookup.allowedFieldsSet.has(candidateField);

    const field = isApprovedField ? candidateField : 'body';
    const rawMessage = entry.message;

    let safeMessage;
    if (field === 'body') {
      safeMessage =
        typeof rawMessage === 'string' && policyLookup.allowedRootMessagesSet.has(rawMessage)
          ? rawMessage
          : DEFAULT_ROOT_GENERIC_MESSAGE;
    } else {
      const approvedMessages = policyLookup.allowedFieldMessagesMap.get(field);
      safeMessage =
        typeof rawMessage === 'string' && approvedMessages?.has(rawMessage)
          ? rawMessage
          : DEFAULT_FIELD_GENERIC_MESSAGE;
    }

    const dedupeKey = `${field}\u0000${safeMessage}`;
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      deduplicated.push(Object.freeze({ field, message: safeMessage }));
    }
  }

  if (deduplicated.length === 0) {
    deduplicated.push(
      Object.freeze({
        field: 'body',
        message: DEFAULT_ROOT_GENERIC_MESSAGE,
      })
    );
  }

  return Object.freeze(deduplicated);
}

/**
 * Converts a Zod issue into an approved `{ field, message }` entry using ONLY
 * an exact public field allowlist and exact static message allowlist.
 *
 * @param {Object} issue
 * @param {ReturnType<typeof resolveTrustedPolicyLookup>} policyLookup
 * @returns {{ field: string, message: string }}
 */
function mapZodIssueWithPolicy(issue, policyLookup) {
  if (!issue || typeof issue !== 'object') {
    return {
      field: 'body',
      message: DEFAULT_ROOT_GENERIC_MESSAGE,
    };
  }

  // Never reflect unrecognized key names (including __proto__, constructor, prototype, or attacker keys)
  if (issue.code === 'unrecognized_keys') {
    return {
      field: 'body',
      message: DEFAULT_UNRECOGNIZED_KEYS_MESSAGE,
    };
  }

  const path = Array.isArray(issue.path) ? issue.path : [];

  if (path.length === 0) {
    if (issue.code === 'invalid_type') {
      return {
        field: 'body',
        message: DEFAULT_ROOT_TYPE_MESSAGE,
      };
    }

    const rootMessage =
      typeof issue.message === 'string' && policyLookup.allowedRootMessagesSet.has(issue.message)
        ? issue.message
        : DEFAULT_ROOT_GENERIC_MESSAGE;

    return {
      field: 'body',
      message: rootMessage,
    };
  }

  // Authorize ONLY exact single-segment allowlisted public fields (no regex matching)
  const isApprovedSingleField =
    path.length === 1 &&
    typeof path[0] === 'string' &&
    policyLookup.allowedFieldsSet.has(path[0]);

  if (!isApprovedSingleField) {
    return {
      field: 'body',
      message: DEFAULT_ROOT_GENERIC_MESSAGE,
    };
  }

  const field = path[0];
  const approvedFieldMessages = policyLookup.allowedFieldMessagesMap.get(field);
  const safeMessage =
    typeof issue.message === 'string' && approvedFieldMessages?.has(issue.message)
      ? issue.message
      : DEFAULT_FIELD_GENERIC_MESSAGE;

  return { field, message: safeMessage };
}

/**
 * Sanitized error thrown by `validateRequest` middleware when request body
 * schema validation fails. Stores an immutable, allowlist-filtered public payload.
 */
export class RequestValidationError extends Error {
  /**
   * @param {string} [message] - Approved summary validation error message
   * @param {Array<{ field: string, message: string }>} [errors] - Candidate field-level error list
   * @param {Object} [policy] - Trusted policy returned by `createValidationPolicy`
   */
  constructor(message, errors = [], policy = DEFAULT_VALIDATION_POLICY) {
    const policyLookup = resolveTrustedPolicyLookup(policy);
    const safeSummary =
      typeof message === 'string' && message === policyLookup.summaryMessage
        ? message
        : policyLookup.summaryMessage;

    super(safeSummary);

    const controlledErrors = buildControlledErrorEntries(errors, policyLookup);
    const frozenPayload = Object.freeze({
      success: false,
      code: 'VALIDATION_ERROR',
      message: safeSummary,
      errors: controlledErrors,
    });

    this.name = 'RequestValidationError';

    Object.defineProperty(this, 'message', {
      value: safeSummary,
      writable: false,
      configurable: false,
      enumerable: false,
    });
    Object.defineProperty(this, 'code', {
      value: 'VALIDATION_ERROR',
      writable: false,
      configurable: false,
      enumerable: true,
    });
    Object.defineProperty(this, 'statusCode', {
      value: 400,
      writable: false,
      configurable: false,
      enumerable: true,
    });
    Object.defineProperty(this, 'errors', {
      value: controlledErrors,
      writable: false,
      configurable: false,
      enumerable: true,
    });

    publicValidationPayloads.set(this, frozenPayload);
  }
}

/**
 * Returns a fresh frozen public error response for a `RequestValidationError` instance
 * using the unforgeable WeakMap snapshot created at construction time.
 *
 * @param {unknown} err
 * @returns {Readonly<{ success: false, code: 'VALIDATION_ERROR', message: string, errors: ReadonlyArray<Readonly<{ field: string, message: string }>> }>}
 */
export function getPublicValidationErrorPayload(err) {
  const cached = err instanceof RequestValidationError ? publicValidationPayloads.get(err) : null;
  if (cached) {
    return Object.freeze({
      success: false,
      code: 'VALIDATION_ERROR',
      message: cached.message,
      errors: Object.freeze(cached.errors.map((entry) => Object.freeze({ field: entry.field, message: entry.message }))),
    });
  }

  return Object.freeze({
    success: false,
    code: 'VALIDATION_ERROR',
    message: DEFAULT_SUMMARY_MESSAGE,
    errors: Object.freeze([
      Object.freeze({
        field: 'body',
        message: DEFAULT_ROOT_GENERIC_MESSAGE,
      }),
    ]),
  });
}

/**
 * Resolves options passed to `validateRequest(schema, options)`.
 * Accepts either a registered policy directly, `{ policy }`, or explicit policy fields
 * (`summaryMessage`/`message`, `allowedFields`, `allowedFieldMessages`, `allowedRootMessages`).
 *
 * @param {Object} options
 */
function resolveMiddlewarePolicy(options) {
  if (!options || typeof options !== 'object') {
    return DEFAULT_VALIDATION_POLICY;
  }

  if (registeredValidationPolicies.has(options)) {
    return options;
  }

  if (options.policy && registeredValidationPolicies.has(options.policy)) {
    return options.policy;
  }

  const hasCustomPolicyFields =
    options.allowedFields !== undefined ||
    options.allowedFieldMessages !== undefined ||
    options.allowedRootMessages !== undefined ||
    options.summaryMessage !== undefined ||
    options.message !== undefined;

  if (!hasCustomPolicyFields) {
    return DEFAULT_VALIDATION_POLICY;
  }

  return createValidationPolicy({
    summaryMessage: options.summaryMessage ?? options.message,
    allowedFields: options.allowedFields,
    allowedFieldMessages: options.allowedFieldMessages,
    allowedRootMessages: options.allowedRootMessages,
  });
}

/**
 * Reusable Express middleware factory validating `req.body` against a Zod-compatible schema.
 * Populates `req.validatedBody` on success and forwards sanitized `RequestValidationError`
 * (or internal error on unexpected validator faults) to Express error handling.
 *
 * @param {{ safeParse: Function }} schema - Zod schema exposing `safeParse`
 * @param {Object} [options] - Registered policy object or explicit policy configuration
 * @returns {import('express').RequestHandler}
 */
export function validateRequest(schema, options = {}) {
  const policy = resolveMiddlewarePolicy(options);
  const policyLookup = resolveTrustedPolicyLookup(policy);

  return function validateRequestMiddleware(req, _res, next) {
    if (!schema || typeof schema.safeParse !== 'function') {
      return next(new Error('Invalid validation schema configuration'));
    }

    let parseResult;
    try {
      parseResult = schema.safeParse(req?.body);
    } catch (_err) {
      return next(new Error('Unexpected error during request validation'));
    }

    if (!parseResult || parseResult.success !== true) {
      const rawIssues = Array.isArray(parseResult?.error?.issues)
        ? parseResult.error.issues
        : [];

      const mappedIssues = rawIssues.map((issue) => mapZodIssueWithPolicy(issue, policyLookup));

      return next(
        new RequestValidationError(policyLookup.summaryMessage, mappedIssues, policy)
      );
    }

    req.validatedBody = parseResult.data;
    return next();
  };
}

/**
 * Middleware enforcing `Content-Type: application/json` (supporting charset parameters
 * such as `application/json; charset=utf-8`). Rejects missing or unsupported media types
 * with HTTP 415 before body parsing occurs.
 *
 * @returns {import('express').RequestHandler}
 */
export function requireJsonContentType() {
  return function requireJsonContentTypeMiddleware(req, res, next) {
    const rawContentType = req?.headers?.['content-type'];
    const hasContentType =
      typeof rawContentType === 'string' && rawContentType.trim().length > 0;

    if (!hasContentType || req.is('application/json') !== 'application/json') {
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

### 5. Backend/src/middleware/errorHandler.js
- **Lines:** `278` | **SHA-256:** `7b1507db0ad614e53b5691e419700b098d6f2bc7a6561e8fa6134a4c4afa2b51`

```javascript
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

  return function opsFlowErrorHandler(err, req, res, _next) {
    const parserKind =
      err && typeof err === 'object' ? trustedBodyParserErrors.get(err) : undefined;

    // 1. Handle genuine errors emitted by configured body parsers ONLY
    if (parserKind) {
      const errStatus = safeGetProp(err, 'status');
      const errType = safeGetProp(err, 'type');

      if (err instanceof SyntaxError && errStatus === 400 && safeHasOwnOrProtoProp(err, 'body')) {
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
    if (err instanceof RequestValidationError) {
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
    if (err instanceof RegistrationError) {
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
    if (err instanceof Prisma.PrismaClientInitializationError) {
      return res.status(503).json({
        success: false,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database service unavailable',
      });
    }

    if (err instanceof Prisma.PrismaClientKnownRequestError && safeGetProp(err, 'code') === 'P2002') {
      return res.status(409).json({
        success: false,
        code: 'CONFLICT',
        message: 'A resource with this identifier already exists',
      });
    }

    if (err instanceof Prisma.PrismaClientKnownRequestError && safeGetProp(err, 'code') === 'P2025') {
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
```

### 6. Backend/src/config/database.js
- **Lines:** `443` | **SHA-256:** `7a42a937a268ab26f172bd0b21014850661567a9d3b0752c60407ea07ff775f3`

```javascript
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { env } from './env.js';

const { Pool } = pg;

/**
 * PostgreSQL Connection Pool Configuration
 *
 * Timeout Specifications & Distinction:
 * 1. connectionTimeoutMillis (5000ms): Connection acquisition timeout.
 *    Binds the maximum time waiting in queue to acquire an idle client from the pool.
 * 2. statement_timeout (10000ms): Statement execution timeout.
 *    Configured on PostgreSQL engine via pg.Pool options. Aborts any SQL query exceeding
 *    10 seconds with SQLSTATE 57014 (query_canceled).
 * 3. HTTP Readiness Response Deadline (3000ms): Application response deadline.
 *    Binds the HTTP response time of GET /api/ready to 3000ms to satisfy probe requirements.
 *
 * Limitation Note: statement_timeout applies only to active SQL execution inside PostgreSQL.
 * It does not handle every network failure (e.g. half-open TCP connections or OS socket stalls).
 */
export const POOL_CONFIG = {
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
  statement_timeout: 10000, // 10000ms (10 seconds) statement execution timeout
};

let poolInstance = null;
let adapterInstance = null;
let prismaInstance = null;

// Lifecycle states: separate draining (HTTP shutdown) from disconnected (DB shutdown)
let draining = false;
let disconnected = false;

// Single-flight in-flight promise references
let inFlightQueryPromise = null;
let inFlightDisconnectPromise = null;

function safeReadStringProp(obj, prop) {
  try {
    const val = obj[prop];
    return typeof val === 'string' ? val : '';
  } catch (_err) {
    return '';
  }
}

function safeReadCodeProp(obj) {
  try {
    const val = obj.code;
    if (typeof val === 'string' || typeof val === 'number') {
      return String(val);
    }
    return '';
  } catch (_err) {
    return '';
  }
}

function safeReadToString(obj) {
  try {
    if (typeof obj.toString !== 'function') {
      return '';
    }
    const str = obj.toString();
    return typeof str === 'string' && str !== '[object Object]' ? str : '';
  } catch (_err) {
    return '';
  }
}

/**
 * Sanitizes database error messages and exceptions using an allowlist approach.
 * Returns safe diagnostic classifications for known errors and a safe generic
 * fallback for all unknown errors, ensuring no credentials, URLs, or table data leak.
 * Resilient against null-prototype objects, throwing getters, and malformed error shapes.
 */
export function sanitizeDatabaseErrorMessage(err) {
  if (!err) return 'Unknown database error';

  let raw = '';
  let code = '';

  if (typeof err === 'string') {
    raw = err;
  } else if (typeof err === 'object') {
    raw = safeReadStringProp(err, 'message') || safeReadToString(err);
    code = safeReadCodeProp(err);
  }

  const lower = raw.toLowerCase();

  // Allowlisted error classifications based on known error codes and standard error patterns
  if (code === '57014' || lower.includes('statement timeout') || lower.includes('57014')) {
    return 'Database statement execution timed out';
  }
  if (lower.includes('authentication failed') || lower.includes('password authentication')) {
    return 'Database authentication failed';
  }
  if (code === 'ECONNREFUSED' || lower.includes('connection refused') || lower.includes('econnrefused')) {
    return 'Database connection refused';
  }
  if (code === 'ETIMEDOUT' || lower.includes('connection timed out') || lower.includes('connect etimedout')) {
    return 'Database connection timed out';
  }
  if (lower.includes('timeout exceeded when fetching a client')) {
    return 'Database connection pool acquisition timed out';
  }
  if (code === 'P2002' || lower.includes('unique constraint')) {
    return 'A resource with this identifier already exists';
  }
  if (code === 'P2025' || lower.includes('record to update not found')) {
    return 'Requested resource not found';
  }
  if (code === 'EADDRINUSE' || lower.includes('eaddrinuse')) {
    return 'Port address already in use';
  }
  if (lower.includes('database is disconnected') || lower.includes('application is draining') || lower.includes('shutting down')) {
    return 'Cannot acquire database client: application is shutting down';
  }
  if (lower.includes('called end on pool more than once')) {
    return 'Database pool already closed';
  }
  if (lower.includes('database verification timed out')) {
    return 'Database connection verification timed out';
  }
  if (lower.includes('database cleanup failed')) {
    return 'Database cleanup failed';
  }

  // Safe generic fallback for ANY unknown error: strictly suppresses all un-allowlisted strings
  return 'Database operation failed';
}

// Query runner strategy using safe tagged template literal $queryRaw
// Allows dependency injection in isolated unit tests
let queryRunner = async (client) => client.$queryRaw`SELECT 1`;
let disconnectHook = null;

/**
 * Injects a custom query runner function for testing database failure scenarios without a live DB.
 */
export function setDatabaseQueryRunner(fn) {
  queryRunner = fn;
}

/**
 * Injects a custom disconnect hook for testing database disconnect failures without a live DB.
 */
export function setDatabaseDisconnectHook(fn) {
  disconnectHook = fn;
}

/**
 * Resets the query runner function to standard tagged template $queryRaw query,
 * resets the disconnect hook, and clears any active in-flight promises between tests.
 */
export function resetDatabaseQueryRunner() {
  queryRunner = async (client) => client.$queryRaw`SELECT 1`;
  disconnectHook = null;
  inFlightQueryPromise = null;
  inFlightDisconnectPromise = null;
}

/**
 * Returns the singleton PostgreSQL connection pool instance.
 * Allows existing instances during request draining, but blocks new creation when draining or disconnected.
 */
export function getPool() {
  if (disconnected) {
    throw new Error('Cannot acquire database pool: database is disconnected');
  }
  if (draining && !poolInstance) {
    throw new Error('Cannot create new database pool: application is draining');
  }

  if (!poolInstance) {
    poolInstance = new Pool({
      connectionString: env.DATABASE_URL,
      ...POOL_CONFIG,
    });

    poolInstance.on('error', (err) => {
      // Prevent unhandled pool errors from terminating the process unexpectedly
      console.error('[Database Pool] Unexpected error on idle client:', sanitizeDatabaseErrorMessage(err));
    });
  }
  return poolInstance;
}

/**
 * Returns the singleton PrismaClient instance configured with PrismaPg adapter.
 * Allows existing instance during request draining, but blocks new creation when draining or disconnected.
 */
export function getPrismaClient() {
  if (disconnected) {
    throw new Error('Cannot acquire database client: database is disconnected');
  }
  if (draining && !prismaInstance) {
    throw new Error('Cannot create new database client: application is draining');
  }

  if (!prismaInstance) {
    const pool = getPool();
    adapterInstance = new PrismaPg(pool);

    // Event-based logging ensures Prisma warnings and errors are sanitized before output
    prismaInstance = new PrismaClient({
      adapter: adapterInstance,
      log: [
        { level: 'warn', emit: 'event' },
        { level: 'error', emit: 'event' },
      ],
    });

    prismaInstance.$on('warn', (e) => {
      console.warn('[Database] Warning:', sanitizeDatabaseErrorMessage(e.message));
    });

    prismaInstance.$on('error', (e) => {
      console.error('[Database] Error:', sanitizeDatabaseErrorMessage(e.message));
    });
  }
  return prismaInstance;
}

/**
 * Reusable Prisma Client proxy.
 * Lazily initializes the client upon first property access so importing the module
 * does not trigger unprompted database connections.
 */
export const prisma = new Proxy(
  {},
  {
    get(_target, prop) {
      const client = getPrismaClient();
      const value = client[prop];
      if (typeof value === 'function') {
        return value.bind(client);
      }
      return value;
    },
  }
);

/**
 * Verifies live database connectivity using a lightweight query.
 * Throws a sanitized error if the database is unreachable.
 */
export async function connectDatabase() {
  const client = getPrismaClient();
  try {
    await queryRunner(client);
  } catch (err) {
    throw new Error(`Database connection verification failed: ${sanitizeDatabaseErrorMessage(err)}`);
  }
}

/**
 * Time-bounded database readiness check for /api/ready.
 *
 * Concurrency & Timeout Strategy:
 * 1. Single-Flight Execution: Concurrent calls share one underlying in-flight query promise.
 * 2. Response Deadline: Each caller enforces a 3000ms response deadline.
 * 3. Timer Cleanup: Caller timeout timers are always cleared when checks complete.
 * 4. Query Retention: The in-flight query reference is NOT released merely because an HTTP
 *    deadline expired. It remains active until the underlying query settles (resolves or rejects),
 *    preventing slow queries from accumulating indefinitely and exhausting pool connections.
 * 5. Cancellation Limitation Note: Promise.race does NOT cancel a database query. It only
 *    abandons the awaiting promise in JavaScript. PostgreSQL statement cancellation requires
 *    server-side statement_timeout (configured in POOL_CONFIG) or pg cancellation packets.
 * 6. Shutdown Safety: Immediately returns false if draining or disconnected, and rechecks
 *    status before returning true.
 * 7. Synchronous Failure Guard: Synchronously thrown errors immediately clear inFlightQueryPromise
 *    and return false without leaving stale promises.
 */
export async function checkDatabaseReadiness() {
  if (draining || disconnected) {
    return false;
  }

  // Reuse existing in-flight check or create a new one safely
  if (!inFlightQueryPromise) {
    let p = null;
    p = (async () => {
      try {
        const client = getPrismaClient();
        await queryRunner(client);
        return true;
      } catch (_err) {
        return false;
      } finally {
        if (p && inFlightQueryPromise === p) {
          inFlightQueryPromise = null;
        }
      }
    })();

    inFlightQueryPromise = p;

    // Ensure synchronous throws also clear inFlightQueryPromise once settled
    p.finally(() => {
      if (inFlightQueryPromise === p) {
        inFlightQueryPromise = null;
      }
    });
  }

  const queryPromise = inFlightQueryPromise;
  let timeoutId = null;

  const timeoutPromise = new Promise((resolve) => {
    timeoutId = setTimeout(() => resolve(false), 3000);
  });

  try {
    const isReady = await Promise.race([queryPromise, timeoutPromise]);

    // Recheck draining/shutdown state before confirming readiness
    if (draining || disconnected) {
      return false;
    }

    return isReady;
  } catch (_err) {
    return false;
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
  }
}

/**
 * Updates application draining status (Step 1 of graceful shutdown).
 * When true, readiness probes immediately return false (503 Service Unavailable),
 * but active in-flight requests may still use the existing database client.
 */
export function setDraining(state = true) {
  draining = Boolean(state);
}

/**
 * Returns whether the application is currently draining HTTP requests.
 */
export function isDraining() {
  return draining;
}

/**
 * Updates application shutdown status.
 * Setting true marks both draining and disconnected states.
 */
export function setShuttingDown(state = true) {
  draining = Boolean(state);
  disconnected = Boolean(state);
}

/**
 * Returns whether the application is currently shutting down or draining.
 */
export function isShuttingDown() {
  return draining || disconnected;
}

/**
 * Returns whether database connections have been disconnected.
 */
export function isDisconnected() {
  return disconnected;
}

/**
 * Gracefully disconnects the Prisma Client and drains the PostgreSQL pool.
 *
 * Resource Ownership & Cleanup Guarantees:
 * 1. Single-flight cleanup: Concurrent disconnect calls share one cleanup operation.
 * 2. Order of Operations: Prisma client is disconnected first, followed by pool draining.
 * 3. Double-Close Prevention: Checks pool.ended before calling pool.end().
 * 4. Client Lifecycle: Once disconnected begins, all client access is blocked.
 * 5. Error Propagation: Cleanup failures are surfaced rather than silently swallowed.
 */
export async function disconnectDatabase() {
  disconnected = true;

  if (inFlightDisconnectPromise) {
    return inFlightDisconnectPromise;
  }

  if (!prismaInstance && !poolInstance && !disconnectHook) {
    return;
  }

  inFlightDisconnectPromise = (async () => {
    const errors = [];
    const clientToDisconnect = prismaInstance;
    const poolToClose = poolInstance;

    // Reset module references immediately to prevent any further operations
    prismaInstance = null;
    poolInstance = null;
    adapterInstance = null;

    if (disconnectHook) {
      try {
        await disconnectHook();
      } catch (err) {
        errors.push(new Error(`Disconnect hook failed: ${sanitizeDatabaseErrorMessage(err)}`));
      }
    }

    if (clientToDisconnect) {
      try {
        await clientToDisconnect.$disconnect();
      } catch (err) {
        errors.push(new Error(`Prisma disconnect failed: ${sanitizeDatabaseErrorMessage(err)}`));
      }
    }

    if (poolToClose && !poolToClose.ended) {
      try {
        await poolToClose.end();
      } catch (err) {
        errors.push(new Error(`Pool draining failed: ${sanitizeDatabaseErrorMessage(err)}`));
      }
    }

    if (errors.length > 0) {
      const combined = errors.map((e) => e.message).join('; ');
      throw new Error(`Database cleanup failed: ${combined}`);
    }
  })().finally(() => {
    inFlightDisconnectPromise = null;
  });

  return inFlightDisconnectPromise;
}

export default prisma;
```

### 7. Backend/src/controllers/registration.controller.js
- **Lines:** `121` | **SHA-256:** `c9f69a37adea8ba9d6002e236630814da57a05b0330140456054e6449f9dd810`

```javascript
import { MembershipRole, MembershipStatus } from '@prisma/client';
import {
  registerOrganization as defaultRegisterOrganization,
  RegistrationError,
  REGISTRATION_ERROR_CODES,
  REGISTRATION_NEXT_ACTIONS,
} from '../services/registration.service.js';

function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

/**
 * Explicitly projects ONLY the approved 10 public registration response fields.
 * Fails closed on null, non-object, or structurally malformed service results.
 * Never spreads service objects or forwards unexpected top-level or nested keys.
 *
 * @param {unknown} result
 * @returns {Object}
 */
function projectRegistrationResponse(result) {
  if (!result || typeof result !== 'object') {
    throw new RegistrationError(
      REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
      'Invalid registration response shape',
      500
    );
  }

  const user = result.user;
  const organization = result.organization;
  const membership = result.membership;
  const nextAction = result.nextAction;

  if (
    !user ||
    typeof user !== 'object' ||
    !organization ||
    typeof organization !== 'object' ||
    !membership ||
    typeof membership !== 'object' ||
    !isNonEmptyString(user.id) ||
    !isNonEmptyString(user.fullName) ||
    !isNonEmptyString(user.email) ||
    user.emailVerified !== false ||
    !isNonEmptyString(organization.id) ||
    !isNonEmptyString(organization.name) ||
    !isNonEmptyString(organization.slug) ||
    membership.role !== MembershipRole.OWNER ||
    membership.status !== MembershipStatus.ACTIVE ||
    nextAction !== REGISTRATION_NEXT_ACTIONS.VERIFY_EMAIL
  ) {
    throw new RegistrationError(
      REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
      'Incomplete registration response contract',
      500
    );
  }

  return {
    user: {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      emailVerified: user.emailVerified,
    },
    organization: {
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
    },
    membership: {
      role: membership.role,
      status: membership.status,
    },
    nextAction,
  };
}

/**
 * Factory creating the organization registration Express controller with dependency injection
 * for isolated controller and HTTP API testing.
 *
 * @param {Object} [dependencies]
 * @param {(registrationData: Object) => Promise<Object>} [dependencies.registerOrganizationFn]
 * @returns {import('express').RequestHandler}
 */
export function createRegistrationController(dependencies = {}) {
  const registerOrganizationFn =
    dependencies.registerOrganizationFn || defaultRegisterOrganization;

  /**
   * Handles POST /api/auth/register requests using pre-validated payload (`req.validatedBody`).
   */
  return async function registerController(req, res, next) {
    try {
      if (!req?.validatedBody || typeof req.validatedBody !== 'object') {
        return next(
          new RegistrationError(
            REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
            'Validated registration payload is missing',
            500
          )
        );
      }

      const rawResult = await registerOrganizationFn(req.validatedBody);
      const projectedData = projectRegistrationResponse(rawResult);

      return res.status(201).json({
        success: true,
        message: 'Registration successful.',
        data: projectedData,
      });
    } catch (err) {
      return next(err);
    }
  };
}

export const registerController = createRegistrationController();
```

---

## 10. Summary of New and Updated Tests

- `Backend/tests/rateLimiter.test.js` (`9` tests): Policy/options validation, override rejection, `REGISTRATION_RATE_LIMIT` values, 5-pass/6th-429 behavior, `Retry-After` + `RateLimit*` headers, absence of `X-RateLimit-*`, deterministic fake-timer window expiry, independent shared-store policy counters, IPv6 `/56` + IPv4-mapped normalization, spoofed `X-Forwarded-For`/`Forwarded` ignoring, and fail-closed `500` on store failure.
- `Backend/tests/registration.security.test.js` (`12` tests): Default `REGISTRATION_RATE_LIMIT` 5-in-900s behavior, 6th request pre-parser blocking, budget consumption across `201`, `400` validation, `400` malformed JSON, `413` oversized payload, and `415` bad content-type, case/trailing-slash/query + spoofed `X-Forwarded-For` bypass checks, `/api/health` / `404` / unrelated `urlencoded` route independence, strict JSON `Content-Type` `415` + charset/encoding `415`, and fail-closed store error `500`.
- `Backend/tests/errorHandler.test.js`: Added null-prototype + throwing getter safe-logging test and genuine `415` charset (`iso-8859-1`) / encoding (`unsupported-encoding`) + spoofed `415` test.
- `Backend/tests/registration.controller.test.js`: Added invariant tests rejecting `emailVerified: true`, non-`OWNER` role, non-`ACTIVE` status, and invalid `nextAction` with sanitized `500`.
- `Backend/tests/registration.api.test.js`: Added per-test limiter teardown and verified `application/x-www-form-urlencoded` on `/api/auth/register` returns `415`.
- `Backend/tests/integration/registration.api.integration.test.js`: Isolated test rate limiter (`limit: 50`) for multi-request functional integration suite plus `pendingScope` fallback tracking in `afterEach`.

---

## 11. Actual Test Execution Output

All commands ran cleanly after final edits (`exit code 0`):
- **Syntax checks (`node --check`):** `13 / 13` newly created and modified B4.8 JS files exited `0`.
- **Focused B4.8 security & regression tests (`rateLimiter.test.js`, `registration.security.test.js`, `errorHandler.test.js`, `registration.controller.test.js`, `registration.api.test.js`):** `5 / 5` suites, **`57 / 57` passed** (`3.217 s`).
- **Full Backend unit/API suite (`npm test`):** `16 / 16` suites, **`445 / 445` passed**, `0` failed, `0` skipped (`15.654 s`).
- **Guarded PostgreSQL integration suite (`npm run test:integration`):** `22 / 22` suites, **`149 / 149` passed**, `0` failed, `0` skipped (`36.601 s`).
- **Frontend validation suite (`Frontend`: `npm test -- --run`):** `14` suites, **`61 / 61` passed**, `0` failed, `0` skipped (`205.6314 ms`).
- **Frontend production build (`Frontend`: `npm run build`):** `vite v6.4.6` transformed `78` modules cleanly in `5.72 s` (`dist/index.html`, CSS, JS emitted cleanly).
- **Total Automated Tests Passed:** **`655`** (`445` backend unit/API + `149` PostgreSQL integration + `61` frontend), **`0` failed**.

---

## 12. Database Identity and Cleanup Evidence

Observed verbatim from `Backend/src/run-integration-tests.js`:
```text
[Lock Runner] Connection identity verified: db="opsflow_test", user="opsflow_test_app", backend_pid=3248.
[Lock Runner] Exclusive advisory lock acquired successfully. Holding continuously across all suites.
[Lock Runner] Pre-flight check passed: all application tables verified empty.
[Lock Runner] Jest exited. Verifying final database state in opsflow_test...
[Lock Runner] Post-flight check passed: all 6 application tables confirmed clean (0 rows).
[Lock Runner] Releasing exclusive session advisory lock...
[Lock Runner] Advisory lock released successfully.
[Lock Runner] Dedicated lock connection closed.
```

---

## 13. Actual Git Verification Output

Executed from `Backend` prior to creating this report:
- **HEAD:** `d9a2013 feat(auth): implement secure Argon2id password hashing` on `## feature/auth-registration...origin/feature/auth-registration`.
- **Tracked modified files (`5`):** `Backend/package.json`, `Backend/package-lock.json`, `Backend/src/app.js`, `Backend/src/config/database.js`, `Backend/src/middleware/errorHandler.js` (`413 insertions(+), 77 deletions(-)`).
- **`git diff --check`:** Exited `0` (zero whitespace errors).
- **Untracked JS whitespace check (`git ls-files --others --exclude-standard`):** `19` untracked JS files inspected (`0` trailing whitespace matches).
- **Git operations:** Zero staging, committing, pushing, merging, or branch switching performed.

---

## 14. Resolution Status of Remaining B4.7 Findings

- **Safe logging (Resolved):** `sanitizeDatabaseErrorMessage` and `errorHandler.js` now guard all property reads (`message`, `code`, `toString`, `type`, `status`, `req.method`, `req.route`) against null-prototype objects and throwing getters.
- **Registration response projection invariants (Resolved):** Controller strictly requires `emailVerified === false`, `membership.role === OWNER`, `membership.status === ACTIVE`, and `nextAction === VERIFY_EMAIL`.
- **Integration cleanup (Resolved):** Added `pendingScope` fallback capture in `afterEach` alongside pre-assertion capture and independent `disconnectDatabase()` / `disconnectTestDatabase()` error-preserving teardown.
- **HTTP 415 coverage (Resolved):** Added explicit tests for missing/wrong `Content-Type`, genuine unsupported charset/encoding parser `415`, and spoofed `415` rejection.
- **Historical 13-vs-14 syntax-check discrepancy:** In B4.7, this workspace session's `node --check` invocation included `tests/registration.service.test.js` as the 14th file alongside the `13` B4.7 JS files, whereas the exact subset in Developer A's external `13`-file terminal log remains unverified against external logs. In B4.8, `node --check` was explicitly verified across the `13` B4.8 created/modified JS files (`exit code 0`).

---

## 15. Production Limitations (Not Production-Ready)

1. In-memory rate-limit counters reset upon backend process restart.
2. In-memory counters are not shared across multiple horizontal backend instances.
3. Fixed-window limiting permits boundary bursts across adjacent 15-minute window edges.
4. Shared corporate/NAT IP addresses may experience false-positive `429` blocks under `5` requests per `15` minutes.
5. IP-based limits do not fully prevent distributed multi-IP registration abuse.
6. Per-IP rate limiting does not enforce a global Argon2id concurrency or CPU budget cap.
7. HTTP `409 REGISTRATION_CONFLICT` still permits limited account enumeration across unauthenticated registration attempts.
8. `trust proxy` is disabled for local deployment; production reverse-proxy deployments must explicitly configure proxy hop trust.
9. Distributed rate-limit storage (e.g., Redis `Store` injection) and global resource/semaphore protection require deployment-stage evaluation.
10. Rate-limit thresholds (`5 / 900s`) require calibration against real production registration traffic.
11. Pre-existing `npm audit` findings (`3 high` in `prisma`/`@prisma/config`/`effect`, `19 moderate` in `jest`/`nodemon` dev trees) remain outside B4.8 scope.

---

## 16. Blockers and Deviations

- **Blockers:** None (`express-rate-limit@8.7.5` introduced `0` vulnerabilities).
- **Deviations:** Reusable `requireJsonContentType()` middleware was placed in `Backend/src/middleware/validateRequest.js` alongside shared request guards rather than introducing an extra file outside the Section 4/14 inventory.

---

## 17. Recommended Developer B Integration Contract

- Define feature rate-limit policies cleanly in `Backend/src/config/rateLimit.config.js` (e.g., `FORGOT_PASSWORD_RATE_LIMIT`, `LOGIN_RATE_LIMIT`) using frozen `{ name, windowMs, limit, ipv6Subnet, standardHeaders, message }` objects.
- Construct per-feature limiters via `createRateLimiter(POLICY, { store })` from `Backend/src/middleware/rateLimiter.js`, mounting them in `app.js` or route chains **before** body parsing and controller/service execution.
- Reuse `requireJsonContentType()`, `createValidationPolicy(...)`, and `validateRequest(schema, policy)` from `Backend/src/middleware/validateRequest.js` for Developer B authentication/recovery/invitation routes.
