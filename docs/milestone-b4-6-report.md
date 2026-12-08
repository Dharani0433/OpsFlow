# OpsFlow — Milestone B4.6: Registration Service and Database Transaction Report

**Project:** OpsFlow — Multi-tenant SaaS for Project, Issue & Incident Management
**Developer:** Developer A
**Working Branch:** `feature/auth-registration`
**Committed Checkpoint:** `d9a2013` (`feat(auth): implement secure Argon2id password hashing`)
**Milestone:** Phase 2.4, Milestone B4.6 — Registration Service, Database Transaction & Corrective Review Patch
**Date:** December 4, 2026
**Environment:** Windows | Node.js v24.12.0 | ES Modules | PostgreSQL 18.6 | Prisma 7.10.1 (`@prisma/adapter-pg` 7.10.1, `pg` 8.23.1) | argon2 0.45.2 | Jest 30.5.2

---

## 1. Authorized Files & Repository Hygiene

### Authorized Files Created & Refined in B4.6
1. `Backend/src/services/registration.service.js` — Atomic multi-tenant organization registration service.
2. `Backend/tests/registration.service.test.js` — Isolated Jest unit test suite (`43` tests, no database connection).
3. `Backend/tests/integration/registration.service.integration.test.js` — Real PostgreSQL integration test suite (`8` tests running against `opsflow_test` under the guarded lock runner).
4. `docs/milestone-b4-6-report.md` — Milestone B4.6 implementation & corrective review report.

### Preserved Pre-Existing Files & Untracked Directories
- Existing uncommitted B4.5 deliverables preserved intact: `Backend/src/utils/slug.js`, `Backend/tests/slug.test.js`, `docs/milestone-b4-5-report.md`.
- Existing untracked design assets preserved intact: `docs/designs/`, `docs/screenshots/`.
- Zero modifications to existing committed files, package manifests, Prisma schema, migrations, `.env` files, Frontend files, shared `app.js`, or Developer B modules.

---

## 2. Corrective Review Findings & Resolutions

Following senior code review of initial B4.6 implementation, all six review items were verified and resolved:

1. **Source Syntax Verification (`registration.service.js`):**
   - Executed `node --check src/services/registration.service.js` (exited with code `0`) and directly inspected the file through line `672`.
   - Confirmed the post-retry fallback error statement (`throw new RegistrationError(REGISTRATION_ERROR_CODES.REGISTRATION_CONFLICT, GENERIC_CONFLICT_MESSAGE, 409);`) and closing braces were already complete in the working file; the apparent cutoff reported during initial review resulted from terminal output truncation.
2. **Dependency Error Sanitization Restructuring:**
   - Removed all `if (err instanceof RegistrationError) { throw err; }` passthroughs from every dependency-wrapping `catch` block (`generateBaseSlugFn`, `isValidSlugFn`, `hashPasswordFn`, `generateSlugCandidateFn`, and `prismaClient.$transaction`).
   - Separated dependency invocation `try/catch` boundaries from trusted internal post-checks so an injected dependency cannot bypass sanitization by throwing a `RegistrationError` containing sensitive strings.
   - Added unit regression tests injecting poisoned `RegistrationError` instances across all five dependencies and verified none of the sensitive substrings appear in public errors.
3. **Hardened Prisma `7.10.1` Unique Constraint Classification:**
   - Tightened `classifyUniqueConstraintConflict(err, stage)` to require positive, mutually consistent evidence across all verified Prisma `7.10.1` + `@prisma/adapter-pg` fields (`P2002`, `stage`, `modelName`, `driverAdapterError.cause.kind === 'UniqueConstraintViolation'`, `originalCode === '23505'`, `table`, and exact `constraint.index` `uq_users_email` or `uq_organizations_slug`).
   - Removed permissive `null` wildcards, `meta.target`, and `fields` fallbacks so mismatched explicit `constraint.index` values cannot be overridden by field-name fallbacks, and missing/contradictory/unknown metadata always returns `null`.
4. **Bounded Retry Enforcement (`maxSlugAttempts`):**
   - Kept the default maximum of `10` total transaction attempts (`REGISTRATION_LIMITS.maxSlugAttempts = 10`).
   - Allowed smaller positive safe integer overrides (`1..10`) for unit testing, and rejected overrides `> 10`, `<= 0`, floats, `NaN`/`Infinity`, or non-numbers fail-fast with `RegistrationError(INTERNAL_SERVER_ERROR, 'Invalid registration retry limit configuration', 500)`.
5. **Integration Test Cleanup Ordering Hardening (`registration.service.integration.test.js`):**
   - Updated `trackRegistrationResult` so `organizations` and `users` IDs are registered via `trackRecord` immediately before performing the follow-up `prisma.membership.findUnique` lookup.
   - Updated both concurrent registration tests to settle all promises via `Promise.allSettled`, immediately track every fulfilled registration, and only then execute outcome-count and consistency assertions.
   - Wrapped expected-failure paths (duplicate constraint inserts, duplicate email rejection, rollback failure injection, and 10-attempt exhaustion) so any unexpectedly committed user/organization/membership records are immediately tracked prior to assertions.
6. **Documentation & Roadmap Alignment:**
   - Updated milestone references cleanly (see Section 8).

---

## 3. Inspected Architecture & Schema Summary

- **Installed Runtime Stack:** `@prisma/client@7.10.1`, `@prisma/adapter-pg@7.10.1`, `pg@8.23.1`, `argon2@0.45.2`.
- **Database Client (`Backend/src/config/database.js`):** Lazy singleton `prisma` proxy backed by `pg.Pool` (`connectionTimeoutMillis: 5000`, `statement_timeout: 10000`) and `PrismaPg` adapter with event-sanitized logging.
- **Database Models & Constraints (`Backend/prisma/schema.prisma` & `Backend/prisma/migrations/20261126183856_init_auth/migration.sql`):**
  - `User` (`users`): `id` UUID PK, `fullName VARCHAR(100)` (`chk_users_full_name_nonempty`), `email VARCHAR(254)` (`uq_users_email`, `chk_users_email_lowercase`), `passwordHash TEXT`, `emailVerifiedAt TIMESTAMPTZ NULL`.
  - `Organization` (`organizations`): `id` UUID PK, `name VARCHAR(150)` (`chk_organizations_name_nonempty`), `slug VARCHAR(100)` (`uq_organizations_slug`, `chk_organizations_slug_lowercase`, `chk_organizations_slug_format`).
  - `Membership` (`memberships`): `id` UUID PK, `userId`, `organizationId`, `role` (`MembershipRole`), `status` (`MembershipStatus`), `uq_memberships_user_organization`, FK `ON DELETE RESTRICT`.
- **Test Discovery & Safety Infrastructure:** `Backend/jest.config.js` matches `**/tests/**/*.test.js`; `npm test` excludes `tests/integration`; `npm run test:integration` invokes `Backend/src/run-integration-tests.js` holding PostgreSQL advisory lock `84729104` on `opsflow_test` (`opsflow_test_app`) with pre/post-flight zero-row checks and tracked-record cleanup (`Backend/tests/integration/helpers/cleanup.js`).

---

## 4. Service Signatures & Contracts

### Exported Symbols (`Backend/src/services/registration.service.js`)
- `registerOrganization(registrationData): Promise<RegistrationResult>`
- `createRegistrationService(dependencies = {}): { registerOrganization }` (supports DI for `prismaClient`, `hashPasswordFn`, `generateBaseSlugFn`, `generateSlugCandidateFn`, `isValidSlugFn`, `maxSlugAttempts` in `1..10`)
- `classifyUniqueConstraintConflict(err, stage): 'EMAIL_CONFLICT' | 'SLUG_CONFLICT' | null`
- `RegistrationError` (`Error` subclass with `name: 'RegistrationError'`, `code`, `statusCode`, sanitized `message`)
- `REGISTRATION_LIMITS`, `REGISTRATION_ERROR_CODES`, `REGISTRATION_NEXT_ACTIONS`

### Input Contract (`registrationData`)
Strict plain object containing ONLY the six authorized fields (unexpected fields including `role`, `membershipRole`, `status`, `membershipStatus`, `userId`, `organizationId`, `id`, `slug`, `emailVerified`, `emailVerifiedAt`, `passwordHash` are rejected with `VALIDATION_ERROR` / `400`):

| Field | Normalization | Validation Invariants |
| :--- | :--- | :--- |
| `companyName` | Trimmed | Non-empty string, well-formed Unicode, no `\0`, `2–150` Unicode code points |
| `fullName` | Trimmed | Non-empty string, well-formed Unicode, no `\0`, `2–100` Unicode code points |
| `email` | Trimmed + lowercased | Non-empty string, well-formed Unicode, no `\0`, linear-time email format check, max `254` chars |
| `password` | **Preserved exact** (spaces, case, Unicode intact) | Non-empty string, well-formed Unicode, `8–128` Unicode code points |
| `confirmPassword` | **Preserved exact** | Well-formed string strictly equal (`===`) to `password` |
| `acceptTerms` | None | Strictly boolean `true` (`false`, `'true'`, `1`, `null`, `undefined` rejected; persistent terms acceptance audit remains unresolved) |

### Safe Output Contract
```json
{
  "user": {
    "id": "<uuid>",
    "fullName": "Alice Johnson",
    "email": "alice@example.com",
    "emailVerified": false
  },
  "organization": {
    "id": "<uuid>",
    "name": "TechNova Solutions",
    "slug": "technova-solutions"
  },
  "membership": {
    "role": "OWNER",
    "status": "ACTIVE"
  },
  "nextAction": "VERIFY_EMAIL"
}
```
Password hashes, database timestamps, internal tokens, sessions, and email dispatch claims are strictly excluded. Email delivery is **not** implemented in B4.6.

---

## 5. Transaction Implementation, Hashing Placement & Prisma 7 Metadata

1. **Password Hashing Placement:** `hashPassword(password)` runs **exactly once** per registration call **before** any database transaction opens and is reused across slug collision retries.
2. **Atomic Transaction (`prisma.$transaction`):** Each attempt opens a fresh interactive transaction creating `User` (`emailVerifiedAt: null`), `Organization` (`slug: slugCandidate`), and `Membership` (`MembershipRole.OWNER`, `MembershipStatus.ACTIVE`) via transaction-scoped `tx`. Any failure escapes the callback for full PostgreSQL rollback.
3. **Verified Prisma `7.10.1` (`@prisma/adapter-pg@7.10.1`) `P2002` Metadata:**
   - **Email conflict (`uq_users_email`):** `code === 'P2002'`, `meta.modelName === 'User'`, `driverAdapterError.cause.kind === 'UniqueConstraintViolation'`, `originalCode === '23505'`, `table === 'users'`, `constraint.index === 'uq_users_email'`. Throws sanitized `REGISTRATION_CONFLICT` (`409`) immediately without retrying.
   - **Slug collision (`uq_organizations_slug`):** `code === 'P2002'`, `meta.modelName === 'Organization'`, `driverAdapterError.cause.kind === 'UniqueConstraintViolation'`, `originalCode === '23505'`, `table === 'organizations'`, `constraint.index === 'uq_organizations_slug'`. Discards rolled-back transaction and retries with fresh transaction + next candidate up to `maxSlugAttempts` (`10`), returning `REGISTRATION_CONFLICT` (`409`) upon exhaustion.

---

## 6. Verification Commands & Test Results (Post-Patch)

| Verification Command | Suites | Passed | Failed | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `node --check src/services/registration.service.js` | N/A | N/A | 0 | Exited cleanly with code `0`. |
| `node --experimental-vm-modules node_modules/jest/bin/jest.js tests/registration.service.test.js` | 1 | **43** | 0 | `0.525 s`; includes +3 corrective regression suites (dependency `RegistrationError` sanitization, strict metadata rejection, bounded retry override checks). |
| `npm test` (complete backend unit suite) | 9 | **334** | 0 | `17.604 s`; port 5000 verified free (dev server stopped). Includes all B3 + password (97) + slug (72) + registration service (43) unit tests. |
| `npm run test:integration` (guarded `opsflow_test` suite) | 21 | **145** | 0 | `44.351 s`; identity verified (`db="opsflow_test"`, `user="opsflow_test_app"`), advisory lock `84729104`, post-flight confirmed `0` rows across all 6 tables. |
| `npm test -- --run` (Frontend validation suite in `Frontend/`) | 14 | **61** | 0 | `142.55 ms`; zero frontend files touched. |

### Rollback & Concurrency Results
- **Rollback Verification:** Real PostgreSQL inserts for `User` and `Organization` followed by induced failure at `tx.membership.create` rolled back completely (`0` users, `0` organizations, `0` memberships).
- **Concurrency Verification:** `4` concurrent registrations with the same company name and distinct emails succeeded atomically with `4` unique slugs; `3` concurrent registrations with the same normalized email yielded `1` success and `2` `REGISTRATION_CONFLICT` (`409`) rejections with zero orphaned records.
- **Retry Exhaustion:** Pre-creating 10 colliding slugs resulted in bounded exhaustion (`REGISTRATION_CONFLICT` 409) and `0` users persisted.

---

## 7. Git Status & Diff Verification

- `git status --short --branch`:
  ```text
  ## feature/auth-registration...origin/feature/auth-registration
  ?? Backend/src/services/
  ?? Backend/src/utils/slug.js
  ?? Backend/tests/integration/registration.service.integration.test.js
  ?? Backend/tests/registration.service.test.js
  ?? Backend/tests/slug.test.js
  ?? docs/designs/
  ?? docs/milestone-b4-5-report.md
  ?? docs/milestone-b4-6-report.md
  ?? docs/screenshots/
  ```
- `git diff --stat`: Empty (zero existing tracked files modified).
- `git diff --check`: Exited with code `0`.
- Untracked B4.6 files inspected directly for whitespace: `0` trailing whitespace errors across all four authorized files.

---

## 8. Security Limitations, Milestone Roadmap & Coordination

### Security Limitations & Open Decisions
- **Account Enumeration Posture:** Different response codes (`201 Created` vs `409 Conflict`) may permit account enumeration even with generic conflict messages; rate limiting and enumeration mitigations require security review in **B4.8**.
- **Persistent Terms Acceptance:** `acceptTerms === true` is enforced on input, while durable legal consent auditing (timestamp/policy version persistence) remains unresolved pending separate schema approval.
- **Email Delivery:** Email verification tokens and email delivery are **not** implemented in B4.6 (`nextAction: 'VERIFY_EMAIL'` represents registration state only).

### Corrected Subsequent Milestone Plan
- **B4.7:** Registration validator, controller and API route.
- **B4.8:** Registration security and error handling.
- **B5:** Shared token utility and email verification.
- **B6:** Login and sessions.

### Developer B Coordination & Scope Compliance
- Zero shared files, Developer B modules, manifests, migrations, schemas, or Frontend files modified. Nothing staged, committed, pushed, or merged.
