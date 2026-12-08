# OpsFlow — Phase 2.4, Milestone B4.4: Password Hashing Utility Report

**Project:** OpsFlow — Multi-tenant Enterprise SaaS Platform
**Branch:** `feature/authentication-backend`
**Milestone:** Phase 2.4, Milestone B4.4 — Password Hashing Utility
**Date:** December 1, 2026
**Environment:** Windows | Node.js v24.12.0 | npm 11.6.2 | ES Modules | Jest 30.5.2 | argon2 0.45.2

---

## 1. Implementation Summary

Milestone B4.4 implements OpsFlow's dedicated, reusable password hashing and verification utility using the official `argon2` Node.js package (`0.45.2`) configured strictly with Argon2id.

Key deliverables and security controls achieved:
- Installed `argon2@0.45.2` as a backend production dependency without altering unrelated dependencies or runtime endpoints.
- Implemented `Backend/src/utils/password.js` exporting `hashPassword(password)` and `verifyPassword(passwordHash, password)`, backed by an immutable `PASSWORD_HASH_CONFIG` (`Object.freeze`) and a strict `PasswordError` error contract.
- Enforced zero-mutation password handling (no trimming, lowercasing, Unicode normalization, or silent truncation), malformed Unicode (unpaired UTF-16 surrogate) rejection, and strict Argon2id PHC hash format verification.
- Kept registration length policies (8–128 characters) separate from cryptographic hashing/verification so legacy or varying-length stored passwords can be verified cleanly.
- Created comprehensive Jest unit test suite `Backend/tests/password.test.js` covering 71 test cases executed directly against the real `argon2` library (no database required).

---

## 2. Files Created and Modified

### Created Files
- `Backend/src/utils/password.js` — Argon2id password hashing and verification utility.
- `Backend/tests/password.test.js` — Standalone Jest unit test suite (71 test cases).
- `docs/milestone-b4-4-report.md` — Milestone B4.4 technical report.

### Modified Files
- `Backend/package.json` — Added `"argon2": "^0.45.2"` under `dependencies`.
- `Backend/package-lock.json` — Recorded `argon2@0.45.2` and its 5 transitive dependencies.

*Verification confirmation:* Zero changes made to `Frontend/`, `Backend/prisma/`, existing Express routes/middleware, `Backend/src/run-integration-tests.js`, or database state.

---

## 3. Installed Argon2 Version

- **Package:** `argon2`
- **Declared Range in `Backend/package.json`:** `^0.45.2`
- **Installed Exact Version (`node_modules/argon2/package.json`):** `0.45.2`
- **Platform Compatibility:** Verified native N-API prebuild (`napi_versions: [8]`) executes cleanly on Windows with Node.js `v24.12.0`.

---

## 4. Complete Password Utility Implementation

File: `Backend/src/utils/password.js`

```javascript
import argon2 from 'argon2';

/**
 * Immutable Argon2id hashing configuration for OpsFlow (Milestone B4.4).
 *
 * Parameters align with OWASP Password Storage Cheat Sheet guidance for Argon2id:
 * - Algorithm: Argon2id (hybrid side-channel + GPU/ASIC resistance)
 * - Memory cost: 19456 KiB (19 MiB)
 * - Time cost: 2 iterations
 * - Parallelism: 1 thread
 * - Hash length: 32 bytes (256-bit digest)
 * - Salt: 16-byte cryptographically random salt generated per hash by argon2 via CSPRNG
 */
export const PASSWORD_HASH_CONFIG = Object.freeze({
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  hashLength: 32,
});

/**
 * Documented error codes thrown by the OpsFlow password utility.
 */
export const PASSWORD_ERROR_CODES = Object.freeze({
  INVALID_INPUT: 'PASSWORD_INVALID_INPUT',
  MALFORMED_HASH: 'PASSWORD_HASH_MALFORMED',
  HASHING_FAILED: 'PASSWORD_HASHING_FAILED',
  VERIFICATION_FAILED: 'PASSWORD_VERIFICATION_FAILED',
});

/**
 * Sanitized error class for password utility failures.
 * Never embeds plaintext passwords, stored hashes, or raw cryptographic library errors.
 */
export class PasswordError extends Error {
  /**
   * @param {string} code - One of PASSWORD_ERROR_CODES
   * @param {string} message - Safe, sanitized diagnostic message
   * @param {number} [statusCode=500] - Suggested HTTP status code for API error handlers
   */
  constructor(code, message, statusCode = 500) {
    super(message);
    this.name = 'PasswordError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

/**
 * Checks whether a string is valid UTF-16 without unpaired surrogates.
 * Uses native ES2024 String.prototype.isWellFormed when available.
 *
 * @param {string} value
 * @returns {boolean}
 */
function isWellFormedUnicode(value) {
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
 * Validates plaintext password input without trimming, lowercasing, normalizing, or truncating.
 * Keeps registration length policy (8-128 chars) separate from cryptographic operations.
 *
 * @param {unknown} password
 */
function assertValidPasswordInput(password) {
  if (typeof password !== 'string') {
    throw new PasswordError(
      PASSWORD_ERROR_CODES.INVALID_INPUT,
      'Password input must be a string',
      400
    );
  }

  if (password.length === 0) {
    throw new PasswordError(
      PASSWORD_ERROR_CODES.INVALID_INPUT,
      'Password input cannot be empty',
      400
    );
  }

  if (!isWellFormedUnicode(password)) {
    throw new PasswordError(
      PASSWORD_ERROR_CODES.INVALID_INPUT,
      'Password input contains malformed Unicode sequences',
      400
    );
  }
}

/**
 * Validates that a stored hash uses the supported Argon2id PHC string format.
 * Rejects empty, malformed, corrupted, or non-Argon2id hashes (e.g., argon2i, argon2d, bcrypt).
 *
 * Expected format: $argon2id$v=(16|19)$m=<int>,t=<int>,p=<int>$<b64_salt>$<b64_digest>
 *
 * @param {unknown} passwordHash
 */
function assertValidStoredArgon2idHash(passwordHash) {
  if (typeof passwordHash !== 'string') {
    throw new PasswordError(
      PASSWORD_ERROR_CODES.INVALID_INPUT,
      'Stored password hash must be a string',
      400
    );
  }

  if (passwordHash.length === 0 || !isWellFormedUnicode(passwordHash)) {
    throw new PasswordError(
      PASSWORD_ERROR_CODES.MALFORMED_HASH,
      'Stored password hash is empty or malformed',
      500
    );
  }

  const segments = passwordHash.split('$');
  if (segments.length !== 6 || segments[0] !== '') {
    throw new PasswordError(
      PASSWORD_ERROR_CODES.MALFORMED_HASH,
      'Stored password hash does not match expected PHC structure',
      500
    );
  }

  const [, algorithm, versionSegment, paramsSegment, saltSegment, digestSegment] = segments;

  if (algorithm !== 'argon2id') {
    throw new PasswordError(
      PASSWORD_ERROR_CODES.MALFORMED_HASH,
      'Unsupported password hash algorithm',
      500
    );
  }

  if (!/^v=(16|19)$/.test(versionSegment)) {
    throw new PasswordError(
      PASSWORD_ERROR_CODES.MALFORMED_HASH,
      'Unsupported or malformed Argon2id hash version',
      500
    );
  }

  const paramEntries = paramsSegment.split(',');
  const parsedParams = new Map();
  for (const entry of paramEntries) {
    const eqIndex = entry.indexOf('=');
    if (eqIndex <= 0 || eqIndex === entry.length - 1) {
      throw new PasswordError(
        PASSWORD_ERROR_CODES.MALFORMED_HASH,
        'Malformed Argon2id parameter segment',
        500
      );
    }
    const key = entry.slice(0, eqIndex);
    const val = entry.slice(eqIndex + 1);
    if (parsedParams.has(key) || (key !== 'm' && key !== 't' && key !== 'p' && key !== 'data')) {
      throw new PasswordError(
        PASSWORD_ERROR_CODES.MALFORMED_HASH,
        'Unexpected or duplicate Argon2id hash parameter',
        500
      );
    }
    parsedParams.set(key, val);
  }

  const mStr = parsedParams.get('m');
  const tStr = parsedParams.get('t');
  const pStr = parsedParams.get('p');

  if (
    !mStr ||
    !tStr ||
    !pStr ||
    !/^[1-9]\d*$/.test(mStr) ||
    !/^[1-9]\d*$/.test(tStr) ||
    !/^[1-9]\d*$/.test(pStr)
  ) {
    throw new PasswordError(
      PASSWORD_ERROR_CODES.MALFORMED_HASH,
      'Missing or invalid Argon2id cost parameters',
      500
    );
  }

  const m = Number(mStr);
  const t = Number(tStr);
  const p = Number(pStr);

  if (
    p < 1 ||
    p > 2 ** 24 - 1 ||
    t < 1 ||
    t > 2 ** 32 - 1 ||
    m < 8 * p ||
    m > 2 ** 32 - 1
  ) {
    throw new PasswordError(
      PASSWORD_ERROR_CODES.MALFORMED_HASH,
      'Argon2id cost parameters are out of valid bounds',
      500
    );
  }

  const unpaddedBase64Pattern = /^[A-Za-z0-9+/]+$/;
  if (
    !unpaddedBase64Pattern.test(saltSegment) ||
    saltSegment.length % 4 === 1 ||
    Buffer.from(saltSegment, 'base64').byteLength < 8
  ) {
    throw new PasswordError(
      PASSWORD_ERROR_CODES.MALFORMED_HASH,
      'Malformed Argon2id salt encoding',
      500
    );
  }

  if (
    !unpaddedBase64Pattern.test(digestSegment) ||
    digestSegment.length % 4 === 1 ||
    Buffer.from(digestSegment, 'base64').byteLength < 4
  ) {
    throw new PasswordError(
      PASSWORD_ERROR_CODES.MALFORMED_HASH,
      'Malformed Argon2id digest encoding',
      500
    );
  }

  if (parsedParams.has('data')) {
    const dataVal = parsedParams.get('data');
    if (!unpaddedBase64Pattern.test(dataVal) || dataVal.length % 4 === 1) {
      throw new PasswordError(
        PASSWORD_ERROR_CODES.MALFORMED_HASH,
        'Malformed Argon2id associated data parameter',
        500
      );
    }
  }
}

/**
 * Factory creating password hashing and verification functions bound to a specific argon2 provider.
 * Defaults to the official `argon2` package; dependency injection supports isolated failure testing.
 *
 * @param {{ hash: Function, verify: Function }} [argon2Provider=argon2]
 * @returns {{ hashPassword: (password: string) => Promise<string>, verifyPassword: (passwordHash: string, password: string) => Promise<boolean> }}
 */
export function createPasswordUtility(argon2Provider = argon2) {
  /**
   * Hashes a plaintext password using OpsFlow's immutable Argon2id configuration.
   *
   * @param {string} password - Non-empty, well-formed Unicode string
   * @returns {Promise<string>} Complete encoded Argon2id PHC hash string
   */
  async function hashPassword(password) {
    assertValidPasswordInput(password);

    try {
      const encodedHash = await argon2Provider.hash(password, { ...PASSWORD_HASH_CONFIG });
      if (typeof encodedHash !== 'string' || !encodedHash.startsWith('$argon2id$')) {
        throw new PasswordError(
          PASSWORD_ERROR_CODES.HASHING_FAILED,
          'Password hashing failed due to an internal error',
          500
        );
      }
      return encodedHash;
    } catch (err) {
      if (err instanceof PasswordError) {
        throw err;
      }
      throw new PasswordError(
        PASSWORD_ERROR_CODES.HASHING_FAILED,
        'Password hashing failed due to an internal error',
        500
      );
    }
  }

  /**
   * Verifies a plaintext password against a stored encoded Argon2id hash.
   * Does not enforce new-registration length rules during verification.
   *
   * @param {string} passwordHash - Stored encoded Argon2id PHC hash string
   * @param {string} password - Non-empty, well-formed Unicode string
   * @returns {Promise<boolean>} True if password matches stored hash, false if incorrect
   */
  async function verifyPassword(passwordHash, password) {
    assertValidStoredArgon2idHash(passwordHash);
    assertValidPasswordInput(password);

    try {
      const isMatch = await argon2Provider.verify(passwordHash, password);
      if (typeof isMatch !== 'boolean') {
        throw new PasswordError(
          PASSWORD_ERROR_CODES.VERIFICATION_FAILED,
          'Password verification failed due to an internal error',
          500
        );
      }
      return isMatch;
    } catch (err) {
      if (err instanceof PasswordError) {
        throw err;
      }
      throw new PasswordError(
        PASSWORD_ERROR_CODES.VERIFICATION_FAILED,
        'Password verification failed due to an internal error',
        500
      );
    }
  }

  return { hashPassword, verifyPassword };
}

const defaultUtility = createPasswordUtility(argon2);

export const { hashPassword, verifyPassword } = defaultUtility;
```

---

## 5. Function Contracts and Error-Handling Behavior

### Exported Symbols
- `hashPassword(password: string): Promise<string>`
- `verifyPassword(passwordHash: string, password: string): Promise<boolean>`
- `PASSWORD_HASH_CONFIG` (frozen object)
- `PASSWORD_ERROR_CODES` (frozen enum)
- `PasswordError` (`Error` subclass with `name`, `code`, `statusCode`, and sanitized `message`)
- `createPasswordUtility(argon2Provider)` (factory for isolated failure injection without altering default module exports)

### Contract Guarantees
1. **`hashPassword(password)`**:
   - Rejects non-string inputs (`null`, `undefined`, numbers, booleans, objects, arrays, `Buffer`, functions) with `PasswordError(PASSWORD_ERROR_CODES.INVALID_INPUT, ..., 400)`.
   - Rejects empty string `""` with `PasswordError(PASSWORD_ERROR_CODES.INVALID_INPUT, ..., 400)`.
   - Rejects unpaired UTF-16 surrogates (`!isWellFormedUnicode(password)`) with `PasswordError(PASSWORD_ERROR_CODES.INVALID_INPUT, ..., 400)`.
   - Passes `password` unmodified (preserves leading/trailing spaces, embedded spaces, case, NUL bytes, NFC/NFD Unicode code points, emojis) directly to `argon2.hash(...)`.
   - Returns full PHC-encoded Argon2id string: `$argon2id$v=19$m=19456,t=2,p=1$<salt>$<digest>`.
   - Wraps unexpected library exceptions into `PasswordError(PASSWORD_ERROR_CODES.HASHING_FAILED, 'Password hashing failed due to an internal error', 500)` without leaking raw error text or inputs.

2. **`verifyPassword(passwordHash, password)`**:
   - Rejects non-string `passwordHash` or non-string `password` with `PasswordError(PASSWORD_ERROR_CODES.INVALID_INPUT, ..., 400)`.
   - Rejects empty `password` (`""`) or malformed Unicode in `password` with `PasswordError(PASSWORD_ERROR_CODES.INVALID_INPUT, ..., 400)`.
   - Validates `passwordHash` against strict Argon2id PHC syntax before invoking `argon2.verify`: rejects empty strings, non-PHC strings, truncated strings, unsupported algorithms (`argon2i`, `argon2d`, `2b`/bcrypt), unsupported versions (`v=99`), invalid/out-of-bounds `m`/`t`/`p` parameters, unknown parameters, and invalid base64 salt/digest segments with `PasswordError(PASSWORD_ERROR_CODES.MALFORMED_HASH, ..., 500)`. Never silently returns `false` on malformed hashes.
   - Permits valid Argon2id hashes with any valid Argon2id cost parameters so historical hashes remain verifiable if future cost tuning occurs.
   - Does **not** enforce registration length bounds (8–128 chars).
   - Returns `true` for exact match, `false` for mismatch.
   - Wraps unexpected verification exceptions into `PasswordError(PASSWORD_ERROR_CODES.VERIFICATION_FAILED, 'Password verification failed due to an internal error', 500)`.

### Error Code Summary Table

| Error Code | Trigger Condition | Suggested HTTP Status | Distinguishable From Wrong Password? |
| :--- | :--- | :--- | :--- |
| `PASSWORD_INVALID_INPUT` | Non-string argument, empty password (`""`), or lone UTF-16 surrogates | `400` | Yes (throws `PasswordError`) |
| `PASSWORD_HASH_MALFORMED` | Empty, corrupted, truncated, invalid base64, or non-Argon2id stored hash | `500` | Yes (throws `PasswordError`; never returns `false`) |
| `PASSWORD_HASHING_FAILED` | Unexpected internal failure inside Argon2 hashing | `500` | Yes (throws `PasswordError`) |
| `PASSWORD_VERIFICATION_FAILED` | Unexpected internal failure inside Argon2 verification | `500` | Yes (throws `PasswordError`; never returns `false`) |

---

## 6. Hashing Configuration and Justification

| Parameter | Configured Value | Security Justification |
| :--- | :--- | :--- |
| **Algorithm (`type`)** | `argon2.argon2id` (`2`) | OWASP recommended password hashing algorithm; combines Argon2d GPU/ASIC resistance with Argon2i side-channel protection. |
| **Memory Cost (`memoryCost`)** | `19456` KiB (19 MiB) | Meets OWASP minimum memory baseline paired with `t=2, p=1` for interactive API login latency while raising attacker hardware costs. |
| **Time Cost (`timeCost`)** | `2` iterations | Balances ~35 ms local hash/verify latency against brute-force resistance. |
| **Parallelism (`parallelism`)** | `1` thread | Prevents single-request thread contention spikes in concurrent Node.js API servers. |
| **Hash Length (`hashLength`)** | `32` bytes (256 bits) | Provides 256-bit security margin in the derived digest. |
| **Salt Generation** | Cryptographically random 16-byte CSPRNG salt (`argon2` default `randomBytes(16)`) | Unique 128-bit per-password salt eliminates rainbow-table and identical-password hash correlation attacks. |
| **Storage Format** | Encoded PHC string (`$argon2id$v=19$m=19456,t=2,p=1$...`) | Self-describing format embeds algorithm, version, costs, salt, and digest in PostgreSQL `password_hash VARCHAR(255)` (per B3 schema). |

---

## 7. Test Cases and Actual Execution Results

### Automated Verification Runs

| Check / Command | Suites | Tests Passed | Failures | Duration | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `node --experimental-vm-modules node_modules/jest/bin/jest.js tests/password.test.js` | 1 | **71** | 0 | 3.428 s | Uses real `argon2` for all primary tests; isolated failure sanitization tests via `createPasswordUtility`. |
| `npm test` (complete backend unit suite) | 7 | **193** | 0 | 17.194 s | Includes `password.test.js` (71) + all B3 unit suites (122). Database not required by `password.test.js`. |
| `npm test -- --run` (Frontend validation suite) | 14 | **61** | 0 | 169.99 ms | All frontend validation tests remain untouched and green. |

### Password Utility Coverage Matrix (`Backend/tests/password.test.js`)
1. Valid password produces an encoded `$argon2id$` hash.
2. Generated hash does not equal or contain plaintext password.
3. Correct password verifies as `true`.
4. Incorrect password verifies as `false`.
5. Identical passwords produce unique hashes (unique salts).
6. Independently generated hashes both verify as `true`.
7. Leading and trailing spaces are preserved; `.trim()` variants return `false`.
8. Verification is strictly case-sensitive.
9. Unicode passwords (`🔐🛡️OpsFlow-Üñîçødé-日本語`) and canonical equivalence pairs (NFC `caf\u00e9` vs NFD `cafe\u0301`) are preserved without silent normalization.
10. Passwords at registration policy boundaries (8 chars and 128 chars) hash and verify accurately.
11. Invalid argument types (9 types across `hashPassword`, `verifyPassword` hash arg, and `verifyPassword` password arg) all reject with `PASSWORD_INVALID_INPUT`.
12. Empty string password (`""`) is rejected in both `hashPassword` and `verifyPassword`.
13. 17 malformed and unsupported stored hashes (`$argon2i$`, `$argon2d$`, `$2b$` bcrypt, truncated, corrupted base64, invalid version, bad params, etc.) safely reject with `PASSWORD_HASH_MALFORMED`.
14. Generated PHC hash encodes `argon2id`, `v=19`, `m=19456,t=2,p=1`, >=16-byte salt, and 32-byte digest; `PASSWORD_HASH_CONFIG` is frozen.
15. Unpaired UTF-16 surrogates (5 malformed Unicode patterns) are rejected in both `hashPassword` and `verifyPassword`.
16. Verification accepts 1-character, 4-character, and 150-character passwords without enforcing registration min/max rules.
17. Embedded NUL bytes (`\0`) are preserved without C-string truncation.
18. Internal library failures in `hash` and `verify` throw sanitized `PasswordError` (`HASHING_FAILED` / `VERIFICATION_FAILED`) without exposing raw error text or returning `false`.

---

## 8. Local Performance Measurements

Measured locally over 10 sequential iterations with synthetic inputs (no passwords or hashes logged):

| Operation | Min (ms) | Average (ms) | Max (ms) |
| :--- | :--- | :--- | :--- |
| `hashPassword` (`m=19456, t=2, p=1`) | 33.08 | **36.90** | 43.05 |
| `verifyPassword` (matching password) | 32.96 | **34.70** | 38.04 |
| `verifyPassword` (mismatching password) | 32.49 | **36.39** | 46.67 |

*Disclaimer:* These timings reflect single-machine local Windows development execution only and must not be claimed as production throughput or SLA capacity metrics. Concurrency benchmarking and rate-limiting remain required prior to production deployment.

---

## 9. Dependency Audit Results

Command executed in `Backend/`: `npm audit --omit=dev`

Output summary:
- **Total vulnerabilities reported:** `4` (`3 high`, `1 critical`)
- **`effect <= 3.22.0` (High — 3 vulnerabilities, GHSA-7589-6fvf-x4pw):**
  - Existing B3 finding via `@prisma/config >=6.13.0-dev.1 -> prisma >=6.13.0-dev.1`.
  - Suggested `npm audit fix --force` downgrades Prisma to `6.12.0` (breaking change; intentionally **not** executed).
- **`cross-spawn 7.0.0 - 7.0.6` (Critical — 1 vulnerability, GHSA-ghv9-86vm-4v8m):**
  - Command injection on Windows when spawning batch files.
  - Dependency path (`npm ls cross-spawn`): `argon2@0.45.2 -> cross-env@10.1.0 -> cross-spawn@7.0.6` (also shared/deduped under `jest` and `prisma`).
  - Notes: `argon2` declares `cross-env` in `dependencies` for its `node-gyp-build` fallback install script (`cross-env ZERO_AR_DATE=1 node-gyp-build`), not for password hashing/verification calls at runtime. Documented as a production dependency-review item prior to release; neither `npm audit fix` nor `npm audit fix --force` was run.

---

## 10. Security Considerations & Frontend Unicode Length Semantics Inspection

### 10.1 Frontend Password Length Semantics Analysis (Action Item for B4.5)
Inspection of `Frontend/src/utils/authValidation.js` (`validateNewPassword`, lines 75–86) confirmed:
- `Frontend/src/utils/authValidation.js` validates `password.length < PASSWORD_MIN_LENGTH` (8) and `password.length > PASSWORD_MAX_LENGTH` (128).
- **Inconsistency Found:** JavaScript's `.length` counts **UTF-16 code units**, not Unicode code points (`[...password].length`) and not UTF-8 byte length (`Buffer.byteLength(password, 'utf8')`).
  - **Example 1 (Surrogate-pair inflation):** Non-BMP characters such as emojis (e.g., `'🔐'`) consume `2` UTF-16 code units and `4` UTF-8 bytes per character. A 4-emoji string `"🔐🔐🔐🔐"` has `.length === 8`, passing frontend minimum length validation despite containing only 4 Unicode characters. Conversely, 65 emojis (65 characters) has `.length === 130 > 128` UTF-16 code units and is rejected on the frontend.
  - **Example 2 (Malformed Unicode on Frontend):** `validateNewPassword` does not check `isWellFormed()`, whereas the backend hashing utility strictly rejects unpaired UTF-16 surrogates to prevent silent `U+FFFD` replacement during UTF-8 conversion.
- **Resolution Recommendation (for B4.5):** Align frontend and backend registration validation on explicit Unicode code-point counting (`[...password].length`), reject malformed Unicode strings (`!password.isWellFormed()`), and optionally check an upper UTF-8 byte cap if needed to prevent oversized payloads—without altering passwords before hashing.

### 10.2 Runtime & Logging Security
- `password.js` contains zero `console.*` statements and never includes `password`, `passwordHash`, or raw library error details in `PasswordError` messages or `.cause`.
- `argon2.verify` uses Node's `crypto.timingSafeEqual` internally for constant-time digest comparison.

---

## 11. Git Working-Directory Status

- Command `git diff --check`: exited with code `0` (zero whitespace errors).
- Command `git status --short`:
  - `M Backend/package-lock.json`
  - `M Backend/package.json`
  - `?? Backend/src/utils/` (`Backend/src/utils/password.js`)
  - `?? Backend/tests/password.test.js`
  - `?? docs/designs/` (pre-existing untracked design assets)
  - `?? docs/milestone-b4-4-report.md`
  - `?? docs/screenshots/` (pre-existing untracked screenshot assets)
- No changes were staged, committed, pushed, or merged.

---

## 12. Known Limitations and Blockers

1. **Blocking Event-Loop Consideration Under Heavy Concurrency:** While `argon2` executes KDF work on libuv's worker thread pool rather than the main JS thread, high-volume concurrent registration/login traffic can saturate the default `UV_THREADPOOL_SIZE=4` thread pool. Rate limiting and thread-pool sizing must be evaluated in subsequent auth API / deployment milestones.
2. **Audit Advisory (`cross-spawn@7.0.6`):** Transitive dependency via `argon2 -> cross-env` flagged critical in `npm audit --omit=dev`; tracked for dependency review before production release.
3. **Audit Advisory (`effect <=3.22.0`):** Pre-existing high-severity advisory from B3 via Prisma CLI; unresolved without breaking downgrade.
4. **Frontend Unicode Counting Alignment:** Deferred per B4.4 scope boundaries; documented in Section 10.1 for resolution in B4.5.

---

## 13. Decisions Made Without Explicit Requirements

1. **Strict Argon2id-Only Stored Hash Pre-Validation (`assertValidStoredArgon2idHash`):** Verified `argon2.cjs` behavior directly and observed that `argon2.verify()` defaults to returning `false` for unrecognized PHC IDs (`$bcrypt$...`) and permits `$argon2i$`/`$argon2d$`. Added explicit PHC structural validation to reject unsupported algorithms and malformed hashes with `PasswordError(PASSWORD_HASH_MALFORMED)` rather than returning `false` or executing non-Argon2id variants.
2. **Permissive Cost Parameters on Verification:** Restricted `hashPassword` to the frozen `19456/2/1/32` parameters while allowing `verifyPassword` to verify any valid Argon2id PHC parameter set within Argon2 specification bounds so future parameter upgrades do not break existing stored hashes.
3. **Structured `PasswordError` + `createPasswordUtility` Factory:** Exported `PasswordError` and `PASSWORD_ERROR_CODES` for clear separation between caller input errors, corrupted stored hashes, and internal failures, plus `createPasswordUtility` so internal error-sanitization behavior can be unit tested without mocking `argon2` in primary tests.
4. **Strict Rejection of Non-Empty `verifyPassword` Policy vs. Empty Input:** Rejected `""` in `verifyPassword` as empty input while allowing any well-formed non-empty password (e.g., 1 char or 150 chars) so verification enforces input validity without imposing registration length policy.
