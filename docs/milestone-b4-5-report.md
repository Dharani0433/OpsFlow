# OpsFlow — Milestone B4.5: Organization Slug Generation Report

**Project:** OpsFlow — Multi-tenant SaaS for Project, Issue & Incident Management
**Developer:** Developer A
**Working Branch:** `feature/auth-registration`
**Shared Starting Checkpoint:** `d9a2013` (`feat(auth): implement secure Argon2id password hashing`)
**Milestone:** Phase 2.4, Milestone B4.5 — Organization Slug Generation
**Date:** December 2, 2026
**Environment:** Windows | Node.js v24.12.0 | ES Modules | Jest 30.5.2

---

## 1. Milestone Objective

Implement a pure, reusable, deterministic organization slug generation utility (`Backend/src/utils/slug.js`) and standalone unit test suite (`Backend/tests/slug.test.js`) that convert organization display names into URL-friendly identifiers and collision-retry candidates compatible with OpsFlow's PostgreSQL `organizations` constraints—completely independent of Express, Prisma, and PostgreSQL.

---

## 2. Files Created

Only the three approved files were created:
- `Backend/src/utils/slug.js` — Organization slug generation and validation utility.
- `Backend/tests/slug.test.js` — Standalone Jest unit test suite (72 tests).
- `docs/milestone-b4-5-report.md` — Milestone B4.5 completion report.

Zero existing files were modified (`package.json`, `package-lock.json`, `schema.prisma`, applied migrations, `password.js`, `Frontend/`, and Developer B modules are completely untouched).

---

## 3. Existing Database Constraint Compatibility

Verified directly against `Backend/prisma/schema.prisma` (`Organization` model) and `Backend/prisma/migrations/20261126183856_init_auth/migration.sql` (without modifying either file):

| Database Artifact | Definition in Migration / Schema | Utility Guarantee |
| :--- | :--- | :--- |
| **Column Length** | `"slug" VARCHAR(100) NOT NULL` | Enforces `2 <= slug.length <= 100`. |
| **`chk_organizations_slug_lowercase`** | `CHECK ("slug" = LOWER("slug"))` | Output uses lowercase ASCII `a-z`, `0-9`, and `-` only. |
| **`chk_organizations_slug_format`** | `CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length("slug") >= 2 AND length("slug") <= 100)` | Enforces exact pattern, no leading/trailing/consecutive hyphens, explicit rejection of whitespace and trailing `\r`/`\n`. |
| **`uq_organizations_slug`** | `CREATE UNIQUE INDEX "uq_organizations_slug" ON "organizations"("slug")` | Supported via deterministic retry suffixes in `generateSlugCandidate(baseSlug, attempt)`. |

---

## 4. Implementation Explanation

1. **Unicode Safety & Normalization:** Rejects malformed UTF-16 strings (unpaired surrogates via `String.prototype.isWellFormed`) to avoid silent replacement characters. Applies Unicode `NFKD` normalization and strips all Unicode combining marks (`/\p{M}/gu`), converting accented characters (e.g., `é` -> `e`, `ﬁ` -> `fi`) cleanly into ASCII equivalents.
2. **ASCII Transliteration & Separator Folding:** Lowercases normalized text, collapses any contiguous sequence of non-`[a-z0-9]` characters (spaces, tabs, newlines, punctuation, symbols, non-Latin scripts) into a single `-`, and trims leading and trailing hyphens.
3. **Length Enforcement & Clean Truncation:** Restricts base slugs to `100` characters (`slice(0, 100)`) and strips any trailing hyphen exposed at the truncation boundary.
4. **Deterministic Fallbacks:**
   - If zero ASCII-alphanumeric characters remain (e.g., non-Latin-only or punctuation-only names), falls back to `"workspace"`.
   - If the resulting slug is a single character (e.g., `"X"`), appends `"-workspace"` (`"x-workspace"`) to satisfy the 2-character database minimum.
5. **Collision Candidate Truncation (`generateSlugCandidate`):** Preserves `baseSlug` for `attempt === 1`. For `attempt >= 2`, computes suffix `-${attempt}`, reserves `100 - suffix.length` characters for the base slug, truncates cleanly, and strips any trailing hyphen before appending the suffix so consecutive hyphens (`--`) never appear.
6. **Sanitized Error Contract (`SlugError`):** Never includes raw user-supplied organization names or malformed slugs inside error messages, and produces zero unnecessary `console.*` logging.

---

## 5. Exported Function Contracts

- **`SLUG_CONSTRAINTS`** (frozen): `{ minLength: 2, maxLength: 100, fallbackSlug: 'workspace', singleCharSuffix: '-workspace' }`
- **`SLUG_ERROR_CODES`** (frozen): `INVALID_ORGANIZATION_NAME`, `INVALID_BASE_SLUG`, `INVALID_ATTEMPT`, `GENERATION_FAILED`
- **`SlugError`**: `Error` subclass with `name: 'SlugError'`, `code`, and `statusCode` (`400` for validation errors, `500` for internal invariant failures).
- **`generateBaseSlug(organizationName: string): string`**:
  - Validates `typeof organizationName === 'string'`, non-empty with at least one non-whitespace character (`/\S/`), and well-formed UTF-16 Unicode.
  - Returns a validated base slug (`2–100` chars). Throws `SlugError(INVALID_ORGANIZATION_NAME)` on invalid input without mutating the original string.
- **`generateSlugCandidate(baseSlug: string, attempt = 1): string`**:
  - Requires `isValidSlug(baseSlug) === true` (throws `SlugError(INVALID_BASE_SLUG)` otherwise) and `Number.isSafeInteger(attempt) && attempt >= 1` (throws `SlugError(INVALID_ATTEMPT)` otherwise).
  - Returns unchanged `baseSlug` when `attempt === 1`, or `${cleanTruncatedBase}-${attempt}` within 100 characters for `attempt >= 2`.
- **`isValidSlug(slug: unknown): boolean`**:
  - Returns `true` strictly when `slug` is a `2–100` char string containing zero whitespace/CR/LF characters, only ASCII lowercase `a-z`/`0-9`/`-`, no leading/trailing/consecutive hyphens, and matching `^[a-z0-9]+(-[a-z0-9]+)*$`. Returns `false` for all invalid values and non-strings.

---

## 6. Example Inputs and Outputs

| Function Call | Expected / Actual Output |
| :--- | :--- |
| `generateBaseSlug("TechNova Solutions")` | `technova-solutions` |
| `generateBaseSlug("TechNova Solutions Pvt. Ltd.")` | `technova-solutions-pvt-ltd` |
| `generateBaseSlug("ABC & Co.")` | `abc-co` |
| `generateBaseSlug("Café Technologies")` | `cafe-technologies` |
| `generateBaseSlug("TCS")` | `tcs` |
| `generateBaseSlug("123 Technologies")` | `123-technologies` |
| `generateBaseSlug("X")` | `x-workspace` |
| `generateBaseSlug("தமிழ் நிறுவனம்")` | `workspace` |
| `generateBaseSlug("日本株式会社")` | `workspace` |
| `generateBaseSlug("!!!")` | `workspace` |
| `generateSlugCandidate("technova-solutions", 1)` | `technova-solutions` |
| `generateSlugCandidate("technova-solutions", 2)` | `technova-solutions-2` |
| `generateSlugCandidate("technova-solutions", 3)` | `technova-solutions-3` |
| `generateSlugCandidate("workspace", 2)` | `workspace-2` |

---

## 7. Edge-Case Handling Summary

- **Tabs & Newlines Within Organization Names:** Treated as non-ASCII-alphanumeric separators and collapsed into single `-` hyphens (never leaked into generated slugs).
- **Trailing Newlines in `isValidSlug`:** Explicitly checked via `/[\s\r\n]/` and character-code validation so JavaScript `$` regex semantics cannot allow `\n`-suffixed strings.
- **Truncation at Hyphen Boundary:** Both `generateBaseSlug` and `generateSlugCandidate` strip any trailing `-` exposed after `slice(0, maxLen)` before validation or suffixing, preventing trailing or double hyphens.
- **Large Retry Attempts:** Tested up to `Number.MAX_SAFE_INTEGER` (`9007199254740991`), cleanly truncating a 100-char base to 83 chars + 17-char suffix (`100` chars total).
- **Malformed Unicode:** Unpaired UTF-16 surrogates throw `SlugError(INVALID_ORGANIZATION_NAME)` cleanly without embedding raw characters.

---

## 8. Actual Test Commands and Results

| Command | Scope | Suites | Passed | Failed | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `node --experimental-vm-modules node_modules/jest/bin/jest.js tests/slug.test.js` | New slug unit suite | 1 | **72** | 0 | Executed in `0.38 s`; no database required. |
| `npm test` (default `.env` `PORT=5000`) | Full backend unit suite | 8 | 290 | 1 | `database.test.js` (`duplicate startServer calls are safely ignored`) failed with `Port address already in use` because a local dev server (`nodemon src/server.js`, PID 16456) is currently running on port `5000`. All 7 other suites including `slug.test.js` passed. |
| `$env:PORT = '5055'; npm test` | Full backend unit suite (non-conflicting port) | 8 | **291** | 0 | Executed in `10.793 s`; avoids port 5000 collision without stopping the active dev server or altering files. |
| `npm test -- --run` (in `Frontend/`) | Frontend validation suite | 14 | **61** | 0 | Executed in `159.09 ms`; zero frontend files modified. |

---

## 9. Git Status & Hygiene

- `git branch --show-current`: `feature/auth-registration`
- `git diff --check`: Exited with code `0` (zero whitespace errors across working tree)
- `git status --short`:
  - `?? Backend/src/utils/slug.js`
  - `?? Backend/tests/slug.test.js`
  - `?? docs/designs/` (pre-existing untracked design assets)
  - `?? docs/milestone-b4-5-report.md`
  - `?? docs/screenshots/` (pre-existing untracked screenshot assets)

---

## 10. Known Limitations

- **Uniqueness Not Guaranteed by Utility:** Generated base slugs and candidate slugs are strictly syntactic, URL-safe candidates. They are **not guaranteed to be unique** in the database until PostgreSQL accepts the row under `uq_organizations_slug` during the registration transaction (to be implemented in Milestone B4.6).
- **Non-Latin Script Phonetic Transliteration:** Pure non-Latin scripts without Latin decomposition (e.g., Tamil, Japanese, Cyrillic) deterministically fall back to `"workspace"` (and `"workspace-2"`, `"workspace-3"`, ... on collision) rather than using external phonetic transliteration dictionaries.
- **Reserved-Slug Filtering:** Reserved word policies (e.g., `admin`, `api`, `auth`) are intentionally omitted per B4.5 scope restrictions.

---

## 11. Isolation & Cleanliness Confirmation

- Confirmed zero modifications to shared backend files (`package.json`, `package-lock.json`, `schema.prisma`, migrations, `server.js`, `database.js`, `password.js`, `run-integration-tests.js`).
- Confirmed zero modifications to Frontend files or Developer B's modules (password recovery, invitations, workspace authorization).
- Nothing was staged, committed, pushed, or merged.
