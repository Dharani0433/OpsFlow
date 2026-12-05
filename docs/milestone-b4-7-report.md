# OpsFlow — Milestone B4.7: Registration API Implementation Report

**Project:** OpsFlow — Multi-tenant SaaS for Project, Issue & Incident Management
**Developer:** Developer A
**Working Branch:** `feature/auth-registration`
**Committed Checkpoint:** `d9a2013` (`feat(auth): implement secure Argon2id password hashing`)
**Milestone:** Phase 2.4, Milestone B4.7 — Public Organization Registration Endpoint (`POST /api/auth/register`)
**Date:** December 4, 2026
**Environment:** Windows | Node.js v24.12.0 | ES Modules | Express 5.3.0 | Zod 4.6.7 | PostgreSQL 18.6 | Prisma 7.10.1 (`@prisma/adapter-pg` 7.10.1, `pg` 8.23.1) | Jest 30.5.2 | Supertest 7.3.2

---

## 1. Executive Summary

Milestone B4.7 delivers the public multi-tenant organization registration HTTP API at `POST /api/auth/register`, connecting HTTP request parsing, consolidated Zod schema validation, controller delegation, the B4.6 transactional registration service, and hardened centralized error handling.

Key outcomes:
- Consolidated registration input validation into a single authoritative Zod schema (`Backend/src/validators/registration.validator.js`) shared by HTTP middleware and `Backend/src/services/registration.service.js`, eliminating validation drift while guaranteeing zero validation bypass on direct service calls.
- Implemented reusable `validateRequest(schema, options)` Express middleware (`Backend/src/middleware/validateRequest.js`) that enforces strict field allowlisting, sanitizes Zod issues, never reflects attacker-supplied field names or raw input values, and writes normalized input exclusively to `req.validatedBody`.
- Implemented dependency-injectable controller (`Backend/src/controllers/registration.controller.js`) and authentication router (`Backend/src/routes/auth.routes.js`), mounted cleanly in `Backend/src/app.js` at `/api/auth`.
- Hardened centralized `Backend/src/middleware/errorHandler.js` so trusted `RequestValidationError` and `RegistrationError` envelopes map explicitly, arbitrary objects carrying forged `statusCode`/`code` properties are never trusted, and stack traces or internal database details are never exposed.
- Verified with **390/390** backend unit tests across **13** suites (`12.461 s`), **149/149** guarded real-PostgreSQL integration tests across **22** suites (`35.294 s`) with zero residual database rows, and **61/61** frontend validation tests across **14** suites (`173.5958 ms`).

**Scope & Readiness Note:** All Milestone B4.7 functional, security-hygiene, and regression checks pass in controlled local development and test environments. This milestone should **not** be represented as production-ready without resolving remaining platform items (notably rate limiting, email verification token dispatch, durable terms acceptance tracking, and outstanding upstream Prisma transitive dependency advisories).

---

## 2. Initial Branch, Git State & Preserved Assets

- **Branch:** `feature/auth-registration` tracking `origin/feature/auth-registration` at committed checkpoint `d9a2013`.
- **Preserved B4.5 & B4.6 Deliverables:**
  - `Backend/src/utils/slug.js`
  - `Backend/tests/slug.test.js`
  - `docs/milestone-b4-5-report.md`
  - `Backend/tests/registration.service.test.js`
  - `Backend/tests/integration/registration.service.integration.test.js`
  - `docs/milestone-b4-6-report.md`
- **Preserved Untracked Asset Directories:** `docs/designs/`, `docs/screenshots/`.
- **Unmodified Protected Files:** `Backend/package.json`, `Backend/package-lock.json`, `Backend/prisma/schema.prisma`, applied migrations, `.env*`, `Frontend/`, and all Developer B modules.
- **Git Operations:** Zero staging, committing, pushing, merging, or branch switching was performed.

---

## 3. Authorized Files Created & Modified

### Created in B4.7
1. `Backend/src/validators/registration.validator.js` — Consolidated Zod v4.6.7 registration schema and Unicode-safe field validators (`registrationSchema`, `REGISTRATION_VALIDATION_LIMITS`, `isPlainObject`, `isWellFormedUnicode`, `countUnicodeCodePoints`, `isValidRegistrationEmail`).
2. `Backend/src/middleware/validateRequest.js` — Reusable validation middleware factory (`validateRequest`, `RequestValidationError`).
3. `Backend/src/controllers/registration.controller.js` — Thin HTTP controller (`createRegistrationController`, `registerController`).
4. `Backend/src/routes/auth.routes.js` — Authentication router (`createAuthRouter`, default `authRoutes`) registering `POST /register`.
5. `Backend/tests/registration.validator.test.js` — Unit tests for `registrationSchema` (`37` tests).
6. `Backend/tests/validateRequest.test.js` — Unit tests for `validateRequest` middleware and sanitization (`6` tests).
7. `Backend/tests/registration.controller.test.js` — Unit tests for controller isolation and error forwarding (`4` tests).
8. `Backend/tests/registration.api.test.js` — Supertest HTTP API contract tests with controlled service double (`9` tests).
9. `Backend/tests/integration/registration.api.integration.test.js` — End-to-end HTTP + real PostgreSQL 18.6 integration tests (`4` tests).
10. `docs/milestone-b4-7-report.md` — This milestone report.

### Modified in B4.7
1. `Backend/src/services/registration.service.js` — Consolidated `REGISTRATION_LIMITS` validation bounds and input parsing to import `registrationSchema` and `REGISTRATION_VALIDATION_LIMITS` directly from `../validators/registration.validator.js` without any validation-bypass flag or circular dependency. Existing public exports and contract were preserved (`43/43` existing service unit tests pass unchanged).
2. `Backend/src/middleware/errorHandler.js` — Added explicit handling for `RequestValidationError` (`400`) and `RegistrationError` (`400` / `409` / `500`), preserved malformed JSON (`400`), `entity.too.large` (`413`), and known Prisma errors (`503` / `409` / `404`), and eliminated untrusted `err.statusCode` trust and stack trace leakage.
3. `Backend/src/app.js` — Added `createApp(options = {})` factory alongside default `app` export and mounted `/api/auth` (`options.authRouter || authRoutes`) before `notFoundHandler` and `errorHandler`.

---

## 4. Validator Architecture & Consolidation Strategy

### Single Source of Truth (`Backend/src/validators/registration.validator.js`)
- `REGISTRATION_VALIDATION_LIMITS`:
  - `companyNameMinLength`: `2`, `companyNameMaxLength`: `150`
  - `fullNameMinLength`: `2`, `fullNameMaxLength`: `100`
  - `emailMaxLength`: `254`
  - `passwordMinLength`: `8`, `passwordMaxLength`: `128`
- **Root Validation:** Rejects non-plain objects (`null`, `undefined`, primitives, arrays, `Date`, custom instances) via `isPlainObject(val)`.
- **Strict Field Allowlist:** Uses `z.strictObject(...)` over exactly six fields (`companyName`, `fullName`, `email`, `password`, `confirmPassword`, `acceptTerms`). Any mass-assignment or privilege-escalation fields (e.g., `role`, `membershipRole`, `status`, `userId`, `organizationId`, `slug`, `passwordHash`, `emailVerified`, `emailVerifiedAt`) fail with `unrecognized_keys`.
- **Field Policies:**
  - `companyName` & `fullName`: Require well-formed UTF-16 without NUL (`\0`), validate length by Unicode code points (`countUnicodeCodePoints`) after `.trim()`, and return trimmed values.
  - `email`: Requires well-formed UTF-16 without NUL (`\0`), trims and lowercases, and delegates syntax validation to backtracking-safe `isValidRegistrationEmail` (preserving OpsFlow's approved local/domain/TLD constraints and 254-char maximum).
  - `password`: Never trimmed, lowercased, normalized (preserving NFC vs NFD cleanly), or truncated; validates well-formed UTF-16 and `8..128` Unicode code points.
  - `confirmPassword`: Required string, well-formed UTF-16, exact match (`data.password === data.confirmPassword`) mapped to path `['confirmPassword']`.
  - `acceptTerms`: Strictly `z.literal(true)` (rejects `false`, `"true"`, `1`, `0`, `null`, `"yes"`).

### Dependency Direction & Consolidation (Zero Circular Imports)
```
auth.routes.js
  ├──► validateRequest.js
  ├──► registration.validator.js ◄── registration.service.js
  └──► registration.controller.js ─────► registration.service.js
errorHandler.js
  ├──► validateRequest.js (RequestValidationError)
  └──► registration.service.js (RegistrationError, REGISTRATION_ERROR_CODES)
```
`registration.service.js` validates every invocation through `registrationSchema.safeParse(registrationData)` inside `validateAndNormalizeRegistrationInput`. Direct programmatic callers cannot bypass validation, and HTTP callers receive structured field-level diagnostics before controller/service execution or Argon2id hashing begins.

---

## 5. Middleware, Controller & Router Interfaces

### `Backend/src/middleware/validateRequest.js`
- `validateRequest(schema, options = {})`:
  - Calls `schema.safeParse(req?.body)` inside a guarded `try/catch` (unexpected validator exceptions forward to `errorHandler` as internal `500` errors, never misclassified as `400`).
  - Sanitizes and deduplicates Zod issues into `Array<{ field: string, message: string }>`:
    - `issue.code === 'unrecognized_keys'` always maps to `{ field: 'body', message: 'Unexpected fields are not allowed.' }` so attacker-injected key names are never echoed.
    - Root-level issues (`path.length === 0`) map safely to `field: 'body'`.
    - Field paths are allowlist-checked against `/^[a-zA-Z0-9_-]+$/`, falling back to `'body'` otherwise.
  - On failure, invokes `next(new RequestValidationError(summaryMessage, deduplicated))` without setting `req.validatedBody`.
  - On success, assigns `req.validatedBody = parseResult.data` and invokes `next()`.

### `Backend/src/controllers/registration.controller.js`
- `createRegistrationController({ registerOrganizationFn } = {})` & default `registerController`:
  - Verifies `req?.validatedBody` is present and an object (fails closed with internal `RegistrationError` if misconfigured middleware bypassed `validateRequest`; never reads unvalidated `req.body`).
  - Awaits `registerOrganizationFn(req.validatedBody)` and responds with HTTP `201` `{ success: true, message: 'Registration successful.', data: result }`.
  - Forwards any thrown error to `next(err)`.

### `Backend/src/routes/auth.routes.js` & `Backend/src/app.js`
- `createAuthRouter({ registerOrganizationFn } = {})` mounts `POST /register` with `[validateRequest(registrationSchema), registerHandler]`.
- `createApp({ authRouter } = {})` mounts `app.use('/api/auth', options.authRouter || authRoutes)` after security headers (`helmet`), explicit CORS, `100kb` JSON/URL-encoded parsers, and `/api` health routes, followed by `notFoundHandler` and `errorHandler`.

---

## 6. Request & Response Examples

### 1. Successful Registration — `201 Created`
**Request (`POST /api/auth/register`):**
```json
{
  "companyName": "  Acme Engineering Ltd.  ",
  "fullName": "  Ada Lovelace ",
  "email": "  Ada.Lovelace@Acme.DEV ",
  "password": "Correct!Horse99#Password",
  "confirmPassword": "Correct!Horse99#Password",
  "acceptTerms": true
}
```
**Response (`201`):**
```json
{
  "success": true,
  "message": "Registration successful.",
  "data": {
    "user": {
      "id": "uuid",
      "fullName": "Ada Lovelace",
      "email": "ada.lovelace@acme.dev",
      "emailVerified": false
    },
    "organization": {
      "id": "uuid",
      "name": "Acme Engineering Ltd.",
      "slug": "acme-engineering-ltd"
    },
    "membership": {
      "role": "OWNER",
      "status": "ACTIVE"
    },
    "nextAction": "VERIFY_EMAIL"
  }
}
```

### 2. Validation / Unexpected Field Failure — `400 Bad Request`
**Request:** Missing required field or injected `{ "role": "OWNER" }` alongside valid/invalid fields.
**Response (`400`):**
```json
{
  "success": false,
  "code": "VALIDATION_ERROR",
  "message": "Please check your registration details.",
  "errors": [
    {
      "field": "body",
      "message": "Unexpected fields are not allowed."
    }
  ]
}
```
*(Note: attacker key names such as `role`, `__proto__`, `constructor`, `prototype`, `<script>`, etc., are omitted from `errors`.)*

### 3. Duplicate Email or Slug Exhaustion Conflict — `409 Conflict`
**Response (`409`):**
```json
{
  "success": false,
  "code": "REGISTRATION_CONFLICT",
  "message": "Unable to complete registration."
}
```

### 4. Malformed JSON — `400 Bad Request`
**Response (`400`):**
```json
{
  "success": false,
  "message": "Malformed JSON payload in request body"
}
```

### 5. Oversized Payload (`> 100kb`) — `413 Payload Too Large`
**Response (`413`):**
```json
{
  "success": false,
  "code": "PAYLOAD_TOO_LARGE",
  "message": "Request payload exceeds size limit"
}
```

### 6. Unhandled / Untrusted Internal Errors — `500 Internal Server Error`
**Response (`500`):**
```json
{
  "success": false,
  "code": "INTERNAL_SERVER_ERROR",
  "message": "An unexpected internal error occurred"
}
```
*(No `stack`, raw Prisma errors, SQL fragments, passwords, or hashes are returned in any environment.)*

---

## 7. Error Handling Decisions & Discrepancy Resolution

Before B4.7, `Backend/src/middleware/errorHandler.js` had three gaps relative to the B4.7 API security contract:
1. Responses returned `{ success: false, message }` without `code` or validation `errors`.
2. Any thrown object with `err.statusCode` was trusted directly to dictate HTTP status codes.
3. Non-production responses included raw `stack` traces, and unknown error messages passed through `sanitizeDatabaseErrorMessage(err)` into HTTP responses.

**Resolution in `Backend/src/middleware/errorHandler.js`:**
- Retained existing `400` malformed JSON contract (`{ success: false, message: 'Malformed JSON payload in request body' }`) verified by `Backend/tests/health.test.js`.
- Updated `entity.too.large` (`413`) to include `code: 'PAYLOAD_TOO_LARGE'`.
- Mapped only trusted `instanceof RequestValidationError` (`400`) and `instanceof RegistrationError` (`400`, `409`, `500`) via explicit code allowlists.
- Classified explicit Prisma database error names/codes (`PrismaClientInitializationError` -> `503`, `PrismaClientKnownRequestError` `P2002` -> `409`, `P2025` -> `404`) with static safe messages.
- Forced all unknown or untrusted errors (even objects carrying forged `statusCode` or `code`) to return static HTTP `500` `{ success: false, code: 'INTERNAL_SERVER_ERROR', message: 'An unexpected internal error occurred' }` without `stack`.
- Preserved existing `notFoundHandler` (`404` `{ success: false, message: 'Resource not found: <METHOD> <URL>' }`).

---

## 8. Automated Test Results

All suites below were executed after all code and test edits completed.

### A. Targeted B4.7 Unit & API Suites
Command: `node --experimental-vm-modules node_modules/jest/bin/jest.js tests/registration.validator.test.js tests/validateRequest.test.js tests/registration.controller.test.js tests/registration.api.test.js --runInBand --verbose`

| Suite | Tests Passed | Status | Focus |
| :--- | :---: | :---: | :--- |
| `tests/validateRequest.test.js` | `6 / 6` | PASS | `req.validatedBody`, sanitized issues, root errors, no unknown-key reflection, validator fault safety, multi-schema reusability |
| `tests/registration.validator.test.js` | `37 / 37` | PASS | Plain-object checks, missing required fields, 10 unexpected-field/mass-assignment rejections, Unicode code-point bounds, NFC/NFD password preservation, strict `acceptTerms`, email policy regression |
| `tests/registration.controller.test.js` | `4 / 4` | PASS | `201` envelope without credentials, `RegistrationError` & unexpected exception forwarding, no `req.body` fallback |
| `tests/registration.api.test.js` | `9 / 9` | PASS | `POST /api/auth/register` `201`, `400 VALIDATION_ERROR`, `409 REGISTRATION_CONFLICT`, sanitized `500`, untrusted error `500`, malformed JSON `400`, `413` `100kb` limit, `404` routes/methods, `/api/health` + CORS + Helmet preservation |
| **B4.7 Unit/API Subtotal** | **`56 / 56`** | **PASS** | Execution time: `1.655 s` |

### B. Full Backend Unit Test Suite (`npm test`)
Command: `npm test` (`Backend`)
- **Result:** **13 passed, 13 total suites** | **390 passed, 390 total tests** (`0` failed, `0` skipped)
- **Execution Time:** `12.461 s`

### C. Guarded Real PostgreSQL Integration Suite (`npm run test:integration`)
Command: `npm run test:integration` (`Backend`)
- **Result:** **22 passed, 22 total suites** | **149 passed, 149 total tests** (`0` failed, `0` skipped)
- **Execution Time:** `35.294 s`
- **New Integration Suite (`tests/integration/registration.api.integration.test.js`):** **4 passed, 4 total tests** (`363 ms`, `238 ms`, `157 ms`, `55 ms`) covering:
  1. End-to-end HTTP registration creating `User`, `Organization`, and `OWNER`/`ACTIVE` `Membership` rows in PostgreSQL with normalized email, generated slug, Argon2id hash, and `201` response excluding sensitive fields.
  2. Duplicate email (trimmed/mixed-case variant) returning HTTP `409 REGISTRATION_CONFLICT` with zero duplicate records created.
  3. Duplicate company name creating distinct unique slug suffixes (`slug`, `slug-2`) via real database slug-retry resolution.
  4. Invalid/mass-assignment HTTP request returning `400 VALIDATION_ERROR` with zero persisted rows across `users`, `organizations`, or `memberships`.

### D. Frontend Validation Suite (`Frontend`)
Command: `npm test -- --run` (`Frontend`)
- **Result:** **14 passed suites** | **61 passed, 61 total tests** (`0` failed, `0` skipped)
- **Execution Time:** `173.5958 ms`

---

## 9. Real PostgreSQL Verification & Database Cleanliness

Observed directly in terminal output from `Backend/src/run-integration-tests.js`:
- **Pre-flight target check:** Confirmed database `opsflow_test` connected as least-privilege role `opsflow_test_app` under exclusive PostgreSQL advisory lock `84729104`.
- **Clean teardown & post-flight check:** After running all integration suites, post-flight verification confirmed **0 residual rows** across all 6 actual application tables (`users`, `organizations`, `memberships`, `sessions`, `auth_tokens`, `invitations`).
- **Port hygiene:** All Supertest API tests run against in-memory Express app instances; port `5000` remained unused and clean.

---

## 10. Developer B Compatibility

- `Backend/src/routes/auth.routes.js` uses `Router()` mounted cleanly under `/api/auth`, leaving `/api/auth/login`, `/api/auth/forgot-password`, `/api/auth/reset-password`, `/api/auth/invitations`, and workspace authorization routes completely free for Developer B.
- `validateRequest(schema)` and `RequestValidationError` are intentionally generic and reusable by upcoming authentication, invitation, and password recovery endpoints.
- `createApp({ authRouter })` enables isolated integration testing of any future auth routes without mutating global app state.

---

## 11. Known Limitations & Outstanding Issues

1. **Public Rate Limiting:** `POST /api/auth/register` does not yet include IP/route rate limiting or abuse throttling middleware (planned for subsequent security hardening milestones).
2. **Email Verification Dispatch:** Registration returns `nextAction: "VERIFY_EMAIL"` with `emailVerified: false`, while verification token persistence and outbound email delivery are out of scope for B4.7.
3. **Account Enumeration Policy:** `409 REGISTRATION_CONFLICT` uses a single generic conflict message (`Unable to complete registration.`), which avoids leaking whether a failure resulted from email duplication or slug retry exhaustion, though it does **not** eliminate account enumeration on unauthenticated registration probes unless an opaque/deferred verification-email workflow is implemented later.
4. **Terms Acceptance Persistence:** `acceptTerms: true` is enforced at registration validation time, but `User` / `Organization` tables in the current `20261126183856_init_auth` migration do not store a `termsAcceptedAt` timestamp or policy version column.
5. **Frontend vs Backend String Length Counting:** `registration.validator.js` counts Unicode code points (`Array.from(value).length`) to align with PostgreSQL character semantics, whereas standard JS `.length` on existing frontend validation rules counts UTF-16 code units (affecting non-BMP characters near max length boundaries if not aligned in a later frontend sync).
6. **Upstream Prisma Dependency Advisories:** Previously noted Prisma CLI / transitive dependency audit status outside B4.7 scope remains untouched because `package.json` and `package-lock.json` were not modified.

---

## 12. Deviations & Corrective Notes

- **Zod `superRefine` Ordering Behavior:** In Zod v4.6.7, object-level `.superRefine()` (password confirmation equality check) executes only after all individual field schemas succeed. `validateRequest.test.js` explicitly covers field-level and confirmation-mismatch errors under this behavior without workarounds.
- **`errorHandler.js` Update:** Authorized modification to `Backend/src/middleware/errorHandler.js` was applied to align error response shapes (`code`, `errors`) and prevent untrusted `err.statusCode` spoofing and stack leakage while preserving existing `400` malformed JSON and `404` contracts.
- **Zero Scope Creep:** No changes were made to `Frontend/`, `Backend/prisma/`, `Backend/package*.json`, `.env*`, or B4.5/B4.6 files other than the planned validator consolidation in `Backend/src/services/registration.service.js`.
