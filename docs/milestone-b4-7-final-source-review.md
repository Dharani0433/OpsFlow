# OpsFlow — B4.7 Final Corrected Source Code Review Report

## 1. Project and workspace information

- **Project:** OpsFlow
- **Developer:** Developer A
- **Workspace:** `D:\Final_Project\Ops Flow\opsFlow`
- **Branch:** `feature/auth-registration` (tracking `origin/feature/auth-registration`)
- **Committed HEAD:** `d9a2013` (`feat(auth): implement secure Argon2id password hashing`)
- **Milestone:** B4.7 — Final corrective source review
- **Confirmed Test Baseline (Developer A / Not Rerun Here):**
  - Backend unit and API tests: `422` passed
  - PostgreSQL integration tests: `149` passed
  - Frontend tests: `61` passed
  - Total passing tests: `632`

## 2. Git verification evidence

Executed read-only from `Backend` directory:

```powershell
git status --short --branch
git log -1 --oneline
git diff --stat
git diff --check
```

### Actual Terminal Output

```text
=== git status --short --branch ===
## feature/auth-registration...origin/feature/auth-registration
 M src/app.js
 M src/middleware/errorHandler.js
?? src/controllers/
?? src/middleware/validateRequest.js
?? src/routes/auth.routes.js
?? src/services/
?? src/utils/slug.js
?? src/validators/
?? tests/errorHandler.test.js
?? tests/integration/registration.api.integration.test.js
?? tests/integration/registration.service.integration.test.js
?? tests/registration.api.test.js
?? tests/registration.controller.test.js
?? tests/registration.service.test.js
?? tests/registration.validator.test.js
?? tests/slug.test.js
?? tests/validateRequest.test.js
?? ../docs/designs/
?? ../docs/milestone-b4-5-report.md
?? ../docs/milestone-b4-6-report.md
?? ../docs/milestone-b4-7-correction-report.md
?? ../docs/milestone-b4-7-report.md
?? ../docs/screenshots/
=== git log -1 --oneline ===
d9a2013 feat(auth): implement secure Argon2id password hashing
=== git diff --stat ===
warning: in the working copy of 'Backend/src/app.js', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'Backend/src/middleware/errorHandler.js', LF will be replaced by CRLF the next time Git touches it
 Backend/src/app.js                     |  85 ++++++----
 Backend/src/middleware/errorHandler.js | 273 +++++++++++++++++++++++++++------
 2 files changed, 282 insertions(+), 76 deletions(-)
=== git diff --check ===
warning: in the working copy of 'Backend/src/app.js', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'Backend/src/middleware/errorHandler.js', LF will be replaced by CRLF the next time Git touches it
```

### Tracked vs Untracked Distinction
- **Tracked modified files (`2`):** `Backend/src/app.js` and `Backend/src/middleware/errorHandler.js`. `git diff --check` exited `0` with zero whitespace errors reported.
- **Untracked files and directories (`??`):** All other B4.5 (`src/utils/slug.js`, `tests/slug.test.js`, `docs/milestone-b4-5-report.md`), B4.6 (`src/services/`, `tests/registration.service.test.js`, `tests/integration/registration.service.integration.test.js`, `docs/milestone-b4-6-report.md`), B4.7 (`src/controllers/`, `src/middleware/validateRequest.js`, `src/routes/auth.routes.js`, `src/validators/`, `tests/errorHandler.test.js`, `tests/validateRequest.test.js`, `tests/registration.validator.test.js`, `tests/registration.controller.test.js`, `tests/registration.api.test.js`, `tests/integration/registration.api.integration.test.js`, `docs/milestone-b4-7-report.md`, `docs/milestone-b4-7-correction-report.md`), and asset directories (`docs/designs/`, `docs/screenshots/`) remain untracked.

## 3. Untracked-file whitespace verification

Executed read-only from `Backend` directory:

```powershell
$untracked = git ls-files --others --exclude-standard |
    Where-Object { $_ -match '^(src|tests)/.*\.js$' }

Write-Host "Untracked JavaScript files inspected: $(@($untracked).Count)"

foreach ($file in $untracked) {
    Select-String -LiteralPath $file -Pattern '[ \t]+$'
}
```

- **Untracked JavaScript files inspected:** `15`
- **Inspected files:**
  - `Backend/src/controllers/registration.controller.js`
  - `Backend/src/middleware/validateRequest.js`
  - `Backend/src/routes/auth.routes.js`
  - `Backend/src/services/registration.service.js`
  - `Backend/src/utils/slug.js`
  - `Backend/src/validators/registration.validator.js`
  - `Backend/tests/errorHandler.test.js`
  - `Backend/tests/integration/registration.api.integration.test.js`
  - `Backend/tests/integration/registration.service.integration.test.js`
  - `Backend/tests/registration.api.test.js`
  - `Backend/tests/registration.controller.test.js`
  - `Backend/tests/registration.service.test.js`
  - `Backend/tests/registration.validator.test.js`
  - `Backend/tests/slug.test.js`
  - `Backend/tests/validateRequest.test.js`
- **Actual whitespace-check output:**

```text
Untracked JavaScript files inspected: 15
src/controllers/registration.controller.js
src/middleware/validateRequest.js
src/routes/auth.routes.js
src/services/registration.service.js
src/utils/slug.js
src/validators/registration.validator.js
tests/errorHandler.test.js
tests/integration/registration.api.integration.test.js
tests/integration/registration.service.integration.test.js
tests/registration.api.test.js
tests/registration.controller.test.js
tests/registration.service.test.js
tests/registration.validator.test.js
tests/slug.test.js
tests/validateRequest.test.js
=== Select-String matches ===
(no output — 0 matches)
```

- **Trailing whitespace detected:** `No` (zero `[ \t]+$` matches across all `15` untracked JavaScript files).

## 4. Source file inventory

| # | File Path | Line Count | Bytes | SHA-256 Checksum |
| :--- | :--- | :---: | :---: | :--- |
| 1 | `Backend/src/middleware/validateRequest.js` | 436 | 13953 | `120bdbcce6e68f906b557fb016454bb14dc34c912af585f12ae401579014822f` |
| 2 | `Backend/src/middleware/errorHandler.js` | 244 | 7984 | `332cad2a4b8b711dc345ee640721d7b662f3a83e4d23a9c46e2ee83675f89745` |
| 3 | `Backend/src/config/database.js` | 400 | 13160 | `5272804863e5b31bfe6e197f393c4510909d273ac8d3c2e3e8cd60fc7550b38c` |
| 4 | `Backend/src/app.js` | 68 | 2098 | `64fdf7dab8ec145cbfdda8fd92ff0d5491b700ef05a0b98aa3dda18370ac7a4c` |
| 5 | `Backend/tests/errorHandler.test.js` | 399 | 15277 | `c8d2ffc9fd735f7d33b923d66284971ef88dee33cc4c45fbbc95c016f138e00d` |
| 6 | `Backend/tests/validateRequest.test.js` | 298 | 11258 | `51f8372ac75238045137060b3130685bed411a3fe69df73dbffd7c57a791c2cd` |
| 7 | `Backend/src/validators/registration.validator.js` | 392 | 12963 | `21cc51ad7837971e22c51527f1474761b904ec116fb848ffdbd0e0a8563057ed` |
| 8 | `Backend/src/controllers/registration.controller.js` | 119 | 3459 | `e7fba169f6ba016997449fd5c8596f639c69d197940dd6b076afaff1c2e2ea0c` |
| 9 | `Backend/src/routes/auth.routes.js` | 38 | 1278 | `27824906dba43bdc4868f0c7a8a687991cf2abbc95781ee03b0f3de0a363285f` |
| 10 | `Backend/src/services/registration.service.js` | 433 | 14734 | `aa34d228f96017b47be2329c213c9b3e860e4ff5a33e419c2a9ac2d7cedc703a` |
| 11 | `Backend/tests/registration.validator.test.js` | 275 | 11856 | `e8bfc8812330f5099e43f775524f4fdee876519043831b9c7ec0580a4275e067` |
| 12 | `Backend/tests/registration.controller.test.js` | 260 | 8613 | `bc73bf332e8150fea11e294a0a4350ab067a29f77e9e87c33633758eeee3c35c` |
| 13 | `Backend/tests/registration.api.test.js` | 355 | 12286 | `6467698a8d6b727c10ea143de981f10de12a955b3410cdbcbdf29c26a6c8bdf6` |
| 14 | `Backend/tests/integration/registration.api.integration.test.js` | 328 | 11115 | `82534941f16e12791da90baf66a85a70a72d6947ab5ed35b3e71b5912346b5bf` |

**Total requested files:** `14` | **Total included source lines:** `4045`

## 5. Batch 1 — Shared security infrastructure

### 1. Backend/src/middleware/validateRequest.js

- **Lines:** `436`
- **Bytes:** `13953`
- **SHA-256:** `120bdbcce6e68f906b557fb016454bb14dc34c912af585f12ae401579014822f`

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
```

### 2. Backend/src/middleware/errorHandler.js

- **Lines:** `244`
- **Bytes:** `7984`
- **SHA-256:** `332cad2a4b8b711dc345ee640721d7b662f3a83e4d23a9c46e2ee83675f89745`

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

/**
 * Builds a safe, token-free operation label for server error logs without
 * ever reading query strings, cookies, request bodies, or raw path segments.
 *
 * @param {import('express').Request | undefined} req
 * @param {string | undefined} parserKind
 * @returns {{ method: string, routeLabel: string }}
 */
function buildSafeLogContext(req, parserKind) {
  const rawMethod = typeof req?.method === 'string' ? req.method.toUpperCase() : '';
  const method = ALLOWED_LOG_METHODS.has(rawMethod) ? rawMethod : 'UNKNOWN_METHOD';

  if (parserKind) {
    return {
      method,
      routeLabel: `body-parser:${parserKind}`,
    };
  }

  const routePattern =
    typeof req?.route?.path === 'string' && req.route.path.length > 0
      ? req.route.path.split('?')[0]
      : null;

  if (routePattern) {
    const baseUrl =
      typeof req?.baseUrl === 'string' && SAFE_STATIC_BASE_URLS.has(req.baseUrl)
        ? req.baseUrl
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
      if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
        return res.status(400).json({
          success: false,
          message: 'Malformed JSON payload in request body',
        });
      }

      if (err.type === 'entity.too.large' || err.status === 413) {
        return res.status(413).json({
          success: false,
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Request payload exceeds size limit',
        });
      }

      if (err.type === 'charset.unsupported' || err.type === 'encoding.unsupported' || err.status === 415) {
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
      if (err.code === REGISTRATION_ERROR_CODES.VALIDATION_ERROR) {
        return res.status(400).json({
          success: false,
          code: 'VALIDATION_ERROR',
          message: 'Please check your registration details.',
        });
      }

      if (err.code === REGISTRATION_ERROR_CODES.REGISTRATION_CONFLICT) {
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
      const { method, routeLabel } = buildSafeLogContext(req, parserKind);
      logger.error(`[Error] ${method} ${routeLabel}:`, sanitizeDatabaseErrorMessage(err));
    }

    // 5. Recognize genuine installed Prisma 7.10.1 error classes via instanceof ONLY
    if (err instanceof Prisma.PrismaClientInitializationError) {
      return res.status(503).json({
        success: false,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database service unavailable',
      });
    }

    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return res.status(409).json({
        success: false,
        code: 'CONFLICT',
        message: 'A resource with this identifier already exists',
      });
    }

    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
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

### 3. Backend/src/config/database.js

- **Lines:** `400`
- **Bytes:** `13160`
- **SHA-256:** `5272804863e5b31bfe6e197f393c4510909d273ac8d3c2e3e8cd60fc7550b38c`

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

/**
 * Sanitizes database error messages and exceptions using an allowlist approach.
 * Returns safe diagnostic classifications for known errors and a safe generic
 * fallback for all unknown errors, ensuring no credentials, URLs, or table data leak.
 */
export function sanitizeDatabaseErrorMessage(err) {
  if (!err) return 'Unknown database error';
  const raw = typeof err === 'string' ? err : err.message || err.toString() || '';
  const code = typeof err === 'object' && err?.code ? String(err.code) : '';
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

### 4. Backend/src/app.js

- **Lines:** `68`
- **Bytes:** `2098`
- **SHA-256:** `64fdf7dab8ec145cbfdda8fd92ff0d5491b700ef05a0b98aa3dda18370ac7a4c`

```javascript
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { env } from './config/env.js';
import healthRoutes from './routes/health.routes.js';
import authRoutes from './routes/auth.routes.js';
import { notFoundHandler } from './middleware/notFound.js';
import { createScopedBodyParser, errorHandler } from './middleware/errorHandler.js';

/**
 * Express application factory.
 * Supports optional router injection for isolated API test suites while preserving
 * the canonical default application instance for production and smoke tests.
 *
 * @param {Object} [options]
 * @param {import('express').Router} [options.authRouter]
 * @returns {import('express').Express}
 */
export function createApp(options = {}) {
  const app = express();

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

  // 3. Scoped JSON body parser with strict 100kb size limit
  app.use(createScopedBodyParser(express.json({ limit: '100kb' }), 'json'));

  // 4. Scoped URL-encoded body parser with strict 100kb size limit
  app.use(
    createScopedBodyParser(express.urlencoded({ extended: true, limit: '100kb' }), 'urlencoded')
  );

  // 5. API Routes
  app.use('/api', healthRoutes);
  app.use('/api/auth', options.authRouter || authRoutes);

  // 6. 404 Catch-All Handler
  app.use(notFoundHandler);

  // 7. Centralized Error Handler
  app.use(errorHandler);

  return app;
}

const app = createApp();

export default app;
```

### 5. Backend/tests/errorHandler.test.js

- **Lines:** `399`
- **Bytes:** `15277`
- **SHA-256:** `c8d2ffc9fd735f7d33b923d66284971ef88dee33cc4c45fbbc95c016f138e00d`

```javascript
import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import { Prisma } from '@prisma/client';
import {
  errorHandler,
  createErrorHandler,
  createScopedBodyParser,
} from '../src/middleware/errorHandler.js';
import {
  RequestValidationError,
  getPublicValidationErrorPayload,
} from '../src/middleware/validateRequest.js';
import { REGISTRATION_VALIDATION_POLICY } from '../src/validators/registration.validator.js';
import {
  RegistrationError,
  REGISTRATION_ERROR_CODES,
} from '../src/services/registration.service.js';

function createMockRes() {
  const res = {
    statusCode: null,
    payload: null,
    status: jest.fn((code) => {
      res.statusCode = code;
      return res;
    }),
    json: jest.fn((data) => {
      res.payload = data;
      return res;
    }),
  };
  return res;
}

describe('OpsFlow Centralized Error Handler Security Regression Tests (Milestone B4.7)', () => {
  describe('1. Prisma Error Trust Boundary (B47-F03)', () => {
    test('returns sanitized HTTP 500 for spoofed plain Prisma objects (P2002, P2025, Initialization)', () => {
      const spoofedCases = [
        { name: 'PrismaClientKnownRequestError', code: 'P2002', message: 'Leak email@x' },
        { name: 'PrismaClientKnownRequestError', code: 'P2025', message: 'Leak record' },
        { name: 'PrismaClientInitializationError', message: 'postgres://user:pass@host/db' },
      ];

      for (const spoofed of spoofedCases) {
        const res = createMockRes();
        errorHandler(spoofed, { method: 'POST' }, res, jest.fn());
        expect(res.statusCode).toBe(500);
        expect(res.payload).toEqual({
          success: false,
          code: 'INTERNAL_SERVER_ERROR',
          message: 'An unexpected internal error occurred',
        });
      }
    });

    test('returns sanitized HTTP 500 for ordinary Error instances with manually assigned Prisma properties', () => {
      const forgedKnown2002 = new Error('Unique violation leak');
      forgedKnown2002.name = 'PrismaClientKnownRequestError';
      forgedKnown2002.code = 'P2002';

      const forgedKnown2025 = new Error('Not found leak');
      forgedKnown2025.name = 'PrismaClientKnownRequestError';
      forgedKnown2025.code = 'P2025';

      const forgedInit = new Error('Init leak');
      forgedInit.name = 'PrismaClientInitializationError';

      for (const err of [forgedKnown2002, forgedKnown2025, forgedInit]) {
        const res = createMockRes();
        errorHandler(err, { method: 'GET' }, res, jest.fn());
        expect(res.statusCode).toBe(500);
        expect(res.payload).toEqual({
          success: false,
          code: 'INTERNAL_SERVER_ERROR',
          message: 'An unexpected internal error occurred',
        });
      }
    });

    test('maps genuine supported Prisma 7.10.1 error instances and returns 500 for unhandled genuine Prisma errors', () => {
      const genuineP2002 = new Prisma.PrismaClientKnownRequestError('Secret constraint info', {
        code: 'P2002',
        clientVersion: '7.10.1',
        meta: { target: ['email'] },
      });
      const res2002 = createMockRes();
      errorHandler(genuineP2002, { method: 'POST' }, res2002, jest.fn());
      expect(res2002.statusCode).toBe(409);
      expect(res2002.payload).toEqual({
        success: false,
        code: 'CONFLICT',
        message: 'A resource with this identifier already exists',
      });

      const genuineP2025 = new Prisma.PrismaClientKnownRequestError('Secret missing row info', {
        code: 'P2025',
        clientVersion: '7.10.1',
      });
      const res2025 = createMockRes();
      errorHandler(genuineP2025, { method: 'GET' }, res2025, jest.fn());
      expect(res2025.statusCode).toBe(404);
      expect(res2025.payload).toEqual({
        success: false,
        code: 'NOT_FOUND',
        message: 'Requested resource not found',
      });

      const genuineInit = new Prisma.PrismaClientInitializationError(
        'postgres://secret@db:5432/opsflow_dev',
        '7.10.1',
        'P1001'
      );
      const resInit = createMockRes();
      errorHandler(genuineInit, { method: 'GET' }, resInit, jest.fn());
      expect(resInit.statusCode).toBe(503);
      expect(resInit.payload).toEqual({
        success: false,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database service unavailable',
      });

      // Unhandled genuine Prisma errors must return sanitized HTTP 500 without message/meta leakage
      const genuineOtherCode = new Prisma.PrismaClientKnownRequestError('FK fail secret table', {
        code: 'P2003',
        clientVersion: '7.10.1',
      });
      const genuineValidation = new Prisma.PrismaClientValidationError('Raw schema leak', {
        clientVersion: '7.10.1',
      });
      const genuineUnknown = new Prisma.PrismaClientUnknownRequestError('Unknown SQL panic', {
        clientVersion: '7.10.1',
      });
      const genuinePanic = new Prisma.PrismaClientRustPanicError('Rust panic secret', '7.10.1');

      for (const unhandledPrisma of [
        genuineOtherCode,
        genuineValidation,
        genuineUnknown,
        genuinePanic,
      ]) {
        const res = createMockRes();
        errorHandler(unhandledPrisma, { method: 'POST' }, res, jest.fn());
        expect(res.statusCode).toBe(500);
        expect(res.payload).toEqual({
          success: false,
          code: 'INTERNAL_SERVER_ERROR',
          message: 'An unexpected internal error occurred',
        });
      }
    });
  });

  describe('2. Trusted Error Payload Sanitization & Immutability (B47-F04)', () => {
    test('never exposes sensitive messages or spoofed statusCode from manually constructed RegistrationError', () => {
      const sensitiveValidation = new RegistrationError(
        REGISTRATION_ERROR_CODES.VALIDATION_ERROR,
        'postgres://opsflow_app:Secret123@db/opsflow',
        200
      );
      const resVal = createMockRes();
      errorHandler(sensitiveValidation, { method: 'POST' }, resVal, jest.fn());
      expect(resVal.statusCode).toBe(400);
      expect(resVal.payload).toEqual({
        success: false,
        code: 'VALIDATION_ERROR',
        message: 'Please check your registration details.',
      });
      expect(JSON.stringify(resVal.payload)).not.toContain('Secret123');

      const sensitiveConflict = new RegistrationError(
        REGISTRATION_ERROR_CODES.REGISTRATION_CONFLICT,
        'uq_users_email duplicate alice@secret.com',
        200
      );
      const resConf = createMockRes();
      errorHandler(sensitiveConflict, { method: 'POST' }, resConf, jest.fn());
      expect(resConf.statusCode).toBe(409);
      expect(resConf.payload).toEqual({
        success: false,
        code: 'REGISTRATION_CONFLICT',
        message: 'Unable to complete registration.',
      });

      const forgedCode = new RegistrationError('FORGED_ADMIN_ERROR', 'Internal secret', 403);
      const resForged = createMockRes();
      errorHandler(forgedCode, { method: 'POST' }, resForged, jest.fn());
      expect(resForged.statusCode).toBe(500);
      expect(resForged.payload).toEqual({
        success: false,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Unable to complete registration due to an internal error.',
      });
    });

    test('strips unsafe fields, messages, and extra properties from manually constructed RequestValidationError', () => {
      const unsafeErr = new RequestValidationError(
        'Leaked postgres://admin:pass@localhost/opsflow',
        [
          {
            field: 'secretTokenField',
            message: 'Secret token mismatch abc-123',
            extraProperty: 'should-not-appear',
            stack: 'fake',
          },
          {
            field: 'email',
            message: 'Leaked DB constraint detail',
            nestedExtra: { secret: true },
          },
        ],
        REGISTRATION_VALIDATION_POLICY
      );

      const res = createMockRes();
      errorHandler(unsafeErr, { method: 'POST' }, res, jest.fn());

      expect(res.statusCode).toBe(400);
      expect(res.payload).toEqual({
        success: false,
        code: 'VALIDATION_ERROR',
        message: 'Please check your registration details.',
        errors: [
          { field: 'body', message: 'Invalid request payload.' },
          { field: 'email', message: 'Invalid field value.' },
        ],
      });
      const serialized = JSON.stringify(res.payload);
      expect(serialized).not.toContain('secretTokenField');
      expect(serialized).not.toContain('should-not-appear');
      expect(serialized).not.toContain('nestedExtra');
      expect(serialized).not.toContain('postgres://');
    });

    test('blocks post-construction mutation attempts against controlled RequestValidationError public data', () => {
      const err = new RequestValidationError(
        'Please check your registration details.',
        [{ field: 'email', message: 'Please provide a valid email address.' }],
        REGISTRATION_VALIDATION_POLICY
      );

      expect(() => {
        err.errors.push({ field: 'hack', message: 'pwn' });
      }).toThrow(TypeError);
      expect(() => {
        err.errors[0].message = 'tampered';
      }).toThrow(TypeError);
      expect(() => {
        err.statusCode = 200;
      }).toThrow(TypeError);
      expect(() => {
        err.message = 'tampered secret message';
      }).toThrow(TypeError);

      const publicSnap = getPublicValidationErrorPayload(err);
      expect(() => {
        publicSnap.message = 'tampered';
      }).toThrow(TypeError);

      const res = createMockRes();
      errorHandler(err, { method: 'POST' }, res, jest.fn());
      expect(res.statusCode).toBe(400);
      expect(res.payload).toEqual({
        success: false,
        code: 'VALIDATION_ERROR',
        message: 'Please check your registration details.',
        errors: [{ field: 'email', message: 'Please provide a valid email address.' }],
      });
    });
  });

  describe('3. Safe Server Logging (B47-F05)', () => {
    test('never logs query strings, raw token URL segments, cookies, bodies, or raw dependency errors', () => {
      const mockLogger = { error: jest.fn() };
      const loggingHandler = createErrorHandler({ logger: mockLogger, logErrors: true });

      const reqWithMatchedRoute = {
        method: 'POST',
        originalUrl: '/api/auth/reset-password/super-secret-token-999?token=query-secret&email=victim@opsflow.dev',
        url: '/api/auth/reset-password/super-secret-token-999?token=query-secret',
        baseUrl: '/api/auth',
        route: { path: '/reset-password/:token' },
        headers: {
          authorization: 'Bearer ultra-secret-jwt',
          cookie: 'opsflow_session=secret-cookie',
        },
        body: { password: 'PlaintextUserPassword!' },
      };

      const rawDepErr = new Error(
        'postgresql://opsflow_app:DbSecret99@localhost:5432/opsflow SELECT * FROM users'
      );

      const res1 = createMockRes();
      loggingHandler(rawDepErr, reqWithMatchedRoute, res1, jest.fn());

      // Unmatched route error (no req.route)
      const reqUnmatched = {
        method: 'GET',
        originalUrl: '/api/auth/verify/secret-raw-url-token?secretParam=123',
        url: '/api/auth/verify/secret-raw-url-token?secretParam=123',
      };
      const res2 = createMockRes();
      loggingHandler(rawDepErr, reqUnmatched, res2, jest.fn());

      expect(mockLogger.error).toHaveBeenCalledTimes(2);
      const allLoggedOutput = mockLogger.error.mock.calls.flat().join(' ');
      expect(allLoggedOutput).toContain('POST /api/auth/reset-password/:token');
      expect(allLoggedOutput).toContain('GET unmatched-route');
      expect(allLoggedOutput).toContain('Database operation failed');

      expect(allLoggedOutput).not.toContain('super-secret-token-999');
      expect(allLoggedOutput).not.toContain('secret-raw-url-token');
      expect(allLoggedOutput).not.toContain('query-secret');
      expect(allLoggedOutput).not.toContain('secretParam');
      expect(allLoggedOutput).not.toContain('victim@opsflow.dev');
      expect(allLoggedOutput).not.toContain('DbSecret99');
      expect(allLoggedOutput).not.toContain('ultra-secret-jwt');
      expect(allLoggedOutput).not.toContain('secret-cookie');
      expect(allLoggedOutput).not.toContain('PlaintextUserPassword!');
    });
  });

  describe('4. Body-Parser Error Scope Boundary (B47-F06)', () => {
    test('rejects spoofed body-parser errors thrown outside configured parsers with sanitized HTTP 500', async () => {
      const app = express();
      app.use(createScopedBodyParser(express.json({ limit: '100kb' }), 'json'));
      app.use(
        createScopedBodyParser(express.urlencoded({ extended: true, limit: '100kb' }), 'urlencoded')
      );
      app.post('/spoof-size', (_req, _res, next) => {
        next({ type: 'entity.too.large', status: 413, statusCode: 413 });
      });
      app.post('/spoof-syntax', (_req, _res, next) => {
        const fakeSyntax = new SyntaxError('Spoofed syntax error');
        fakeSyntax.status = 400;
        fakeSyntax.body = '{invalid}';
        next(fakeSyntax);
      });
      app.use(errorHandler);

      const spoofSizeRes = await request(app).post('/spoof-size').send({}).expect(500);
      expect(spoofSizeRes.body).toEqual({
        success: false,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected internal error occurred',
      });

      const spoofSyntaxRes = await request(app).post('/spoof-syntax').send({}).expect(500);
      expect(spoofSyntaxRes.body).toEqual({
        success: false,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected internal error occurred',
      });
    });

    test('recognizes genuine malformed JSON (400) and genuine >100kb errors from BOTH json and urlencoded parsers (413)', async () => {
      const app = express();
      app.use(createScopedBodyParser(express.json({ limit: '100kb' }), 'json'));
      app.use(
        createScopedBodyParser(express.urlencoded({ extended: true, limit: '100kb' }), 'urlencoded')
      );
      app.post('/echo', (_req, res) => res.status(200).json({ ok: true }));
      app.use(errorHandler);

      const badJsonRes = await request(app)
        .post('/echo')
        .set('Content-Type', 'application/json')
        .send('{"broken": ')
        .expect(400);
      expect(badJsonRes.body).toEqual({
        success: false,
        message: 'Malformed JSON payload in request body',
      });

      const largeJsonRes = await request(app)
        .post('/echo')
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ payload: 'A'.repeat(120 * 1024) }))
        .expect(413);
      expect(largeJsonRes.body).toEqual({
        success: false,
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload exceeds size limit',
      });

      const largeUrlEncodedRes = await request(app)
        .post('/echo')
        .set('Content-Type', 'application/x-www-form-urlencoded')
        .send(`companyName=${'B'.repeat(120 * 1024)}`)
        .expect(413);
      expect(largeUrlEncodedRes.body).toEqual({
        success: false,
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload exceeds size limit',
      });
    });
  });
});
```

### 6. Backend/tests/validateRequest.test.js

- **Lines:** `298`
- **Bytes:** `11258`
- **SHA-256:** `51f8372ac75238045137060b3130685bed411a3fe69df73dbffd7c57a791c2cd`

```javascript
import { jest } from '@jest/globals';
import { z } from 'zod';
import {
  validateRequest,
  createValidationPolicy,
  RequestValidationError,
  getPublicValidationErrorPayload,
} from '../src/middleware/validateRequest.js';
import {
  registrationSchema,
  REGISTRATION_VALIDATION_POLICY,
} from '../src/validators/registration.validator.js';

describe('OpsFlow Reusable validateRequest Middleware Tests (Milestone B4.7)', () => {
  test('populates req.validatedBody with normalized data and calls next() cleanly on valid request', () => {
    const middleware = validateRequest(registrationSchema, REGISTRATION_VALIDATION_POLICY);
    const req = {
      body: {
        companyName: '  TechNova Solutions  ',
        fullName: '  Alice Johnson  ',
        email: '  Alice@TechNova.EXAMPLE  ',
        password: '  Valid Pass 123  ',
        confirmPassword: '  Valid Pass 123  ',
        acceptTerms: true,
      },
    };
    const res = {};
    const next = jest.fn();

    middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith();
    expect(req.validatedBody).toEqual({
      companyName: 'TechNova Solutions',
      fullName: 'Alice Johnson',
      email: 'alice@technova.example',
      password: '  Valid Pass 123  ',
      confirmPassword: '  Valid Pass 123  ',
      acceptTerms: true,
    });
  });

  test('forwards controlled RequestValidationError with explicit allowlisted field messages and does not set req.validatedBody', () => {
    const middleware = validateRequest(registrationSchema, REGISTRATION_VALIDATION_POLICY);
    const req = {
      body: {
        companyName: 'A',
        fullName: 'Alice Johnson',
        email: 'not-an-email',
        password: 'ValidPass123!',
        confirmPassword: 'MismatchPassword!',
        acceptTerms: false,
      },
    };
    const res = {};
    const next = jest.fn();

    middleware(req, res, next);

    expect(req.validatedBody).toBeUndefined();
    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0][0];
    expect(err).toBeInstanceOf(RequestValidationError);
    expect(err.message).toBe('Please check your registration details.');
    expect(err.code).toBe('VALIDATION_ERROR');
    expect(err.statusCode).toBe(400);
    expect(Array.isArray(err.errors)).toBe(true);

    const fields = err.errors.map((e) => e.field);
    expect(fields).toEqual(
      expect.arrayContaining(['companyName', 'email', 'acceptTerms'])
    );
    const serialized = JSON.stringify(err.errors);
    expect(serialized).not.toContain('not-an-email');
    expect(serialized).not.toContain('ValidPass123!');
    expect(serialized).not.toContain('MismatchPassword!');

    // Verify confirmPassword mismatch issue is reported when individual field checks pass
    const mismatchReq = {
      body: {
        companyName: 'TechNova Solutions',
        fullName: 'Alice Johnson',
        email: 'alice@technova.example',
        password: 'ValidPass123!',
        confirmPassword: 'MismatchPassword!',
        acceptTerms: true,
      },
    };
    const mismatchNext = jest.fn();
    middleware(mismatchReq, {}, mismatchNext);
    const mismatchErr = mismatchNext.mock.calls[0][0];
    expect(mismatchErr).toBeInstanceOf(RequestValidationError);
    expect(mismatchErr.errors).toEqual([
      {
        field: 'confirmPassword',
        message: 'Password and confirmation password do not match.',
      },
    ]);
  });

  test('maps root-level non-object body errors safely to field "body"', () => {
    const middleware = validateRequest(registrationSchema, REGISTRATION_VALIDATION_POLICY);
    for (const badBody of [undefined, null, ['array'], 'raw-string', 42]) {
      const req = { body: badBody };
      const next = jest.fn();
      middleware(req, {}, next);

      const err = next.mock.calls[0][0];
      expect(err).toBeInstanceOf(RequestValidationError);
      expect(err.errors).toEqual([
        {
          field: 'body',
          message: expect.any(String),
        },
      ]);
    }
  });

  test('does NOT echo attacker-controlled unexpected property names including special keys', () => {
    const middleware = validateRequest(registrationSchema, REGISTRATION_VALIDATION_POLICY);
    const attackerKey = '<script>attackerControlledKey</script>';
    const rawPayload = JSON.parse(
      '{"companyName":"TechNova Solutions","fullName":"Alice Johnson","email":"alice@technova.example","password":"ValidPassword123","confirmPassword":"ValidPassword123","acceptTerms":true,"__proto__":{"x":1},"constructor":"evil","prototype":"evil"}'
    );
    rawPayload[attackerKey] = 'injectedValue';

    const next = jest.fn();
    middleware({ body: rawPayload }, {}, next);

    const err = next.mock.calls[0][0];
    expect(err).toBeInstanceOf(RequestValidationError);
    expect(err.errors).toEqual([
      {
        field: 'body',
        message: 'Unexpected fields are not allowed.',
      },
    ]);
    const serialized = JSON.stringify(err.errors);
    expect(serialized).not.toContain('attackerControlledKey');
    expect(serialized).not.toContain('injectedValue');
    expect(serialized).not.toContain('__proto__');
    expect(serialized).not.toContain('constructor');
    expect(serialized).not.toContain('prototype');
  });

  test('suppresses unsafe custom field-level and root-level Zod messages containing secrets', () => {
    const leakySchema = z
      .object({
        email: z.string().superRefine((_v, ctx) => {
          ctx.addIssue({
            code: 'custom',
            message: 'postgresql://opsflow_app:SecretDbPass@localhost/opsflow',
          });
        }),
      })
      .superRefine((_v, ctx) => {
        ctx.addIssue({
          code: 'custom',
          message: 'Root secret token leakage JWT_SECRET=topsecret',
        });
      });

    const policy = createValidationPolicy({
      summaryMessage: 'Please check your input.',
      allowedFields: ['email'],
      allowedFieldMessages: {
        email: ['Please provide a valid email address.'],
      },
    });

    const middleware = validateRequest(leakySchema, policy);
    const next = jest.fn();
    middleware({ body: { email: 'test@example.com' } }, {}, next);

    const err = next.mock.calls[0][0];
    expect(err).toBeInstanceOf(RequestValidationError);
    expect(err.message).toBe('Please check your input.');
    expect(err.errors).toEqual([
      { field: 'email', message: 'Invalid field value.' },
      { field: 'body', message: 'Invalid request payload.' },
    ]);
    const serialized = JSON.stringify(getPublicValidationErrorPayload(err));
    expect(serialized).not.toContain('SecretDbPass');
    expect(serialized).not.toContain('JWT_SECRET');
  });

  test('never uses regex matching to authorize alphanumeric unallowlisted paths or nested unknown paths', () => {
    const schemaWithUnapprovedPaths = {
      safeParse: () => ({
        success: false,
        error: {
          issues: [
            { path: ['internalAdminFlag'], code: 'custom', message: 'Secret internal message' },
            { path: ['user', 'email'], code: 'custom', message: 'Please provide a valid email address.' },
            { path: ['email'], code: 'custom', message: 'Please provide a valid email address.' },
          ],
        },
      }),
    };

    const policy = createValidationPolicy({
      summaryMessage: 'Please check your input.',
      allowedFields: ['email'],
      allowedFieldMessages: {
        email: ['Please provide a valid email address.'],
      },
    });

    const middleware = validateRequest(schemaWithUnapprovedPaths, policy);
    const next = jest.fn();
    middleware({ body: {} }, {}, next);

    const err = next.mock.calls[0][0];
    expect(err.errors).toEqual([
      { field: 'body', message: 'Invalid request payload.' },
      { field: 'email', message: 'Please provide a valid email address.' },
    ]);
    const serialized = JSON.stringify(err.errors);
    expect(serialized).not.toContain('internalAdminFlag');
    expect(serialized).not.toContain('Secret internal message');
  });

  test('applies safe default policy when no feature-specific policy is provided', () => {
    const middleware = validateRequest(registrationSchema);
    const next = jest.fn();
    middleware({ body: { companyName: 'A', email: 'bad' } }, {}, next);

    const err = next.mock.calls[0][0];
    expect(err).toBeInstanceOf(RequestValidationError);
    expect(err.message).toBe('Please check your submitted details.');
    expect(err.errors).toEqual([
      { field: 'body', message: 'Invalid request payload.' },
    ]);
  });

  test('handles missing/invalid schema configuration and unexpected validator throws safely', () => {
    const badConfigMiddleware = validateRequest(null);
    const badConfigNext = jest.fn();
    badConfigMiddleware({ body: {} }, {}, badConfigNext);
    expect(badConfigNext.mock.calls[0][0]).toBeInstanceOf(Error);
    expect(badConfigNext.mock.calls[0][0]).not.toBeInstanceOf(RequestValidationError);

    const brokenSchema = {
      safeParse: jest.fn(() => {
        throw new Error('Unexpected internal validator crash with secret details');
      }),
    };
    const middleware = validateRequest(brokenSchema);
    const next = jest.fn();

    middleware({ body: { any: 'data' } }, {}, next);

    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0][0];
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(RequestValidationError);
    expect(err.message).not.toContain('secret details');
  });

  test('works cleanly with an unrelated second synthetic Zod schema using explicit policy (proving reusability)', () => {
    const syntheticSchema = z.strictObject({
      workspaceCode: z.string().trim().min(3, 'Code must be at least 3 chars.').max(10),
      seatLimit: z.number().int().min(1, 'Seat limit must be at least 1.').max(500),
    });

    const syntheticPolicy = createValidationPolicy({
      summaryMessage: 'Please verify workspace settings.',
      allowedFields: ['workspaceCode', 'seatLimit'],
      allowedFieldMessages: {
        workspaceCode: ['Code must be at least 3 chars.'],
        seatLimit: ['Seat limit must be at least 1.'],
      },
    });

    const middleware = validateRequest(syntheticSchema, syntheticPolicy);

    // Valid synthetic payload
    const validReq = { body: { workspaceCode: '  OPS01  ', seatLimit: 25 } };
    const validNext = jest.fn();
    middleware(validReq, {}, validNext);
    expect(validNext).toHaveBeenCalledWith();
    expect(validReq.validatedBody).toEqual({ workspaceCode: 'OPS01', seatLimit: 25 });

    // Invalid synthetic payload
    const invalidReq = { body: { workspaceCode: 'A', seatLimit: 0, extra: true } };
    const invalidNext = jest.fn();
    middleware(invalidReq, {}, invalidNext);
    const err = invalidNext.mock.calls[0][0];
    expect(err).toBeInstanceOf(RequestValidationError);
    expect(err.message).toBe('Please verify workspace settings.');
    expect(err.errors).toEqual([
      { field: 'workspaceCode', message: 'Code must be at least 3 chars.' },
      { field: 'seatLimit', message: 'Seat limit must be at least 1.' },
      { field: 'body', message: 'Unexpected fields are not allowed.' },
    ]);
  });
});
```

## 6. Batch 2 — Registration implementation

### 7. Backend/src/validators/registration.validator.js

- **Lines:** `392`
- **Bytes:** `12963`
- **SHA-256:** `21cc51ad7837971e22c51527f1474761b904ec116fb848ffdbd0e0a8563057ed`

```javascript
import { z } from 'zod';
import { createValidationPolicy } from '../middleware/validateRequest.js';

/**
 * Authoritative registration validation bounds for OpsFlow (Milestones B4.6 & B4.7).
 * Consolidated single source of truth shared by HTTP validation middleware and
 * direct calls to registration.service.js.
 */
export const REGISTRATION_VALIDATION_LIMITS = Object.freeze({
  companyNameMinLength: 2,
  companyNameMaxLength: 150,
  fullNameMinLength: 2,
  fullNameMaxLength: 100,
  emailMaxLength: 254,
  passwordMinLength: 8,
  passwordMaxLength: 128,
});

/**
 * Authoritative public field allowlist for POST /api/auth/register.
 */
export const REGISTRATION_PUBLIC_FIELDS = Object.freeze([
  'companyName',
  'fullName',
  'email',
  'password',
  'confirmPassword',
  'acceptTerms',
]);

/**
 * Static approved validation messages referenced by both the Zod schema and the
 * shared registration validation policy (zero duplicate validation logic).
 */
export const REGISTRATION_VALIDATION_MESSAGES = Object.freeze({
  summary: 'Please check your registration details.',
  rootPlainObject: 'Registration payload must be a plain JSON object.',
  companyNameRequired: 'Company name is required.',
  companyNameType: 'Company name must be a string.',
  companyNameInvalidChars: 'Company name contains invalid characters.',
  companyNameLength: `Company name must be between ${REGISTRATION_VALIDATION_LIMITS.companyNameMinLength} and ${REGISTRATION_VALIDATION_LIMITS.companyNameMaxLength} characters.`,
  fullNameRequired: 'Full name is required.',
  fullNameType: 'Full name must be a string.',
  fullNameInvalidChars: 'Full name contains invalid characters.',
  fullNameLength: `Full name must be between ${REGISTRATION_VALIDATION_LIMITS.fullNameMinLength} and ${REGISTRATION_VALIDATION_LIMITS.fullNameMaxLength} characters.`,
  emailRequired: 'Email address is required.',
  emailType: 'Email address must be a string.',
  emailInvalidChars: 'Email address contains invalid characters.',
  emailInvalidFormat: 'Please provide a valid email address.',
  passwordRequired: 'Password is required.',
  passwordType: 'Password must be a string.',
  passwordMalformedUnicode: 'Password contains malformed Unicode sequences.',
  passwordLength: `Password must be between ${REGISTRATION_VALIDATION_LIMITS.passwordMinLength} and ${REGISTRATION_VALIDATION_LIMITS.passwordMaxLength} characters.`,
  confirmPasswordRequired: 'Password confirmation is required.',
  confirmPasswordType: 'Password confirmation must be a string.',
  confirmPasswordMalformedUnicode: 'Password confirmation contains malformed Unicode sequences.',
  confirmPasswordMismatch: 'Password and confirmation password do not match.',
  acceptTermsRequired: 'You must accept the terms of service to register.',
});

/**
 * Registered feature validation policy consumed explicitly by auth.routes.js
 * and registration.service.js.
 */
export const REGISTRATION_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: REGISTRATION_VALIDATION_MESSAGES.summary,
  allowedFields: REGISTRATION_PUBLIC_FIELDS,
  allowedFieldMessages: {
    companyName: [
      REGISTRATION_VALIDATION_MESSAGES.companyNameRequired,
      REGISTRATION_VALIDATION_MESSAGES.companyNameType,
      REGISTRATION_VALIDATION_MESSAGES.companyNameInvalidChars,
      REGISTRATION_VALIDATION_MESSAGES.companyNameLength,
    ],
    fullName: [
      REGISTRATION_VALIDATION_MESSAGES.fullNameRequired,
      REGISTRATION_VALIDATION_MESSAGES.fullNameType,
      REGISTRATION_VALIDATION_MESSAGES.fullNameInvalidChars,
      REGISTRATION_VALIDATION_MESSAGES.fullNameLength,
    ],
    email: [
      REGISTRATION_VALIDATION_MESSAGES.emailRequired,
      REGISTRATION_VALIDATION_MESSAGES.emailType,
      REGISTRATION_VALIDATION_MESSAGES.emailInvalidChars,
      REGISTRATION_VALIDATION_MESSAGES.emailInvalidFormat,
    ],
    password: [
      REGISTRATION_VALIDATION_MESSAGES.passwordRequired,
      REGISTRATION_VALIDATION_MESSAGES.passwordType,
      REGISTRATION_VALIDATION_MESSAGES.passwordMalformedUnicode,
      REGISTRATION_VALIDATION_MESSAGES.passwordLength,
    ],
    confirmPassword: [
      REGISTRATION_VALIDATION_MESSAGES.confirmPasswordRequired,
      REGISTRATION_VALIDATION_MESSAGES.confirmPasswordType,
      REGISTRATION_VALIDATION_MESSAGES.confirmPasswordMalformedUnicode,
      REGISTRATION_VALIDATION_MESSAGES.confirmPasswordMismatch,
    ],
    acceptTerms: [REGISTRATION_VALIDATION_MESSAGES.acceptTermsRequired],
  },
  allowedRootMessages: [REGISTRATION_VALIDATION_MESSAGES.rootPlainObject],
});

const DANGEROUS_OWN_PROPERTY_NAMES = new Set(['__proto__', 'constructor', 'prototype']);
const EMAIL_LOCAL_REGEX = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const DOMAIN_LABEL_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const DOMAIN_TLD_REGEX = /^[a-z]{2,63}$/;

/**
 * Checks whether a value is a plain JavaScript object (not null, array, Date, Buffer, etc.).
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function isPlainObject(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Detects explicit own properties named `__proto__`, `constructor`, or `prototype`
 * (including non-enumerable or JSON-parsed properties) so prototype-pollution-style keys
 * are always rejected safely without reflecting their names.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function hasDangerousOwnKeys(value) {
  if (!isPlainObject(value)) {
    return false;
  }
  return Object.getOwnPropertyNames(value).some((key) => DANGEROUS_OWN_PROPERTY_NAMES.has(key));
}

/**
 * Checks whether a string is well-formed UTF-16 without unpaired surrogates.
 *
 * @param {string} value
 * @returns {boolean}
 */
export function isWellFormedUnicode(value) {
  if (typeof value.isWellFormed === 'function') {
    return value.isWellFormed();
  }

  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) {
        return false;
      }
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }
  return true;
}

/**
 * Counts Unicode code points (matching PostgreSQL character semantics rather than UTF-16 code units).
 *
 * @param {string} value
 * @returns {number}
 */
export function countUnicodeCodePoints(value) {
  return Array.from(value).length;
}

/**
 * Validates a normalized (trimmed, lowercased) email address without ReDoS backtracking risk.
 * Preserves OpsFlow's approved registration email validation policy.
 *
 * @param {string} normalizedEmail
 * @returns {boolean}
 */
export function isValidRegistrationEmail(normalizedEmail) {
  if (
    typeof normalizedEmail !== 'string' ||
    normalizedEmail.length < 3 ||
    normalizedEmail.length > REGISTRATION_VALIDATION_LIMITS.emailMaxLength ||
    countUnicodeCodePoints(normalizedEmail) > REGISTRATION_VALIDATION_LIMITS.emailMaxLength
  ) {
    return false;
  }

  if (/\s/.test(normalizedEmail)) {
    return false;
  }

  const parts = normalizedEmail.split('@');
  if (parts.length !== 2) {
    return false;
  }

  const [localPart, domainPart] = parts;
  if (
    localPart.length === 0 ||
    localPart.length > 64 ||
    localPart.startsWith('.') ||
    localPart.endsWith('.') ||
    localPart.includes('..') ||
    !EMAIL_LOCAL_REGEX.test(localPart)
  ) {
    return false;
  }

  if (domainPart.length < 3 || domainPart.length > 253 || !domainPart.includes('.')) {
    return false;
  }

  const labels = domainPart.split('.');
  if (labels.length < 2) {
    return false;
  }

  for (let i = 0; i < labels.length; i += 1) {
    const label = labels[i];
    if (label.length === 0 || label.length > 63 || !DOMAIN_LABEL_REGEX.test(label)) {
      return false;
    }
  }

  const tld = labels[labels.length - 1];
  return DOMAIN_TLD_REGEX.test(tld);
}

/**
 * Helper building a required string field validator with differentiated missing vs type errors.
 */
function requiredStringField(requiredMessage, typeMessage) {
  return z.string({
    error: (issue) => (issue.input === undefined ? requiredMessage : typeMessage),
  });
}

const companyNameSchema = requiredStringField(
  REGISTRATION_VALIDATION_MESSAGES.companyNameRequired,
  REGISTRATION_VALIDATION_MESSAGES.companyNameType
)
  .superRefine((val, ctx) => {
    if (!isWellFormedUnicode(val) || val.includes('\0')) {
      ctx.addIssue({
        code: 'custom',
        message: REGISTRATION_VALIDATION_MESSAGES.companyNameInvalidChars,
      });
      return;
    }
    const trimmed = val.trim();
    const length = countUnicodeCodePoints(trimmed);
    if (
      length < REGISTRATION_VALIDATION_LIMITS.companyNameMinLength ||
      length > REGISTRATION_VALIDATION_LIMITS.companyNameMaxLength
    ) {
      ctx.addIssue({
        code: 'custom',
        message: REGISTRATION_VALIDATION_MESSAGES.companyNameLength,
      });
    }
  })
  .transform((val) => val.trim());

const fullNameSchema = requiredStringField(
  REGISTRATION_VALIDATION_MESSAGES.fullNameRequired,
  REGISTRATION_VALIDATION_MESSAGES.fullNameType
)
  .superRefine((val, ctx) => {
    if (!isWellFormedUnicode(val) || val.includes('\0')) {
      ctx.addIssue({
        code: 'custom',
        message: REGISTRATION_VALIDATION_MESSAGES.fullNameInvalidChars,
      });
      return;
    }
    const trimmed = val.trim();
    const length = countUnicodeCodePoints(trimmed);
    if (
      length < REGISTRATION_VALIDATION_LIMITS.fullNameMinLength ||
      length > REGISTRATION_VALIDATION_LIMITS.fullNameMaxLength
    ) {
      ctx.addIssue({
        code: 'custom',
        message: REGISTRATION_VALIDATION_MESSAGES.fullNameLength,
      });
    }
  })
  .transform((val) => val.trim());

const emailSchema = requiredStringField(
  REGISTRATION_VALIDATION_MESSAGES.emailRequired,
  REGISTRATION_VALIDATION_MESSAGES.emailType
)
  .superRefine((val, ctx) => {
    if (!isWellFormedUnicode(val) || val.includes('\0')) {
      ctx.addIssue({
        code: 'custom',
        message: REGISTRATION_VALIDATION_MESSAGES.emailInvalidChars,
      });
      return;
    }
    const normalized = val.trim().toLowerCase();
    if (!isValidRegistrationEmail(normalized)) {
      ctx.addIssue({
        code: 'custom',
        message: REGISTRATION_VALIDATION_MESSAGES.emailInvalidFormat,
      });
    }
  })
  .transform((val) => val.trim().toLowerCase());

// Password is NEVER trimmed, lowercased, normalized, or truncated
const passwordSchema = requiredStringField(
  REGISTRATION_VALIDATION_MESSAGES.passwordRequired,
  REGISTRATION_VALIDATION_MESSAGES.passwordType
).superRefine((val, ctx) => {
  if (!isWellFormedUnicode(val)) {
    ctx.addIssue({
      code: 'custom',
      message: REGISTRATION_VALIDATION_MESSAGES.passwordMalformedUnicode,
    });
    return;
  }
  const length = countUnicodeCodePoints(val);
  if (
    length < REGISTRATION_VALIDATION_LIMITS.passwordMinLength ||
    length > REGISTRATION_VALIDATION_LIMITS.passwordMaxLength
  ) {
    ctx.addIssue({
      code: 'custom',
      message: REGISTRATION_VALIDATION_MESSAGES.passwordLength,
    });
  }
});

const confirmPasswordSchema = requiredStringField(
  REGISTRATION_VALIDATION_MESSAGES.confirmPasswordRequired,
  REGISTRATION_VALIDATION_MESSAGES.confirmPasswordType
).superRefine((val, ctx) => {
  if (!isWellFormedUnicode(val)) {
    ctx.addIssue({
      code: 'custom',
      message: REGISTRATION_VALIDATION_MESSAGES.confirmPasswordMalformedUnicode,
    });
  }
});

const acceptTermsSchema = z.literal(true, {
  error: REGISTRATION_VALIDATION_MESSAGES.acceptTermsRequired,
});

const registrationObjectSchema = z
  .strictObject({
    companyName: companyNameSchema,
    fullName: fullNameSchema,
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: confirmPasswordSchema,
    acceptTerms: acceptTermsSchema,
  })
  .superRefine((data, ctx) => {
    if (data.password !== data.confirmPassword) {
      ctx.addIssue({
        code: 'custom',
        path: ['confirmPassword'],
        message: REGISTRATION_VALIDATION_MESSAGES.confirmPasswordMismatch,
      });
    }
  });

/**
 * Authoritative Zod schema for OpsFlow organization registration.
 * Rejects non-plain objects, explicit own special JSON keys (__proto__, constructor, prototype),
 * and unexpected fields before validating/normalizing fields.
 */
export const registrationSchema = z
  .custom((val) => isPlainObject(val), {
    error: REGISTRATION_VALIDATION_MESSAGES.rootPlainObject,
  })
  .superRefine((val, ctx) => {
    if (hasDangerousOwnKeys(val)) {
      ctx.addIssue({
        code: 'unrecognized_keys',
        keys: [],
        message: 'Unexpected fields are not allowed.',
      });
    }
  })
  .pipe(registrationObjectSchema);
```

### 8. Backend/src/controllers/registration.controller.js

- **Lines:** `119`
- **Bytes:** `3459`
- **SHA-256:** `e7fba169f6ba016997449fd5c8596f639c69d197940dd6b076afaff1c2e2ea0c`

```javascript
import {
  registerOrganization as defaultRegisterOrganization,
  RegistrationError,
  REGISTRATION_ERROR_CODES,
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
    typeof user.emailVerified !== 'boolean' ||
    !isNonEmptyString(organization.id) ||
    !isNonEmptyString(organization.name) ||
    !isNonEmptyString(organization.slug) ||
    !isNonEmptyString(membership.role) ||
    !isNonEmptyString(membership.status) ||
    !isNonEmptyString(nextAction)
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

### 9. Backend/src/routes/auth.routes.js

- **Lines:** `38`
- **Bytes:** `1278`
- **SHA-256:** `27824906dba43bdc4868f0c7a8a687991cf2abbc95781ee03b0f3de0a363285f`

```javascript
import { Router } from 'express';
import { validateRequest } from '../middleware/validateRequest.js';
import {
  registrationSchema,
  REGISTRATION_VALIDATION_POLICY,
} from '../validators/registration.validator.js';
import {
  registerController as defaultRegisterController,
  createRegistrationController,
} from '../controllers/registration.controller.js';

/**
 * Factory creating the authentication Express router.
 * Supports dependency injection of a registration service test double for isolated API tests.
 * Explicitly selects registration's public field allowlist and approved validation policy.
 *
 * @param {Object} [dependencies]
 * @param {(registrationData: Object) => Promise<Object>} [dependencies.registerOrganizationFn]
 * @returns {import('express').Router}
 */
export function createAuthRouter(dependencies = {}) {
  const router = Router();
  const registerHandler = dependencies.registerOrganizationFn
    ? createRegistrationController({ registerOrganizationFn: dependencies.registerOrganizationFn })
    : defaultRegisterController;

  router.post(
    '/register',
    validateRequest(registrationSchema, REGISTRATION_VALIDATION_POLICY),
    registerHandler
  );

  return router;
}

const authRoutes = createAuthRouter();

export default authRoutes;
```

### 10. Backend/src/services/registration.service.js

- **Lines:** `433`
- **Bytes:** `14734`
- **SHA-256:** `aa34d228f96017b47be2329c213c9b3e860e4ff5a33e419c2a9ac2d7cedc703a`

```javascript
import { MembershipRole, MembershipStatus } from '@prisma/client';
import { prisma as defaultPrisma } from '../config/database.js';
import {
  registrationSchema,
  REGISTRATION_VALIDATION_LIMITS,
  REGISTRATION_VALIDATION_MESSAGES,
} from '../validators/registration.validator.js';
import {
  hashPassword as defaultHashPassword,
  PasswordError,
  PASSWORD_ERROR_CODES,
} from '../utils/password.js';
import {
  generateBaseSlug as defaultGenerateBaseSlug,
  generateSlugCandidate as defaultGenerateSlugCandidate,
  isValidSlug as defaultIsValidSlug,
  SlugError,
  SLUG_ERROR_CODES,
} from '../utils/slug.js';

/**
 * Centralized registration service policy constants (Milestones B4.6 & B4.7).
 * Validation limits are sourced from the consolidated registration validator.
 */
export const REGISTRATION_LIMITS = Object.freeze({
  ...REGISTRATION_VALIDATION_LIMITS,
  maxSlugAttempts: 10,
});

export const REGISTRATION_NEXT_ACTIONS = Object.freeze({
  VERIFY_EMAIL: 'VERIFY_EMAIL',
});

export const REGISTRATION_ERROR_CODES = Object.freeze({
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  REGISTRATION_CONFLICT: 'REGISTRATION_CONFLICT',
  INTERNAL_SERVER_ERROR: 'INTERNAL_SERVER_ERROR',
});

const GENERIC_CONFLICT_MESSAGE = 'Unable to complete registration.';
const GENERIC_INTERNAL_ERROR_MESSAGE =
  'Unable to complete registration due to an internal error';
const APPROVED_SERVICE_VALIDATION_MESSAGES = new Set(
  Object.values(REGISTRATION_VALIDATION_MESSAGES)
);

/**
 * Sanitized service-level error for OpsFlow registration failures.
 * Never embeds user-provided credentials, emails, hashes, SQL, or raw database messages.
 */
export class RegistrationError extends Error {
  /**
   * @param {string} code - One of REGISTRATION_ERROR_CODES
   * @param {string} message - Safe public-facing diagnostic message
   * @param {number} [statusCode=500] - Suggested HTTP status code
   */
  constructor(code, message, statusCode = 500) {
    super(message);
    this.name = 'RegistrationError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

/**
 * Validates and normalizes registration input using the consolidated registrationSchema.
 * Never bypasses validation regardless of whether called via HTTP middleware or directly.
 *
 * @param {unknown} registrationData
 * @returns {{ companyName: string, fullName: string, email: string, password: string }}
 */
function validateAndNormalizeRegistrationInput(registrationData) {
  const parsed = registrationSchema.safeParse(registrationData);
  if (!parsed.success) {
    const firstIssue = parsed.error?.issues?.[0];
    let safeMessage = 'Invalid registration details';

    if (firstIssue?.code === 'unrecognized_keys') {
      safeMessage = 'Unexpected registration fields are not allowed';
    } else if (
      typeof firstIssue?.message === 'string' &&
      APPROVED_SERVICE_VALIDATION_MESSAGES.has(firstIssue.message)
    ) {
      safeMessage = firstIssue.message;
    }

    throw new RegistrationError(
      REGISTRATION_ERROR_CODES.VALIDATION_ERROR,
      safeMessage,
      400
    );
  }

  return {
    companyName: parsed.data.companyName,
    fullName: parsed.data.fullName,
    email: parsed.data.email,
    password: parsed.data.password,
  };
}

/**
 * Classifies Prisma 7 (@prisma/adapter-pg) unique constraint violations using
 * transaction operation stage and strictly verified adapter constraint metadata.
 *
 * Requires consistent evidence across ALL verified Prisma 7.10.1 + @prisma/adapter-pg fields:
 * - Duplicate email (EMAIL_CONFLICT):
 *   code === 'P2002', stage === 'USER_CREATE', modelName === 'User',
 *   driverAdapterError.cause.kind === 'UniqueConstraintViolation',
 *   driverAdapterError.cause.originalCode === '23505',
 *   driverAdapterError.cause.table === 'users',
 *   driverAdapterError.cause.constraint.index === 'uq_users_email'
 * - Duplicate slug (SLUG_CONFLICT):
 *   code === 'P2002', stage === 'ORGANIZATION_CREATE', modelName === 'Organization',
 *   driverAdapterError.cause.kind === 'UniqueConstraintViolation',
 *   driverAdapterError.cause.originalCode === '23505',
 *   driverAdapterError.cause.table === 'organizations',
 *   driverAdapterError.cause.constraint.index === 'uq_organizations_slug'
 *
 * Rejects missing, contradictory, malformed, or unknown metadata, and never allows
 * matching field-name fallbacks or raw error message strings to override constraint indexes.
 *
 * @param {unknown} err
 * @param {'USER_CREATE'|'ORGANIZATION_CREATE'|'MEMBERSHIP_CREATE'|string} stage
 * @returns {'EMAIL_CONFLICT'|'SLUG_CONFLICT'|null}
 */
export function classifyUniqueConstraintConflict(err, stage) {
  if (!err || typeof err !== 'object' || err.code !== 'P2002') {
    return null;
  }

  const meta = err.meta && typeof err.meta === 'object' ? err.meta : null;
  if (!meta) {
    return null;
  }

  const modelName = meta.modelName;
  const driverCause = meta.driverAdapterError?.cause;
  if (!driverCause || typeof driverCause !== 'object') {
    return null;
  }

  const driverKind = driverCause.kind;
  const originalCode = driverCause.originalCode;
  const tableName = driverCause.table;
  const constraintIndex = driverCause.constraint?.index;

  if (driverKind !== 'UniqueConstraintViolation' || originalCode !== '23505') {
    return null;
  }

  if (typeof modelName !== 'string' || typeof tableName !== 'string' || typeof constraintIndex !== 'string') {
    return null;
  }

  if (
    stage === 'USER_CREATE' &&
    modelName === 'User' &&
    tableName === 'users' &&
    constraintIndex === 'uq_users_email'
  ) {
    return 'EMAIL_CONFLICT';
  }

  if (
    stage === 'ORGANIZATION_CREATE' &&
    modelName === 'Organization' &&
    tableName === 'organizations' &&
    constraintIndex === 'uq_organizations_slug'
  ) {
    return 'SLUG_CONFLICT';
  }

  return null;
}

/**
 * Factory creating the organization registration service with explicit dependency injection
 * for isolated unit testing and controlled integration rollback testing.
 *
 * Configuration validation:
 * - `maxSlugAttempts` defaults to 10 (`REGISTRATION_LIMITS.maxSlugAttempts`).
 * - If provided explicitly, `maxSlugAttempts` must be a positive safe integer in [1, 10].
 * - Overrides greater than 10, non-positive values, non-integers, or non-numbers fail fast
 *   with `RegistrationError(INTERNAL_SERVER_ERROR)`.
 *
 * @param {Object} [dependencies]
 * @param {Object} [dependencies.prismaClient] - PrismaClient instance exposing $transaction
 * @param {(password: string) => Promise<string>} [dependencies.hashPasswordFn]
 * @param {(companyName: string) => string} [dependencies.generateBaseSlugFn]
 * @param {(baseSlug: string, attempt: number) => string} [dependencies.generateSlugCandidateFn]
 * @param {(slug: unknown) => boolean} [dependencies.isValidSlugFn]
 * @param {number} [dependencies.maxSlugAttempts] - Integer in [1, 10]
 * @returns {{ registerOrganization: (registrationData: Object) => Promise<Object> }}
 */
export function createRegistrationService(dependencies = {}) {
  const prismaClient = dependencies.prismaClient || defaultPrisma;
  const hashPasswordFn = dependencies.hashPasswordFn || defaultHashPassword;
  const generateBaseSlugFn = dependencies.generateBaseSlugFn || defaultGenerateBaseSlug;
  const generateSlugCandidateFn =
    dependencies.generateSlugCandidateFn || defaultGenerateSlugCandidate;
  const isValidSlugFn = dependencies.isValidSlugFn || defaultIsValidSlug;

  let maxSlugAttempts = REGISTRATION_LIMITS.maxSlugAttempts;
  if (dependencies.maxSlugAttempts !== undefined) {
    if (
      typeof dependencies.maxSlugAttempts !== 'number' ||
      !Number.isSafeInteger(dependencies.maxSlugAttempts) ||
      dependencies.maxSlugAttempts < 1 ||
      dependencies.maxSlugAttempts > REGISTRATION_LIMITS.maxSlugAttempts
    ) {
      throw new RegistrationError(
        REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
        'Invalid registration retry limit configuration',
        500
      );
    }
    maxSlugAttempts = dependencies.maxSlugAttempts;
  }

  /**
   * Registers a new organization tenant, initial OWNER user, and ACTIVE OWNER membership
   * atomically inside a PostgreSQL transaction.
   *
   * @param {Object} registrationData
   * @returns {Promise<Object>} Safe registration summary (never exposes password hashes or tokens)
   */
  async function registerOrganization(registrationData) {
    // 1. Validate & normalize input before any cryptographic work or DB queries
    const { companyName, fullName, email, password } =
      validateAndNormalizeRegistrationInput(registrationData);

    // 2. Generate and validate base slug once deterministically
    let baseSlug;
    try {
      baseSlug = generateBaseSlugFn(companyName);
    } catch (err) {
      if (err instanceof SlugError && err.code === SLUG_ERROR_CODES.INVALID_ORGANIZATION_NAME) {
        throw new RegistrationError(
          REGISTRATION_ERROR_CODES.VALIDATION_ERROR,
          'Company name cannot be converted to a valid organization identifier',
          400
        );
      }
      throw new RegistrationError(
        REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
        GENERIC_INTERNAL_ERROR_MESSAGE,
        500
      );
    }

    let isBaseSlugValid = false;
    try {
      isBaseSlugValid = isValidSlugFn(baseSlug) === true;
    } catch (_err) {
      isBaseSlugValid = false;
    }
    if (!isBaseSlugValid) {
      throw new RegistrationError(
        REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
        GENERIC_INTERNAL_ERROR_MESSAGE,
        500
      );
    }

    // 3. Hash password ONCE prior to opening any database transaction or retry loop
    let passwordHash;
    try {
      passwordHash = await hashPasswordFn(password);
    } catch (err) {
      if (err instanceof PasswordError && err.code === PASSWORD_ERROR_CODES.INVALID_INPUT) {
        throw new RegistrationError(
          REGISTRATION_ERROR_CODES.VALIDATION_ERROR,
          'Invalid password input',
          400
        );
      }
      throw new RegistrationError(
        REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
        GENERIC_INTERNAL_ERROR_MESSAGE,
        500
      );
    }
    if (typeof passwordHash !== 'string' || !passwordHash.startsWith('$argon2id$')) {
      throw new RegistrationError(
        REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
        GENERIC_INTERNAL_ERROR_MESSAGE,
        500
      );
    }

    // 4. Execute bounded atomic registration attempts using fresh transactions on confirmed slug collisions
    for (let attempt = 1; attempt <= maxSlugAttempts; attempt += 1) {
      let slugCandidate;
      try {
        slugCandidate = generateSlugCandidateFn(baseSlug, attempt);
      } catch (_err) {
        throw new RegistrationError(
          REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
          GENERIC_INTERNAL_ERROR_MESSAGE,
          500
        );
      }

      let isCandidateValid = false;
      try {
        isCandidateValid = isValidSlugFn(slugCandidate) === true;
      } catch (_err) {
        isCandidateValid = false;
      }
      if (!isCandidateValid) {
        throw new RegistrationError(
          REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
          GENERIC_INTERNAL_ERROR_MESSAGE,
          500
        );
      }

      let transactionStage = 'TRANSACTION_START';

      try {
        const result = await prismaClient.$transaction(async (tx) => {
          transactionStage = 'USER_CREATE';
          const createdUser = await tx.user.create({
            data: {
              fullName,
              email,
              passwordHash,
              emailVerifiedAt: null,
            },
            select: {
              id: true,
              fullName: true,
              email: true,
              emailVerifiedAt: true,
            },
          });

          transactionStage = 'ORGANIZATION_CREATE';
          const createdOrganization = await tx.organization.create({
            data: {
              name: companyName,
              slug: slugCandidate,
            },
            select: {
              id: true,
              name: true,
              slug: true,
            },
          });

          transactionStage = 'MEMBERSHIP_CREATE';
          const createdMembership = await tx.membership.create({
            data: {
              userId: createdUser.id,
              organizationId: createdOrganization.id,
              role: MembershipRole.OWNER,
              status: MembershipStatus.ACTIVE,
            },
            select: {
              role: true,
              status: true,
            },
          });

          return {
            user: {
              id: createdUser.id,
              fullName: createdUser.fullName,
              email: createdUser.email,
              emailVerified: createdUser.emailVerifiedAt !== null,
            },
            organization: {
              id: createdOrganization.id,
              name: createdOrganization.name,
              slug: createdOrganization.slug,
            },
            membership: {
              role: createdMembership.role,
              status: createdMembership.status,
            },
            nextAction: REGISTRATION_NEXT_ACTIONS.VERIFY_EMAIL,
          };
        });

        return result;
      } catch (err) {
        const conflictKind = classifyUniqueConstraintConflict(err, transactionStage);

        if (conflictKind === 'EMAIL_CONFLICT') {
          throw new RegistrationError(
            REGISTRATION_ERROR_CODES.REGISTRATION_CONFLICT,
            GENERIC_CONFLICT_MESSAGE,
            409
          );
        }

        if (conflictKind === 'SLUG_CONFLICT') {
          if (attempt < maxSlugAttempts) {
            // Previous transaction rolled back cleanly; retry with a fresh transaction and next slug
            continue;
          }
          throw new RegistrationError(
            REGISTRATION_ERROR_CODES.REGISTRATION_CONFLICT,
            GENERIC_CONFLICT_MESSAGE,
            409
          );
        }

        // All unknown unique constraints, foreign key errors, DB errors, and injected dependency
        // failures (including injected RegistrationError instances) fall through without retrying
        // and return a strictly sanitized 500 error.
        throw new RegistrationError(
          REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
          GENERIC_INTERNAL_ERROR_MESSAGE,
          500
        );
      }
    }

    throw new RegistrationError(
      REGISTRATION_ERROR_CODES.REGISTRATION_CONFLICT,
      GENERIC_CONFLICT_MESSAGE,
      409
    );
  }

  return { registerOrganization };
}

const defaultRegistrationService = createRegistrationService();

export const { registerOrganization } = defaultRegistrationService;
```

## 7. Batch 3 — Registration regression tests

### 11. Backend/tests/registration.validator.test.js

- **Lines:** `275`
- **Bytes:** `11856`
- **SHA-256:** `e8bfc8812330f5099e43f775524f4fdee876519043831b9c7ec0580a4275e067`

```javascript
import {
  registrationSchema,
  REGISTRATION_VALIDATION_LIMITS,
  isValidRegistrationEmail,
} from '../src/validators/registration.validator.js';

function buildValidInput(overrides = {}) {
  return {
    companyName: 'TechNova Solutions',
    fullName: 'Alice Johnson',
    email: 'alice@technova.example',
    password: '  Secure Passphrase 123!  ',
    confirmPassword: '  Secure Passphrase 123!  ',
    acceptTerms: true,
    ...overrides,
  };
}

describe('OpsFlow Registration Validator Unit Tests (Milestone B4.7)', () => {
  test('accepts and normalizes valid registration payload while preserving exact password', () => {
    const rawPassword = '  \tCafé-OpsFlow-🔐-Naïve  ';
    const result = registrationSchema.safeParse(
      buildValidInput({
        companyName: '  TechNova Solutions  ',
        fullName: '  Alice Johnson  ',
        email: '  Alice.Johnson+Tag@Sub.TechNova.COM  ',
        password: rawPassword,
        confirmPassword: rawPassword,
        acceptTerms: true,
      })
    );

    expect(result.success).toBe(true);
    expect(result.data).toEqual({
      companyName: 'TechNova Solutions',
      fullName: 'Alice Johnson',
      email: 'alice.johnson+tag@sub.technova.com',
      password: rawPassword,
      confirmPassword: rawPassword,
      acceptTerms: true,
    });
  });

  test.each([null, undefined, 'string', 42, true, [], ['a'], new Date(), Buffer.from('x')])(
    'rejects non-plain-object root input %p',
    (badRoot) => {
      const result = registrationSchema.safeParse(badRoot);
      expect(result.success).toBe(false);
    }
  );

  test.each(['companyName', 'fullName', 'email', 'password', 'confirmPassword', 'acceptTerms'])(
    'rejects missing required field: %s',
    (field) => {
      const input = buildValidInput();
      delete input[field];
      const result = registrationSchema.safeParse(input);

      expect(result.success).toBe(false);
      expect(result.error.issues.some((i) => i.path[0] === field)).toBe(true);
    }
  );

  test.each([
    { role: 'OWNER' },
    { membershipRole: 'ADMIN' },
    { status: 'ACTIVE' },
    { userId: '11111111-1111-4111-8111-111111111111' },
    { organizationId: '22222222-2222-4222-8222-222222222222' },
    { slug: 'forced-slug' },
    { passwordHash: '$argon2id$...' },
    { emailVerified: true },
    { emailVerifiedAt: new Date().toISOString() },
    { unexpectedExtra: 'value' },
  ])('rejects unexpected field %p', (extra) => {
    const result = registrationSchema.safeParse(buildValidInput(extra));
    expect(result.success).toBe(false);
    expect(result.error.issues.some((i) => i.code === 'unrecognized_keys')).toBe(true);
  });

  test('enforces companyName boundaries (2-150 Unicode code points after trim) and rejects NUL/malformed Unicode', () => {
    expect(registrationSchema.safeParse(buildValidInput({ companyName: ' A ' })).success).toBe(false);
    expect(registrationSchema.safeParse(buildValidInput({ companyName: 'A'.repeat(151) })).success).toBe(false);
    expect(registrationSchema.safeParse(buildValidInput({ companyName: 'Acme\0Corp' })).success).toBe(false);
    expect(registrationSchema.safeParse(buildValidInput({ companyName: 'Acme\uD800Corp' })).success).toBe(false);

    expect(registrationSchema.safeParse(buildValidInput({ companyName: '  AB  ' })).success).toBe(true);
    expect(registrationSchema.safeParse(buildValidInput({ companyName: '🏢'.repeat(150) })).success).toBe(true);
  });

  test('enforces fullName boundaries (2-100 Unicode code points after trim) and rejects NUL/malformed Unicode', () => {
    expect(registrationSchema.safeParse(buildValidInput({ fullName: ' A ' })).success).toBe(false);
    expect(registrationSchema.safeParse(buildValidInput({ fullName: 'B'.repeat(101) })).success).toBe(false);
    expect(registrationSchema.safeParse(buildValidInput({ fullName: 'Alice\0User' })).success).toBe(false);
    expect(registrationSchema.safeParse(buildValidInput({ fullName: 'Alice\uDFFFUser' })).success).toBe(false);

    expect(registrationSchema.safeParse(buildValidInput({ fullName: '  Al  ' })).success).toBe(true);
    expect(registrationSchema.safeParse(buildValidInput({ fullName: '🧑'.repeat(100) })).success).toBe(true);
  });

  test('enforces password Unicode code-point boundaries (8-128) and preserves NFC vs NFD cleanly', () => {
    // 7 emojis = 14 UTF-16 units, 7 code points -> must fail
    const sevenEmojis = '🔐'.repeat(7);
    expect(
      registrationSchema.safeParse(buildValidInput({ password: sevenEmojis, confirmPassword: sevenEmojis }))
        .success
    ).toBe(false);

    // 8 emojis = 8 code points -> must pass
    const eightEmojis = '🔐'.repeat(8);
    expect(
      registrationSchema.safeParse(buildValidInput({ password: eightEmojis, confirmPassword: eightEmojis }))
        .success
    ).toBe(true);

    // 128 emojis -> must pass
    const maxEmojis = '🔐'.repeat(128);
    expect(
      registrationSchema.safeParse(buildValidInput({ password: maxEmojis, confirmPassword: maxEmojis }))
        .success
    ).toBe(true);

    // 129 emojis -> must fail
    const overMaxEmojis = '🔐'.repeat(129);
    expect(
      registrationSchema.safeParse(buildValidInput({ password: overMaxEmojis, confirmPassword: overMaxEmojis }))
        .success
    ).toBe(false);

    // Unpaired surrogate in password rejected
    expect(
      registrationSchema.safeParse(
        buildValidInput({ password: 'Valid\uD800Pass123', confirmPassword: 'Valid\uD800Pass123' })
      ).success
    ).toBe(false);

    // NFC vs NFD mismatch rejected by confirmPassword comparison (not silently normalized)
    const nfc = 'caf\u00e9-passphrase';
    const nfd = 'cafe\u0301-passphrase';
    expect(
      registrationSchema.safeParse(buildValidInput({ password: nfc, confirmPassword: nfd })).success
    ).toBe(false);
  });

  test('rejects password confirmation mismatch (exact whitespace/case check)', () => {
    const res = registrationSchema.safeParse(
      buildValidInput({ password: 'Password123', confirmPassword: 'Password123 ' })
    );
    expect(res.success).toBe(false);
    expect(res.error.issues[0].path).toEqual(['confirmPassword']);
  });

  test.each([false, 'true', 1, 0, null, 'yes'])(
    'requires strictly boolean true for acceptTerms (rejects %p)',
    (badTerms) => {
      const res = registrationSchema.safeParse(buildValidInput({ acceptTerms: badTerms }));
      expect(res.success).toBe(false);
    }
  );

  test('regression: preserves exact approved email validation policy and bounds (<= 254 chars)', () => {
    expect(REGISTRATION_VALIDATION_LIMITS.emailMaxLength).toBe(254);

    // Accepted canonical/enterprise formats
    for (const good of [
      'user@example.com',
      'user.name+ops@sub.company.co.uk',
      'owner@example.test',
      `${'a'.repeat(64)}@${'b'.repeat(60)}.com`,
    ]) {
      expect(isValidRegistrationEmail(good)).toBe(true);
      expect(registrationSchema.safeParse(buildValidInput({ email: `  ${good.toUpperCase()}  ` })).success).toBe(
        true
      );
    }

    // Rejected formats
    for (const bad of [
      '',
      'plainaddress',
      '@missinglocal.com',
      'user@localhost',
      'user@domain.c',
      'user name@domain.com',
      'user..dot@domain.com',
      '.user@domain.com',
      'user.@domain.com',
      'user@sub..domain.com',
      `${'a'.repeat(65)}@domain.com`,
      `${'a'.repeat(60)}@${'b'.repeat(190)}.com`,
      'alice\0@example.com',
      'alice\uD800@example.com',
    ]) {
      expect(registrationSchema.safeParse(buildValidInput({ email: bad })).success).toBe(false);
    }
  });

  test.each([
    ['companyName', [123, true, null, {}, ['Acme']]],
    ['fullName', [123, false, null, {}, ['Alice']]],
    ['email', [123, true, null, {}, ['alice@example.com']]],
    ['password', [123, true, null, {}, ['Pass123!']]],
    ['confirmPassword', [123, false, null, {}, ['Pass123!']]],
  ])('rejects non-string types for required string field: %s', (field, badValues) => {
    for (const badValue of badValues) {
      const result = registrationSchema.safeParse(buildValidInput({ [field]: badValue }));
      expect(result.success).toBe(false);
      expect(result.error.issues.some((i) => i.path[0] === field)).toBe(true);
    }
  });

  test('accepts exact 254-character valid email and rejects exact 255-character email satisfying label/TLD format', () => {
    // 64 + 1 (@) + 61 + 1 + 61 + 1 + 61 + 1 + 3 (com) = 254 chars, every label <= 61
    const exact254Email = `${'a'.repeat(64)}@${'b'.repeat(61)}.${'c'.repeat(61)}.${'d'.repeat(61)}.com`;
    expect(exact254Email.length).toBe(254);
    expect(isValidRegistrationEmail(exact254Email)).toBe(true);
    expect(registrationSchema.safeParse(buildValidInput({ email: exact254Email })).success).toBe(true);

    // 64 + 1 (@) + 62 + 1 + 61 + 1 + 61 + 1 + 3 (com) = 255 chars, every label <= 62
    const exact255Email = `${'a'.repeat(64)}@${'b'.repeat(62)}.${'c'.repeat(61)}.${'d'.repeat(61)}.com`;
    expect(exact255Email.length).toBe(255);
    expect(isValidRegistrationEmail(exact255Email)).toBe(false);
    expect(registrationSchema.safeParse(buildValidInput({ email: exact255Email })).success).toBe(false);
  });

  test('preserves NFC and NFD passwords identically when matching, while rejecting NFC vs NFD mismatch', () => {
    const nfc = 'caf\u00e9-OpsFlow-123';
    const nfd = 'cafe\u0301-OpsFlow-123';

    const nfcRes = registrationSchema.safeParse(
      buildValidInput({ password: nfc, confirmPassword: nfc })
    );
    expect(nfcRes.success).toBe(true);
    expect(nfcRes.data.password).toBe(nfc);

    const nfdRes = registrationSchema.safeParse(
      buildValidInput({ password: nfd, confirmPassword: nfd })
    );
    expect(nfdRes.success).toBe(true);
    expect(nfdRes.data.password).toBe(nfd);

    const mismatchRes = registrationSchema.safeParse(
      buildValidInput({ password: nfc, confirmPassword: nfd })
    );
    expect(mismatchRes.success).toBe(false);
    expect(mismatchRes.error.issues.some((i) => i.path[0] === 'confirmPassword')).toBe(true);
  });

  test('rejects actual JSON-parsed special own properties (__proto__, constructor, prototype) without prototype pollution', () => {
    const rawCombined =
      '{"companyName":"TechNova Solutions","fullName":"Alice Johnson","email":"alice@technova.example","password":"Secure Pass 123!","confirmPassword":"Secure Pass 123!","acceptTerms":true,"__proto__":{"polluted":"yes"},"constructor":"bad","prototype":"bad"}';
    const parsedCombined = JSON.parse(rawCombined);

    const resCombined = registrationSchema.safeParse(parsedCombined);
    expect(resCombined.success).toBe(false);
    expect(resCombined.error.issues.some((i) => i.code === 'unrecognized_keys')).toBe(true);
    expect(({}).polluted).toBeUndefined();

    for (const specialKey of ['__proto__', 'constructor', 'prototype']) {
      const jsonText = `{"companyName":"TechNova Solutions","fullName":"Alice Johnson","email":"alice@technova.example","password":"Secure Pass 123!","confirmPassword":"Secure Pass 123!","acceptTerms":true,"${specialKey}":{"polluted":"yes"}}`;
      const parsedSingle = JSON.parse(jsonText);
      const resSingle = registrationSchema.safeParse(parsedSingle);
      expect(resSingle.success).toBe(false);
      expect(resSingle.error.issues.some((i) => i.code === 'unrecognized_keys')).toBe(true);
    }

    // Non-enumerable own `constructor` property must also be rejected
    const withNonEnum = buildValidInput();
    Object.defineProperty(withNonEnum, 'constructor', { value: 'stealth', enumerable: false });
    const resNonEnum = registrationSchema.safeParse(withNonEnum);
    expect(resNonEnum.success).toBe(false);
    expect(resNonEnum.error.issues.some((i) => i.code === 'unrecognized_keys')).toBe(true);
    expect(({}).polluted).toBeUndefined();
  });
});
```

### 12. Backend/tests/registration.controller.test.js

- **Lines:** `260`
- **Bytes:** `8613`
- **SHA-256:** `bc73bf332e8150fea11e294a0a4350ab067a29f77e9e87c33633758eeee3c35c`

```javascript
import { jest } from '@jest/globals';
import { createRegistrationController } from '../src/controllers/registration.controller.js';
import {
  RegistrationError,
  REGISTRATION_ERROR_CODES,
} from '../src/services/registration.service.js';

function createMockResponse() {
  const res = {
    statusCode: null,
    jsonPayload: null,
    status: jest.fn((code) => {
      res.statusCode = code;
      return res;
    }),
    json: jest.fn((payload) => {
      res.jsonPayload = payload;
      return res;
    }),
  };
  return res;
}

describe('OpsFlow Registration Controller Unit Tests (Milestone B4.7)', () => {
  test('reads req.validatedBody, invokes service, and returns HTTP 201 envelope without credentials', async () => {
    const serviceResult = {
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        fullName: 'Alice Johnson',
        email: 'alice@technova.example',
        emailVerified: false,
      },
      organization: {
        id: '22222222-2222-4222-8222-222222222222',
        name: 'TechNova Solutions',
        slug: 'technova-solutions',
      },
      membership: {
        role: 'OWNER',
        status: 'ACTIVE',
      },
      nextAction: 'VERIFY_EMAIL',
    };

    const mockRegisterOrganization = jest.fn().mockResolvedValue(serviceResult);
    const controller = createRegistrationController({
      registerOrganizationFn: mockRegisterOrganization,
    });

    const validatedPayload = {
      companyName: 'TechNova Solutions',
      fullName: 'Alice Johnson',
      email: 'alice@technova.example',
      password: 'ValidPassword123',
      confirmPassword: 'ValidPassword123',
      acceptTerms: true,
    };

    const req = {
      body: { companyName: '  TechNova Solutions  ' },
      validatedBody: validatedPayload,
    };
    const res = createMockResponse();
    const next = jest.fn();

    await controller(req, res, next);

    expect(mockRegisterOrganization).toHaveBeenCalledTimes(1);
    expect(mockRegisterOrganization).toHaveBeenCalledWith(validatedPayload);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({
      success: true,
      message: 'Registration successful.',
      data: serviceResult,
    });
    expect(JSON.stringify(res.jsonPayload)).not.toContain('ValidPassword123');
    expect(JSON.stringify(res.jsonPayload)).not.toContain('passwordHash');
  });

  test('forwards RegistrationError to Express error handler via next(err)', async () => {
    const conflictErr = new RegistrationError(
      REGISTRATION_ERROR_CODES.REGISTRATION_CONFLICT,
      'Conflict occurred',
      409
    );
    const mockRegisterOrganization = jest.fn().mockRejectedValue(conflictErr);
    const controller = createRegistrationController({
      registerOrganizationFn: mockRegisterOrganization,
    });

    const req = { validatedBody: { companyName: 'Acme' } };
    const res = createMockResponse();
    const next = jest.fn();

    await controller(req, res, next);

    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith(conflictErr);
  });

  test('forwards unexpected service exceptions via next(err)', async () => {
    const unexpected = new Error('Simulated failure');
    const mockRegisterOrganization = jest.fn().mockRejectedValue(unexpected);
    const controller = createRegistrationController({
      registerOrganizationFn: mockRegisterOrganization,
    });

    const req = { validatedBody: { companyName: 'Acme' } };
    const res = createMockResponse();
    const next = jest.fn();

    await controller(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith(unexpected);
  });

  test('never falls back to unvalidated req.body when req.validatedBody is absent', async () => {
    const mockRegisterOrganization = jest.fn();
    const controller = createRegistrationController({
      registerOrganizationFn: mockRegisterOrganization,
    });

    const req = {
      body: {
        companyName: 'Bypass Attempt',
        email: 'bypass@example.test',
      },
    };
    const res = createMockResponse();
    const next = jest.fn();

    await controller(req, res, next);

    expect(mockRegisterOrganization).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0]).toBeInstanceOf(RegistrationError);
    expect(next.mock.calls[0][0].code).toBe(REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR);
  });

  test('explicitly projects ONLY approved 10 fields and strips unexpected top-level or nested properties (hashes, tokens, metadata)', async () => {
    const noisyResult = {
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        fullName: 'Alice Johnson',
        email: 'alice@technova.example',
        emailVerified: false,
        passwordHash: '$argon2id$leaked-hash',
        rawToken: 'raw-verification-secret',
        emailVerifiedAt: null,
      },
      organization: {
        id: '22222222-2222-4222-8222-222222222222',
        name: 'TechNova Solutions',
        slug: 'technova-solutions',
        internalNotes: 'internal-org-secret',
      },
      membership: {
        role: 'OWNER',
        status: 'ACTIVE',
        id: 'membership-internal-id',
        secretFlag: true,
      },
      nextAction: 'VERIFY_EMAIL',
      sessionToken: 'top-level-session-secret',
      internalMetadata: { traceId: 'abc' },
    };

    const controller = createRegistrationController({
      registerOrganizationFn: jest.fn().mockResolvedValue(noisyResult),
    });

    const req = { validatedBody: { companyName: 'TechNova Solutions' } };
    const res = createMockResponse();
    const next = jest.fn();

    await controller(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(201);
    expect(res.jsonPayload).toEqual({
      success: true,
      message: 'Registration successful.',
      data: {
        user: {
          id: '11111111-1111-4111-8111-111111111111',
          fullName: 'Alice Johnson',
          email: 'alice@technova.example',
          emailVerified: false,
        },
        organization: {
          id: '22222222-2222-4222-8222-222222222222',
          name: 'TechNova Solutions',
          slug: 'technova-solutions',
        },
        membership: {
          role: 'OWNER',
          status: 'ACTIVE',
        },
        nextAction: 'VERIFY_EMAIL',
      },
    });

    const serialized = JSON.stringify(res.jsonPayload);
    expect(serialized).not.toContain('passwordHash');
    expect(serialized).not.toContain('leaked-hash');
    expect(serialized).not.toContain('rawToken');
    expect(serialized).not.toContain('internalNotes');
    expect(serialized).not.toContain('secretFlag');
    expect(serialized).not.toContain('sessionToken');
    expect(serialized).not.toContain('internalMetadata');
  });

  test.each([
    null,
    undefined,
    'invalid',
    {},
    { user: null, organization: {}, membership: {}, nextAction: 'VERIFY_EMAIL' },
    {
      user: { id: 'u1', fullName: 'Alice', email: 'a@b.com', emailVerified: 'false' },
      organization: { id: 'o1', name: 'Org', slug: 'org' },
      membership: { role: 'OWNER', status: 'ACTIVE' },
      nextAction: 'VERIFY_EMAIL',
    },
    {
      user: { id: 'u1', fullName: 'Alice', email: 'a@b.com', emailVerified: false },
      organization: { id: 'o1', name: 'Org' },
      membership: { role: 'OWNER', status: 'ACTIVE' },
      nextAction: 'VERIFY_EMAIL',
    },
    {
      user: { id: 'u1', fullName: 'Alice', email: 'a@b.com', emailVerified: false },
      organization: { id: 'o1', name: 'Org', slug: 'org' },
      membership: { role: 'OWNER', status: 'ACTIVE' },
    },
  ])(
    'fails safely via next(RegistrationError) when service returns malformed shape %p',
    async (malformedResult) => {
      const controller = createRegistrationController({
        registerOrganizationFn: jest.fn().mockResolvedValue(malformedResult),
      });

      const req = { validatedBody: { companyName: 'TechNova Solutions' } };
      const res = createMockResponse();
      const next = jest.fn();

      await controller(req, res, next);

      expect(res.status).not.toHaveBeenCalled();
      expect(res.json).not.toHaveBeenCalled();
      expect(next).toHaveBeenCalledTimes(1);
      expect(next.mock.calls[0][0]).toBeInstanceOf(RegistrationError);
      expect(next.mock.calls[0][0].code).toBe(REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR);
    }
  );
});
```

### 13. Backend/tests/registration.api.test.js

- **Lines:** `355`
- **Bytes:** `12286`
- **SHA-256:** `6467698a8d6b727c10ea143de981f10de12a955b3410cdbcbdf29c26a6c8bdf6`

```javascript
import { jest } from '@jest/globals';
import request from 'supertest';
import defaultApp, { createApp } from '../src/app.js';
import { createAuthRouter } from '../src/routes/auth.routes.js';
import {
  RegistrationError,
  REGISTRATION_ERROR_CODES,
} from '../src/services/registration.service.js';

function buildHttpPayload(overrides = {}) {
  return {
    companyName: '  TechNova Solutions  ',
    fullName: '  Alice Johnson  ',
    email: '  Alice@TechNova.Example  ',
    password: '  Valid Passphrase 123  ',
    confirmPassword: '  Valid Passphrase 123  ',
    acceptTerms: true,
    ...overrides,
  };
}

describe('OpsFlow Registration HTTP API Tests (Milestone B4.7)', () => {
  test('POST /api/auth/register returns HTTP 201 with exact success envelope and normalized data via controlled service double', async () => {
    const fakeServiceResult = {
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        fullName: 'Alice Johnson',
        email: 'alice@technova.example',
        emailVerified: false,
      },
      organization: {
        id: '22222222-2222-4222-8222-222222222222',
        name: 'TechNova Solutions',
        slug: 'technova-solutions',
      },
      membership: {
        role: 'OWNER',
        status: 'ACTIVE',
      },
      nextAction: 'VERIFY_EMAIL',
    };

    const mockRegisterOrganization = jest.fn().mockResolvedValue(fakeServiceResult);
    const app = createApp({
      authRouter: createAuthRouter({ registerOrganizationFn: mockRegisterOrganization }),
    });

    const res = await request(app)
      .post('/api/auth/register')
      .send(buildHttpPayload())
      .expect('Content-Type', /json/)
      .expect(201);

    expect(mockRegisterOrganization).toHaveBeenCalledTimes(1);
    expect(mockRegisterOrganization).toHaveBeenCalledWith({
      companyName: 'TechNova Solutions',
      fullName: 'Alice Johnson',
      email: 'alice@technova.example',
      password: '  Valid Passphrase 123  ',
      confirmPassword: '  Valid Passphrase 123  ',
      acceptTerms: true,
    });

    expect(res.body).toEqual({
      success: true,
      message: 'Registration successful.',
      data: fakeServiceResult,
    });
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  test('invalid requests return HTTP 400 VALIDATION_ERROR without reaching service, hashing, or DB', async () => {
    const mockRegisterOrganization = jest.fn();
    const app = createApp({
      authRouter: createAuthRouter({ registerOrganizationFn: mockRegisterOrganization }),
    });

    const res = await request(app)
      .post('/api/auth/register')
      .send(
        buildHttpPayload({
          companyName: 'X',
          email: 'invalid-email',
          confirmPassword: 'mismatch-password',
          acceptTerms: false,
          role: 'OWNER',
        })
      )
      .expect('Content-Type', /json/)
      .expect(400);

    expect(mockRegisterOrganization).not.toHaveBeenCalled();
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.message).toBe('Please check your registration details.');
    expect(res.body.errors).toEqual(
      expect.arrayContaining([
        { field: 'email', message: 'Please provide a valid email address.' },
        { field: 'body', message: 'Unexpected fields are not allowed.' },
      ])
    );
    expect(res.body.stack).toBeUndefined();

    // Attacker-supplied key name "role" must not be echoed in validation errors
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain('"role"');
    expect(serialized).not.toContain('Valid Passphrase 123');
    expect(serialized).not.toContain('mismatch-password');
  });

  test('returns exact B4.3 validation error response contract for single invalid email field', async () => {
    const mockRegisterOrganization = jest.fn();
    const app = createApp({
      authRouter: createAuthRouter({ registerOrganizationFn: mockRegisterOrganization }),
    });

    const res = await request(app)
      .post('/api/auth/register')
      .send(buildHttpPayload({ email: 'not-an-email' }))
      .expect('Content-Type', /json/)
      .expect(400);

    expect(mockRegisterOrganization).not.toHaveBeenCalled();
    expect(res.body).toEqual({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Please check your registration details.',
      errors: [
        {
          field: 'email',
          message: 'Please provide a valid email address.',
        },
      ],
    });
  });

  test('rejects raw JSON special own properties (__proto__, constructor, prototype) without polluting Object.prototype', async () => {
    const mockRegisterOrganization = jest.fn();
    const app = createApp({
      authRouter: createAuthRouter({ registerOrganizationFn: mockRegisterOrganization }),
    });

    const rawBody =
      '{"companyName":"TechNova Solutions","fullName":"Alice Johnson","email":"alice@technova.example","password":"  Valid Passphrase 123  ","confirmPassword":"  Valid Passphrase 123  ","acceptTerms":true,"__proto__":{"pollutedHttp":true},"constructor":"bad","prototype":"bad"}';

    const res = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send(rawBody)
      .expect('Content-Type', /json/)
      .expect(400);

    expect(mockRegisterOrganization).not.toHaveBeenCalled();
    expect(res.body).toEqual({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Please check your registration details.',
      errors: [
        {
          field: 'body',
          message: 'Unexpected fields are not allowed.',
        },
      ],
    });
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain('__proto__');
    expect(serialized).not.toContain('constructor');
    expect(serialized).not.toContain('prototype');
    expect(({}).pollutedHttp).toBeUndefined();
  });

  test('duplicate conflicts (REGISTRATION_CONFLICT) return HTTP 409 with generic conflict message and no stack', async () => {
    const mockRegisterOrganization = jest.fn().mockRejectedValue(
      new RegistrationError(
        REGISTRATION_ERROR_CODES.REGISTRATION_CONFLICT,
        'Detailed internal email@secret uq_users_email text',
        409
      )
    );
    const app = createApp({
      authRouter: createAuthRouter({ registerOrganizationFn: mockRegisterOrganization }),
    });

    const res = await request(app)
      .post('/api/auth/register')
      .send(buildHttpPayload())
      .expect('Content-Type', /json/)
      .expect(409);

    expect(res.body).toEqual({
      success: false,
      code: 'REGISTRATION_CONFLICT',
      message: 'Unable to complete registration.',
    });
    expect(res.body.stack).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain('uq_users_email');
    expect(JSON.stringify(res.body)).not.toContain('email@secret');
  });

  test('unexpected internal failures return sanitized HTTP 500 without SQL, credentials, or stack traces', async () => {
    const mockRegisterOrganization = jest.fn().mockRejectedValue(
      new Error('postgresql://opsflow_app:Secret123@localhost:5432/opsflow_dev SELECT * FROM users')
    );
    const app = createApp({
      authRouter: createAuthRouter({ registerOrganizationFn: mockRegisterOrganization }),
    });

    const res = await request(app)
      .post('/api/auth/register')
      .send(buildHttpPayload())
      .expect('Content-Type', /json/)
      .expect(500);

    expect(res.body).toEqual({
      success: false,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected internal error occurred',
    });
    expect(res.body.stack).toBeUndefined();
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain('Secret123');
    expect(serialized).not.toContain('opsflow_dev');
    expect(serialized).not.toContain('SELECT');
  });

  test('does NOT trust arbitrary error objects solely because they have statusCode or code properties', async () => {
    const spoofedError = {
      statusCode: 403,
      status: 403,
      code: 'SPOOFED_CLIENT_CODE',
      message: 'Attacker spoofed internal error message',
      stack: 'Error: fake stack',
    };
    const mockRegisterOrganization = jest.fn().mockRejectedValue(spoofedError);
    const app = createApp({
      authRouter: createAuthRouter({ registerOrganizationFn: mockRegisterOrganization }),
    });

    const res = await request(app)
      .post('/api/auth/register')
      .send(buildHttpPayload())
      .expect('Content-Type', /json/)
      .expect(500);

    expect(res.body).toEqual({
      success: false,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected internal error occurred',
    });
    expect(res.body.stack).toBeUndefined();
  });

  test('handles malformed JSON cleanly with HTTP 400 on /api/auth/register', async () => {
    const res = await request(defaultApp)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send('{"companyName": invalidJson}')
      .expect('Content-Type', /json/)
      .expect(400);

    expect(res.body).toEqual({
      success: false,
      message: 'Malformed JSON payload in request body',
    });
  });

  test('enforces existing 100kb JSON and urlencoded body size limits with HTTP 413', async () => {
    const hugeCompanyName = 'A'.repeat(150 * 1024);
    const jsonRes = await request(defaultApp)
      .post('/api/auth/register')
      .send(buildHttpPayload({ companyName: hugeCompanyName }))
      .expect('Content-Type', /json/)
      .expect(413);

    expect(jsonRes.body).toEqual({
      success: false,
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Request payload exceeds size limit',
    });

    const formRes = await request(defaultApp)
      .post('/api/auth/register')
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .send(`companyName=${hugeCompanyName}`)
      .expect('Content-Type', /json/)
      .expect(413);

    expect(formRes.body).toEqual({
      success: false,
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Request payload exceeds size limit',
    });
  });

  test('returns sanitized HTTP 500 for spoofed Prisma and spoofed body-parser errors', async () => {
    const spoofCases = [
      { name: 'PrismaClientKnownRequestError', code: 'P2002', message: 'Spoofed DB secret' },
      { type: 'entity.too.large', status: 413, statusCode: 413, message: 'Spoofed size error' },
    ];

    for (const spoofErr of spoofCases) {
      const app = createApp({
        authRouter: createAuthRouter({
          registerOrganizationFn: jest.fn().mockRejectedValue(spoofErr),
        }),
      });

      const res = await request(app)
        .post('/api/auth/register')
        .send(buildHttpPayload())
        .expect(500);

      expect(res.body).toEqual({
        success: false,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected internal error occurred',
      });
    }
  });

  test('returns 404 JSON for unsupported methods and unknown /api/auth routes', async () => {
    const getRes = await request(defaultApp)
      .get('/api/auth/register')
      .expect('Content-Type', /json/)
      .expect(404);
    expect(getRes.body).toEqual({
      success: false,
      message: 'Resource not found: GET /api/auth/register',
    });

    const unknownRes = await request(defaultApp)
      .post('/api/auth/nonexistent')
      .send({})
      .expect('Content-Type', /json/)
      .expect(404);
    expect(unknownRes.body).toEqual({
      success: false,
      message: 'Resource not found: POST /api/auth/nonexistent',
    });
  });

  test('preserves existing /api/health endpoint, CORS, and Helmet security headers', async () => {
    const res = await request(defaultApp)
      .get('/api/health')
      .set('Origin', 'http://localhost:3000')
      .expect('Content-Type', /json/)
      .expect(200);

    expect(res.body).toHaveProperty('success', true);
    expect(res.body).toHaveProperty('message', 'OpsFlow API is running');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
  });
});
```

### 14. Backend/tests/integration/registration.api.integration.test.js

- **Lines:** `328`
- **Bytes:** `11115`
- **SHA-256:** `82534941f16e12791da90baf66a85a70a72d6947ab5ed35b3e71b5912346b5bf`

```javascript
import crypto from 'crypto';
import request from 'supertest';
import { MembershipRole, MembershipStatus } from '@prisma/client';
import app from '../../src/app.js';
import { disconnectDatabase } from '../../src/config/database.js';
import { verifyPassword } from '../../src/utils/password.js';
import { setupTestDatabase, disconnectTestDatabase } from './helpers/testDatabase.js';
import {
  cleanTrackedRecords,
  verifyNoUnexpectedPreExistingRecords,
  verifyAllTablesEmpty,
  trackRecord,
} from './helpers/cleanup.js';

function uniqueTag() {
  return crypto.randomBytes(4).toString('hex').toLowerCase();
}

function buildApiPayload(tag, overrides = {}) {
  return {
    companyName: `  TechNova API ${tag}  `,
    fullName: `  Alice API ${tag}  `,
    email: `  Alice.API.${tag}@Example.Test  `,
    password: `  OpsFlow-HTTP-${tag}!  `,
    confirmPassword: `  OpsFlow-HTTP-${tag}!  `,
    acceptTerms: true,
    ...overrides,
  };
}

/**
 * Tracks created user, organization, and membership IDs deterministically:
 * 1. Captures user/organization IDs from HTTP body immediately BEFORE assertions.
 * 2. Performs narrowly scoped lookup using ONLY unique per-test identifiers (`emails`,
 *    `slugPrefixes`) so records committed even after unexpected controller/HTTP failures
 *    are still discovered and cleaned safely without ever touching unrelated records.
 * 3. Preserves and surfaces lookup errors after capturing every discovered ID.
 */
async function trackApiResponseRecords(
  prisma,
  responseBody,
  { emails = [], slugPrefixes = [] } = {}
) {
  const userIds = new Set();
  const organizationIds = new Set();

  const bodyUserId = responseBody?.data?.user?.id;
  const bodyOrganizationId = responseBody?.data?.organization?.id;

  if (typeof bodyOrganizationId === 'string' && bodyOrganizationId.length > 0) {
    organizationIds.add(bodyOrganizationId);
    trackRecord('organizations', bodyOrganizationId);
  }
  if (typeof bodyUserId === 'string' && bodyUserId.length > 0) {
    userIds.add(bodyUserId);
    trackRecord('users', bodyUserId);
  }

  const normalizedEmails = emails
    .filter((e) => typeof e === 'string' && e.length > 0)
    .map((e) => e.trim().toLowerCase());

  if (normalizedEmails.length > 0) {
    const matchedUsers = await prisma.user.findMany({
      where: { email: { in: normalizedEmails } },
      select: { id: true },
    });
    for (const user of matchedUsers) {
      userIds.add(user.id);
      trackRecord('users', user.id);
    }
  }

  for (const prefix of slugPrefixes) {
    if (typeof prefix !== 'string' || prefix.length === 0) continue;
    const matchedOrgs = await prisma.organization.findMany({
      where: { slug: { startsWith: prefix } },
      select: { id: true },
    });
    for (const org of matchedOrgs) {
      organizationIds.add(org.id);
      trackRecord('organizations', org.id);
    }
  }

  if (userIds.size > 0 || organizationIds.size > 0) {
    const memberships = await prisma.membership.findMany({
      where: {
        OR: [
          ...(userIds.size > 0 ? [{ userId: { in: Array.from(userIds) } }] : []),
          ...(organizationIds.size > 0
            ? [{ organizationId: { in: Array.from(organizationIds) } }]
            : []),
        ],
      },
      select: { id: true },
    });

    for (const membership of memberships) {
      trackRecord('memberships', membership.id);
    }
  }
}

describe('Registration HTTP API PostgreSQL Integration Tests (Milestone B4.7)', () => {
  let prisma;

  beforeAll(async () => {
    prisma = await setupTestDatabase();
    await verifyNoUnexpectedPreExistingRecords(prisma);
  });

  afterEach(async () => {
    await cleanTrackedRecords(prisma);
  });

  afterAll(async () => {
    const errors = [];
    try {
      await cleanTrackedRecords(prisma);
      await verifyAllTablesEmpty(prisma);
    } catch (err) {
      errors.push(err);
    } finally {
      try {
        await disconnectDatabase();
      } catch (err) {
        errors.push(err);
      }
      try {
        await disconnectTestDatabase();
      } catch (err) {
        errors.push(err);
      }
    }

    if (errors.length > 0) {
      throw new Error(errors.map((e) => e?.message || String(e)).join('\n'));
    }
  });

  test('POST /api/auth/register creates 1 User, 1 Organization, 1 OWNER/ACTIVE Membership with real Argon2id hash and zero tokens/sessions', async () => {
    const tag = uniqueTag();
    const exactPassword = `  OpsFlow-HTTP-${tag}!  `;
    const email = `alice.api.${tag}@example.test`;

    const res = await request(app)
      .post('/api/auth/register')
      .send(
        buildApiPayload(tag, {
          password: exactPassword,
          confirmPassword: exactPassword,
        })
      );

    await trackApiResponseRecords(prisma, res.body, {
      emails: [email],
      slugPrefixes: [`technova-api-${tag}`],
    });

    expect(res.headers['content-type']).toMatch(/json/);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      success: true,
      message: 'Registration successful.',
      data: {
        user: {
          id: expect.any(String),
          fullName: `Alice API ${tag}`,
          email,
          emailVerified: false,
        },
        organization: {
          id: expect.any(String),
          name: `TechNova API ${tag}`,
          slug: `technova-api-${tag}`,
        },
        membership: {
          role: MembershipRole.OWNER,
          status: MembershipStatus.ACTIVE,
        },
        nextAction: 'VERIFY_EMAIL',
      },
    });

    expect(res.body.data.user).not.toHaveProperty('passwordHash');
    expect(res.headers['set-cookie']).toBeUndefined();

    // Verify PostgreSQL records
    expect(await prisma.user.count()).toBe(1);
    expect(await prisma.organization.count()).toBe(1);
    expect(await prisma.membership.count()).toBe(1);

    const dbUser = await prisma.user.findUnique({ where: { id: res.body.data.user.id } });
    expect(dbUser).not.toBeNull();
    expect(dbUser.emailVerifiedAt).toBeNull();
    expect(dbUser.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await verifyPassword(dbUser.passwordHash, exactPassword)).toBe(true);

    // Ensure no sessions, auth tokens, or invitations exist
    expect(await prisma.session.count()).toBe(0);
    expect(await prisma.authToken.count()).toBe(0);
    expect(await prisma.invitation.count()).toBe(0);
  });

  test('duplicate normalized email via HTTP returns exact 409 REGISTRATION_CONFLICT without partial records', async () => {
    const tag = uniqueTag();
    const normalizedEmail = `dup.api.${tag}@example.test`;

    const firstRes = await request(app)
      .post('/api/auth/register')
      .send(buildApiPayload(tag, { email: normalizedEmail }));

    await trackApiResponseRecords(prisma, firstRes.body, {
      emails: [normalizedEmail],
      slugPrefixes: [`technova-api-${tag}`, `second-org-${tag}`],
    });
    expect(firstRes.status).toBe(201);

    const secondRes = await request(app)
      .post('/api/auth/register')
      .send(
        buildApiPayload(tag, {
          companyName: `Second Org ${tag}`,
          email: `  DUP.API.${tag.toUpperCase()}@EXAMPLE.TEST  `,
        })
      );

    await trackApiResponseRecords(prisma, secondRes.body, {
      emails: [normalizedEmail],
      slugPrefixes: [`technova-api-${tag}`, `second-org-${tag}`],
    });

    expect(secondRes.status).toBe(409);
    expect(secondRes.body).toEqual({
      success: false,
      code: 'REGISTRATION_CONFLICT',
      message: 'Unable to complete registration.',
    });
    expect(secondRes.body.stack).toBeUndefined();

    // Only 1 user, 1 organization, and 1 membership should exist
    expect(await prisma.user.count()).toBe(1);
    expect(await prisma.organization.count()).toBe(1);
    expect(await prisma.membership.count()).toBe(1);
  });

  test('duplicate organization names via HTTP receive deterministic unique suffixed slugs', async () => {
    const tag = uniqueTag();
    const sharedCompany = `TechNova Shared ${tag}`;
    const email1 = `one.${tag}@example.test`;
    const email2 = `two.${tag}@example.test`;

    const res1 = await request(app)
      .post('/api/auth/register')
      .send(buildApiPayload(tag, { companyName: sharedCompany, email: email1 }));
    await trackApiResponseRecords(prisma, res1.body, {
      emails: [email1, email2],
      slugPrefixes: [`technova-shared-${tag}`],
    });
    expect(res1.status).toBe(201);

    const res2 = await request(app)
      .post('/api/auth/register')
      .send(buildApiPayload(tag, { companyName: sharedCompany, email: email2 }));
    await trackApiResponseRecords(prisma, res2.body, {
      emails: [email1, email2],
      slugPrefixes: [`technova-shared-${tag}`],
    });
    expect(res2.status).toBe(201);

    expect(res1.body.data.organization.slug).toBe(`technova-shared-${tag}`);
    expect(res2.body.data.organization.slug).toBe(`technova-shared-${tag}-2`);
    expect(await prisma.organization.count()).toBe(2);
  });

  test('invalid HTTP requests and special JSON properties return 400 and create zero database records across all 6 tables', async () => {
    const tag = uniqueTag();
    const email1 = `bad.${tag}@example.test`;

    const invalidRes = await request(app)
      .post('/api/auth/register')
      .send(
        buildApiPayload(tag, {
          email: 'bad-email',
          acceptTerms: false,
          role: 'OWNER',
        })
      );

    await trackApiResponseRecords(prisma, invalidRes.body, {
      emails: [email1, `alice.api.${tag}@example.test`],
      slugPrefixes: [`technova-api-${tag}`],
    });

    expect(invalidRes.status).toBe(400);
    expect(invalidRes.body.success).toBe(false);
    expect(invalidRes.body.code).toBe('VALIDATION_ERROR');
    expect(invalidRes.body.message).toBe('Please check your registration details.');
    expect(Array.isArray(invalidRes.body.errors)).toBe(true);

    const specialPropsPayload = `{"companyName":"TechNova API ${tag}","fullName":"Alice API ${tag}","email":"${email1}","password":"  OpsFlow-HTTP-${tag}!  ","confirmPassword":"  OpsFlow-HTTP-${tag}!  ","acceptTerms":true,"__proto__":{"polluted":true},"constructor":"bad","prototype":"bad"}`;
    const specialRes = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send(specialPropsPayload);

    await trackApiResponseRecords(prisma, specialRes.body, {
      emails: [email1],
      slugPrefixes: [`technova-api-${tag}`],
    });

    expect(specialRes.status).toBe(400);
    expect(specialRes.body).toEqual({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Please check your registration details.',
      errors: [{ field: 'body', message: 'Unexpected fields are not allowed.' }],
    });

    expect(await prisma.user.count()).toBe(0);
    expect(await prisma.organization.count()).toBe(0);
    expect(await prisma.membership.count()).toBe(0);
    expect(await prisma.session.count()).toBe(0);
    expect(await prisma.authToken.count()).toBe(0);
    expect(await prisma.invitation.count()).toBe(0);
  });
});
```

## 8. Outstanding clarification — CR-01 through CR-06

### CR-01 — Git verification

Actual terminal output from `Backend` is reproduced in **Section 2 (Git verification evidence)** above:
- Branch & remote tracking: `## feature/auth-registration...origin/feature/auth-registration`.
- Committed HEAD: `d9a2013 feat(auth): implement secure Argon2id password hashing`.
- Tracked modifications: `Backend/src/app.js` and `Backend/src/middleware/errorHandler.js` (`2 files changed, 282 insertions(+), 76 deletions(-)`).
- `git diff --check`: exited `0` with zero whitespace errors.
- Untracked B4.5, B4.6, and B4.7 files/directories remain untracked (`??`), clearly separated from tracked modifications.

### CR-02 — Safe logging

Safe server error logging in the error-handling path uses two functions:
1. `buildSafeLogContext(req, parserKind)` in `Backend/src/middleware/errorHandler.js`:
   - Validates `req?.method` against `ALLOWED_LOG_METHODS` (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`, `HEAD`), defaulting to `'UNKNOWN_METHOD'`.
   - When `parserKind` is set via `trustedBodyParserErrors.get(err)`, returns `routeLabel: 'body-parser:' + parserKind`.
   - Otherwise inspects `req?.route?.path` (stripping any `'?'` suffix) and prepends `req.baseUrl` only when `SAFE_STATIC_BASE_URLS.has(req.baseUrl)` (`''`, `'/api'`, `'/api/auth'`).
   - When no Express route matched (`!req?.route?.path`), returns `routeLabel: 'unmatched-route'`.
   - Never reads or logs `req.originalUrl`, `req.url`, `req.query`, `req.body`, `req.headers`, or `req.cookies`.
2. `sanitizeDatabaseErrorMessage(err)` in `Backend/src/config/database.js`:
   - Classifies errors through explicit conditions (`57014`/statement timeout, authentication failed, `ECONNREFUSED`, `ETIMEDOUT`, pool timeout, `P2002`, `P2025`, `EADDRINUSE`, draining/disconnected, pool closed, verification timeout, cleanup failed) and returns only fixed hardcoded diagnostic strings or the fallback `'Database operation failed'`, never echoing arbitrary dependency messages, URLs, credentials, SQL, or stack traces.

### CR-03 — Middleware backward compatibility

Based strictly on `Backend/src/middleware/validateRequest.js`:
1. `validateRequest(schema)`:
   - `options` defaults to `{}`. `resolveMiddlewarePolicy({})` sees neither a registered policy nor any custom policy keys (`hasCustomPolicyFields === false`), so it selects `DEFAULT_VALIDATION_POLICY`.
   - `DEFAULT_VALIDATION_POLICY` sets `summaryMessage: 'Please check your submitted details.'`, `allowedFields: []` (empty), and `allowedRootMessages: ['Request body must be a valid JSON object.', 'Unexpected fields are not allowed.', 'Invalid request payload.']`.
   - On validation failure, `mapZodIssueWithPolicy` requires `path.length === 1 && typeof path[0] === 'string' && policyLookup.allowedFieldsSet.has(path[0])`. Since `allowedFieldsSet` is empty, all field-level Zod issues map to `{ field: 'body', message: 'Invalid request payload.' }`, root type failures map to `'Request body must be a valid JSON object.'`, and unrecognized keys map to `'Unexpected fields are not allowed.'`.
2. `validateRequest(schema, { message: 'Custom validation summary.' })`:
   - Previous `options.message` summary customization **remains supported**: `options.message !== undefined` triggers `hasCustomPolicyFields = true` in `resolveMiddlewarePolicy(options)`, which calls `createValidationPolicy({ summaryMessage: options.summaryMessage ?? options.message, allowedFields: undefined, allowedFieldMessages: undefined, allowedRootMessages: undefined })`.
   - As a result, `summaryMessage` becomes `'Custom validation summary.'`, while `allowedFields` remains empty (`[]`). Thus custom summary text is honored while field-level paths and raw Zod field messages are still suppressed (`field: 'body'` only).
3. `validateRequest(schema, featureValidationPolicy)`:
   - If `featureValidationPolicy` was created with `createValidationPolicy(...)`, `registeredValidationPolicies.has(options)` is `true` and the registered policy is used directly, exposing only exact `allowedFields` and exact `allowedFieldMessages` / `allowedRootMessages` (falling back to `'Invalid field value.'` or `'Invalid request payload.'` on unapproved messages or unallowlisted/nested paths).
   - If a plain object created without `createValidationPolicy(...)` is passed to `validateRequest(schema, plainObj)`, `resolveMiddlewarePolicy` constructs a new registered policy reading only `summaryMessage`/`message`, `allowedFields`, `allowedFieldMessages`, and `allowedRootMessages`. Conversely, if an unregistered object is passed directly to `new RequestValidationError(msg, errors, unregisteredPolicy)`, `resolveTrustedPolicyLookup` rejects it and falls back to `DEFAULT_VALIDATION_POLICY`.

### CR-04 — Integration cleanup

Based on `Backend/tests/integration/registration.api.integration.test.js`:
- Per-test teardown (`afterEach`) calls `await cleanTrackedRecords(prisma)`.
- Suite teardown (`afterAll`) executes in the following order:
  1. Inside `try`: `await cleanTrackedRecords(prisma)`, followed by `await verifyAllTablesEmpty(prisma)`.
  2. Inside `finally`: `await disconnectDatabase()` inside its own `try/catch`, followed independently by `await disconnectTestDatabase()` inside its own `try/catch`.
  3. After `try/finally`: if `errors.length > 0`, throws `new Error(errors.map((e) => e?.message || String(e)).join('\n'))`.
- **Failure handling:**
  - If `cleanTrackedRecords(prisma)` throws, `verifyAllTablesEmpty(prisma)` is skipped, the error is pushed to `errors`, and `finally` still attempts both `disconnectDatabase()` and `disconnectTestDatabase()`.
  - If `verifyAllTablesEmpty(prisma)` throws, the error is pushed to `errors`, and `finally` still attempts both disconnections.
  - If `disconnectDatabase()` throws, its error is pushed to `errors`, and `disconnectTestDatabase()` is still attempted.
  - If `disconnectTestDatabase()` throws, its error is pushed to `errors`.
  - None of the cleanup or disconnect errors are swallowed; all recorded failures are rethrown together.

### CR-05 — HTTP 415 behavior

- In `Backend/src/middleware/errorHandler.js` (`opsFlowErrorHandler`), when `parserKind` is set via `trustedBodyParserErrors.get(err)` (meaning the error originated inside `createScopedBodyParser` wrapping `express.json({ limit: '100kb' })` or `express.urlencoded({ extended: true, limit: '100kb' })`), HTTP `415` (`{ success: false, code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Unsupported request content encoding or charset' }`) is returned when:
  - `err.type === 'charset.unsupported'`, OR
  - `err.type === 'encoding.unsupported'`, OR
  - `err.status === 415`.
- From `body-parser` (`2.4.0`), `charset.unsupported` and `encoding.unsupported` represent **unsupported `Content-Type` charset parameters or unsupported `Content-Encoding` headers** rejected by `express.json` / `express.urlencoded` while reading/decoding the request stream. This does **not** represent JSON-only `Content-Type` enforcement on `POST /api/auth/register`.
- **Existing test coverage:** Inspection of `Backend/tests/**/*.js` (`Select-String` for `415`, `charset.unsupported`, `encoding.unsupported`, and `UNSUPPORTED_MEDIA_TYPE`) found **0 existing tests** exercising HTTP `415`.

### CR-06 — Syntax-check count discrepancy

- `docs/milestone-b4-7-correction-report.md` states: `Syntax checks (node --check): 14 / 14 source and test JavaScript files exited 0.`
- In this workspace session's recorded execution log prior to generating `docs/milestone-b4-7-correction-report.md`, `node --check` was invoked over `14` files: the `13` B4.7 created/modified backend JS files (`src/validators/registration.validator.js`, `src/middleware/validateRequest.js`, `src/middleware/errorHandler.js`, `src/controllers/registration.controller.js`, `src/routes/auth.routes.js`, `src/services/registration.service.js`, `src/app.js`, `tests/registration.validator.test.js`, `tests/validateRequest.test.js`, `tests/errorHandler.test.js`, `tests/registration.controller.test.js`, `tests/registration.api.test.js`, `tests/integration/registration.api.integration.test.js`) **plus `tests/registration.service.test.js`** (the unmodified B4.6 service test file).
- Comparing against the `13`-file terminal output observed externally by Developer A: because Developer A's external terminal output is not stored in this workspace, the exact subset in Developer A's external terminal log is **marked unverified** against workspace files, while `Backend/tests/registration.service.test.js` is established by this session's recorded `node --check` command as the 14th file checked in the `14 / 14` run.

## 9. Report completeness verification

- **Requested files present:** `14 / 14` verified on disk.
- **Complete source blocks embedded:** `14 / 14` verified line-for-line against workspace files (`0` missing files, `0` omitted lines, `0` placeholders, `0` truncations).
- **Total included source lines:** `4045`
- **Checksum integrity:** All `14 / 14` workspace SHA-256 checksums re-verified unchanged after report creation.
- **Report file size & integrity:** Verified post-write on `docs/milestone-b4-7-final-source-review.md` without altering any workspace source, test, or prior milestone files.

## 10. Scope compliance and limitations

- **Strict read-only compliance:** Zero modifications were made to implementation source files, test files, prior milestone reports, `package.json`, lockfiles, `.env*`, Prisma schema/migrations, `Frontend/`, or Developer B files.
- **Git & test compliance:** No `git add`, `git commit`, `git push`, `git merge`, or branch switches were executed; automated test suites were not rerun (relying on Developer A's confirmed post-correction test baseline of `632` passing tests: `422` backend unit/API + `149` PostgreSQL integration + `61` frontend).
- **Known limitations carried forward without change:** No JSON-only `Content-Type` enforcement on `POST /api/auth/register` (`415` handles unsupported charset/content-encoding only), zero existing tests covering `415`, no public rate limiting, no email verification dispatch, no durable `acceptTerms` persistence, and account enumeration considerations on unauthenticated registration probes remain separate future work.
