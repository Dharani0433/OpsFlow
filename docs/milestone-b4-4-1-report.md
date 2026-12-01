# OpsFlow — Milestone B4.4.1: Password Utility Security Corrections Report

**Project:** OpsFlow — Multi-tenant Enterprise SaaS Platform
**Branch:** `feature/authentication-backend`
**Milestone:** Phase 2.4, Milestone B4.4.1 — Password Utility Security Corrections
**Date:** December 1, 2026
**Environment:** Windows | Node.js v24.12.0 | npm 11.6.2 | ES Modules | Jest 30.5.2 | argon2 0.45.2

---

## 1. Executive Summary

Milestone B4.4.1 remediates the `cross-spawn` critical vulnerability introduced transitively in B4.4, hardens stored-hash verification bounds against resource exhaustion attacks, tightens generated-hash verification contracts, and standardizes error classification across `Backend/src/utils/password.js` and `Backend/tests/password.test.js`.

All 219 backend unit tests (including 97 password utility tests), all 61 frontend validation tests, and the targeted dependency audit checks pass cleanly with zero whitespace errors (`git diff --check`).

---

## 2. Task 1 — Dependency Vulnerability Remediation (`cross-spawn`)

### 2.1 Advisory & Root-Cause Analysis
- **Advisory:** `GHSA-ghv9-86vm-4v8m` (Severity: **Critical**) — `cross-spawn` command injection on Windows when spawning batch files (`>=7.0.0 <7.1.0`, installed version `7.0.6`).
- **Parent Dependency Chain:** `argon2@0.45.2` -> `cross-env@10.1.0` (specifies `"cross-spawn": "^7.0.6"`). Also deduped by `jest@30.5.2 -> execa@5.1.1` and `prisma@7.10.1 -> foreground-child@3.3.1`.
- **Dry-Run Analysis (`npm audit fix --dry-run --omit=dev`):** Confirmed the patched v7 release `cross-spawn@7.1.2` satisfies `cross-env@10.1.0` (`^7.0.6`) and all other consumers without requiring any `package.json` overrides or breaking upgrades.

### 2.2 Remediation Executed
Command run: `npm update cross-spawn` (verified via `--dry-run` first: `change cross-spawn 7.0.6 => 7.1.2`, `changed 1 package`).
- `Backend/package.json` required no overrides and remained cleanly pinned to `"argon2": "^0.45.2"` with zero changes to Prisma (`^7.10.1`) or any unrelated dependencies.
- `Backend/package-lock.json` updated strictly to `cross-spawn@7.1.2`.

### 2.3 Verification Outputs

#### Dependency Tree (`npm ls argon2 cross-env cross-spawn`)
```text
opsflow-backend@1.0.0 D:\Final_Project\Ops Flow\opsFlow\Backend
+-- argon2@0.45.2
| `-- cross-env@10.1.0
|   `-- cross-spawn@7.1.2
+-- jest@30.5.2
| `-- @jest/core@30.5.2
|   `-- jest-changed-files@30.5.1
|     `-- execa@5.1.1
|       `-- cross-spawn@7.1.2 deduped
`-- prisma@7.10.1
  `-- @prisma/dev@0.24.17
    `-- foreground-child@3.3.1
      `-- cross-spawn@7.1.2 deduped
```

#### Production Dependency Audit (`npm audit --omit=dev`)
```text
# npm audit report

effect  <=3.22.0
Severity: high
Effect: ReDoS in Schema.TemplateLiteral compiled regex - https://github.com/advisories/GHSA-7589-6fvf-x4pw
fix available via `npm audit fix --force`
Will install prisma@6.12.0, which is a breaking change
node_modules/effect
  @prisma/config  >=6.13.0-dev.1
  Depends on vulnerable versions of effect
  node_modules/@prisma/config
    prisma  >=6.13.0-dev.1
    Depends on vulnerable versions of @prisma/config
    node_modules/prisma

3 high severity vulnerabilities

To address all issues (including breaking changes), run:
  npm audit fix --force
```
- **Result:** Critical vulnerability `GHSA-ghv9-86vm-4v8m` is **100% resolved** (`0` critical vulnerabilities). Only the pre-existing B3 Prisma CLI `effect` finding (`3 high`) remains; `npm audit fix --force` was not executed.

---

## 3. Hardened Verification Limits & Error Classification (Tasks 2–4)

### 3.1 Application-Specific Verification Limits (`PASSWORD_VERIFY_LIMITS`)
These bounds are **application-specific resource-protection limits** enforced before invoking the Argon2 provider (not universal Argon2 specification limits):

| Constraint | Value / Range | Rationale |
| :--- | :--- | :--- |
| **Algorithm** | `argon2id` only | Rejects `argon2i`, `argon2d`, bcrypt, etc. |
| **Version** | `v=19` only | OpsFlow has zero legacy pre-v19 accounts (`v=16` rejected). |
| **Max Encoded Hash Length** | `512` characters | Blocks oversized string parsing / DoS payloads early. |
| **Parameters Allowed** | Exact `m`, `t`, `p` only | Rejects unexpected or duplicate params, including associated `data`. |
| **Numeric Integer Safety** | Positive integer without leading zeros + `Number.isSafeInteger` | Rejects malformed integers (`019456`), floats, and integer overflows. |
| **Memory Cost (`m`)** | `max(8 * p, 8)` to `65536` KiB (64 MiB) | Enforces Argon2 algorithm floor while capping RAM allocation per request. |
| **Time Cost (`t`)** | `1` to `4` iterations | Caps CPU duration per verification request. |
| **Parallelism (`p`)** | `1` to `4` threads | Caps thread-pool contention per verification request. |
| **Decoded Salt Length** | `16` to `64` bytes | Ensures strong salt entropy without excessive buffers. |
| **Decoded Digest Length** | `32` to `64` bytes | Ensures >= 256-bit digest strength within practical bounds. |
| **Base64 Encoding** | Canonical unpadded standard Base64 | Rejects `=`, `-`/`_`, invalid chars, and non-zero unused trailing padding bits. |

### 3.2 Error Classification Matrix
- **`INVALID_INPUT` (`400`):** Non-string plaintext password, empty plaintext password (`""`), or malformed UTF-16 unpaired surrogates.
- **`MALFORMED_HASH` (`500`):** Invalid stored hash arguments including **all non-string values** (`null`, `undefined`, numbers, booleans, objects, arrays, Buffers, functions) as well as empty, oversized, non-Argon2id, non-v19, out-of-bounds, unexpected-parameter, or non-canonical Base64 hash strings. Rejected prior to invoking the Argon2 provider.
- **Mismatch (`false`):** Returned only when a valid stored hash and valid plaintext password do not match.
- **`HASHING_FAILED` (`500`) / `VERIFICATION_FAILED` (`500`):** Sanitized internal failures; arbitrary provider messages, passwords, hashes, and `.cause` chains are never exposed.

### 3.3 Generated Hash Output Contract (`hashPassword`)
Before returning from `hashPassword(password)`, the utility strictly parses and validates the provider's output string against:
- Complete 6-segment PHC structure (`$argon2id$v=19$m=19456,t=2,p=1$<salt>$<digest>`), length <= 512
- Algorithm `argon2id` and version `v=19`
- Exact `m=19456`, `t=2`, `p=1` (no extra/associated data params)
- Canonical unpadded Base64 salt decoding to **exact 16 bytes**
- Canonical unpadded Base64 digest decoding to **exact 32 bytes**
Any deviation throws sanitized `PasswordError(PASSWORD_ERROR_CODES.HASHING_FAILED, ..., 500)`.

---

## 4. Updated Password Utility Source Code (`Backend/src/utils/password.js`)

```javascript
import argon2 from 'argon2';

/**
 * Immutable Argon2id hashing configuration for OpsFlow (Milestone B4.4 & B4.4.1).
 *
 * Parameters align with OWASP Password Storage Cheat Sheet guidance for Argon2id:
 * - Algorithm: Argon2id (hybrid side-channel + GPU/ASIC resistance)
 * - Argon2 version: 19 (0x13)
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

export const EXPECTED_ARGON2_VERSION = 19;
export const GENERATED_SALT_LENGTH_BYTES = 16;

/**
 * Application-specific practical verification bounds for OpsFlow (Milestone B4.4.1).
 *
 * NOTE: These are application-level resource-protection bounds, NOT universal Argon2
 * specification limits. Enforcing practical bounds before invoking the native Argon2id
 * provider protects the Node.js service against memory exhaustion and CPU denial-of-service
 * via tampered or oversized stored hash strings.
 */
export const PASSWORD_VERIFY_LIMITS = Object.freeze({
  maxEncodedLength: 512,
  supportedVersion: EXPECTED_ARGON2_VERSION,
  minTimeCost: 1,
  maxTimeCost: 4,
  minParallelism: 1,
  maxParallelism: 4,
  maxMemoryCost: 65536, // 64 MiB (KiB); minimum is dynamically max(8 * parallelism, 8)
  minSaltBytes: 16,
  maxSaltBytes: 64,
  minDigestBytes: 32,
  maxDigestBytes: 64,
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
 * Decodes and validates a canonical unpadded standard Base64 string (PHC encoding).
 * Rejects padded ('='), URL-safe ('-'/'_'), non-Base64 characters, invalid lengths,
 * and non-canonical trailing padding bits.
 *
 * @param {string} encoded
 * @returns {Buffer|null} Decoded Buffer if canonical unpadded Base64, otherwise null
 */
function decodeCanonicalUnpaddedBase64(encoded) {
  if (typeof encoded !== 'string' || encoded.length === 0) {
    return null;
  }

  // Standard Base64 alphabet without '=' padding
  if (!/^[A-Za-z0-9+/]+$/.test(encoded)) {
    return null;
  }

  // Length mod 4 === 1 cannot encode an integral number of bytes
  if (encoded.length % 4 === 1) {
    return null;
  }

  const decoded = Buffer.from(encoded, 'base64');
  if (decoded.byteLength === 0) {
    return null;
  }

  const canonical = decoded.toString('base64').replace(/=+$/, '');
  if (canonical !== encoded) {
    return null;
  }

  return decoded;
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
 * Parses and validates an encoded Argon2id PHC string against structural and byte-length rules.
 * Rejects unsupported versions, unexpected parameters (including associated data),
 * non-safe integers, non-canonical Base64, and out-of-bounds dimensions.
 *
 * @param {unknown} encodedHash
 * @param {Object} options
 * @returns {{ m: number, t: number, p: number, saltBytes: Buffer, digestBytes: Buffer }}
 */
function parseAndValidateArgon2idPhc(encodedHash, options) {
  const {
    errorCode,
    defaultMessage,
    minMemoryCost,
    maxMemoryCost,
    minTimeCost,
    maxTimeCost,
    minParallelism,
    maxParallelism,
    minSaltBytes,
    maxSaltBytes,
    minDigestBytes,
    maxDigestBytes,
  } = options;

  const fail = (detail) => {
    throw new PasswordError(errorCode, detail || defaultMessage, 500);
  };

  if (typeof encodedHash !== 'string') {
    fail(defaultMessage);
  }

  if (
    encodedHash.length === 0 ||
    encodedHash.length > PASSWORD_VERIFY_LIMITS.maxEncodedLength ||
    !isWellFormedUnicode(encodedHash)
  ) {
    fail(defaultMessage);
  }

  const segments = encodedHash.split('$');
  if (segments.length !== 6 || segments[0] !== '') {
    fail(defaultMessage);
  }

  const [, algorithm, versionSegment, paramsSegment, saltSegment, digestSegment] = segments;

  if (algorithm !== 'argon2id') {
    fail(defaultMessage);
  }

  if (versionSegment !== `v=${PASSWORD_VERIFY_LIMITS.supportedVersion}`) {
    fail(defaultMessage);
  }

  const paramEntries = paramsSegment.split(',');
  if (paramEntries.length !== 3) {
    fail(defaultMessage);
  }

  const parsedParams = new Map();
  for (const entry of paramEntries) {
    const eqIndex = entry.indexOf('=');
    if (eqIndex <= 0 || eqIndex === entry.length - 1) {
      fail(defaultMessage);
    }
    const key = entry.slice(0, eqIndex);
    const val = entry.slice(eqIndex + 1);

    // Only m, t, and p are supported; unexpected parameters (including associated data) are rejected
    if (parsedParams.has(key) || (key !== 'm' && key !== 't' && key !== 'p')) {
      fail(defaultMessage);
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
    fail(defaultMessage);
  }

  const m = Number(mStr);
  const t = Number(tStr);
  const p = Number(pStr);

  if (!Number.isSafeInteger(m) || !Number.isSafeInteger(t) || !Number.isSafeInteger(p)) {
    fail(defaultMessage);
  }

  // Enforce Argon2 minimum (m >= 8 * p, t >= 1, p >= 1) and configured limits
  if (
    p < Math.max(1, minParallelism) ||
    p > maxParallelism ||
    t < Math.max(1, minTimeCost) ||
    t > maxTimeCost ||
    m < Math.max(8 * p, minMemoryCost) ||
    m > maxMemoryCost
  ) {
    fail(defaultMessage);
  }

  const saltBytes = decodeCanonicalUnpaddedBase64(saltSegment);
  if (!saltBytes || saltBytes.byteLength < minSaltBytes || saltBytes.byteLength > maxSaltBytes) {
    fail(defaultMessage);
  }

  const digestBytes = decodeCanonicalUnpaddedBase64(digestSegment);
  if (
    !digestBytes ||
    digestBytes.byteLength < minDigestBytes ||
    digestBytes.byteLength > maxDigestBytes
  ) {
    fail(defaultMessage);
  }

  return { m, t, p, saltBytes, digestBytes };
}

/**
 * Validates that a stored hash satisfies OpsFlow's practical Argon2id verification rules.
 * Throws PasswordError(MALFORMED_HASH, 500) for all invalid, non-string, oversized,
 * unsupported, or corrupted stored hash inputs before invoking Argon2.
 *
 * @param {unknown} passwordHash
 */
function assertValidStoredArgon2idHash(passwordHash) {
  parseAndValidateArgon2idPhc(passwordHash, {
    errorCode: PASSWORD_ERROR_CODES.MALFORMED_HASH,
    defaultMessage: 'Stored password hash is malformed or unsupported',
    minMemoryCost: 8,
    maxMemoryCost: PASSWORD_VERIFY_LIMITS.maxMemoryCost,
    minTimeCost: PASSWORD_VERIFY_LIMITS.minTimeCost,
    maxTimeCost: PASSWORD_VERIFY_LIMITS.maxTimeCost,
    minParallelism: PASSWORD_VERIFY_LIMITS.minParallelism,
    maxParallelism: PASSWORD_VERIFY_LIMITS.maxParallelism,
    minSaltBytes: PASSWORD_VERIFY_LIMITS.minSaltBytes,
    maxSaltBytes: PASSWORD_VERIFY_LIMITS.maxSaltBytes,
    minDigestBytes: PASSWORD_VERIFY_LIMITS.minDigestBytes,
    maxDigestBytes: PASSWORD_VERIFY_LIMITS.maxDigestBytes,
  });
}

/**
 * Validates that a newly generated hash strictly matches OpsFlow's configured Argon2id output contract.
 * Throws PasswordError(HASHING_FAILED, 500) if provider output deviates in structure or parameters.
 *
 * @param {unknown} encodedHash
 */
function assertValidGeneratedArgon2idHash(encodedHash) {
  parseAndValidateArgon2idPhc(encodedHash, {
    errorCode: PASSWORD_ERROR_CODES.HASHING_FAILED,
    defaultMessage: 'Password hashing failed due to an internal error',
    minMemoryCost: PASSWORD_HASH_CONFIG.memoryCost,
    maxMemoryCost: PASSWORD_HASH_CONFIG.memoryCost,
    minTimeCost: PASSWORD_HASH_CONFIG.timeCost,
    maxTimeCost: PASSWORD_HASH_CONFIG.timeCost,
    minParallelism: PASSWORD_HASH_CONFIG.parallelism,
    maxParallelism: PASSWORD_HASH_CONFIG.parallelism,
    minSaltBytes: GENERATED_SALT_LENGTH_BYTES,
    maxSaltBytes: GENERATED_SALT_LENGTH_BYTES,
    minDigestBytes: PASSWORD_HASH_CONFIG.hashLength,
    maxDigestBytes: PASSWORD_HASH_CONFIG.hashLength,
  });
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
   * Validates generated provider output before returning.
   *
   * @param {string} password - Non-empty, well-formed Unicode string
   * @returns {Promise<string>} Complete encoded Argon2id PHC hash string
   */
  async function hashPassword(password) {
    assertValidPasswordInput(password);

    try {
      const encodedHash = await argon2Provider.hash(password, { ...PASSWORD_HASH_CONFIG });
      assertValidGeneratedArgon2idHash(encodedHash);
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
   * Enforces practical verification bounds before invoking the Argon2 provider.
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

## 5. Automated Test Results

| Test Suite / Command | Suites | Tests Passed | Failures | Duration | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `node --experimental-vm-modules node_modules/jest/bin/jest.js tests/password.test.js` | 1 | **97** | 0 | 1.946 s | Real `argon2` for core flows + DI guards confirming excessive/malformed hashes never invoke `argon2.verify`. |
| `npm test` (complete backend unit suite) | 7 | **219** | 0 | 10.821 s | Includes all 97 password tests + all 122 existing B3 unit tests. |
| `npm test -- --run` (Frontend validation suite) | 14 | **61** | 0 | 177.28 ms | Frontend files unmodified and passing cleanly. |

---

## 6. Remaining Limitations & Follow-Up Items

1. **Prisma CLI Transitive Advisory (`effect <=3.22.0`):** Pre-existing high-severity advisory in `@prisma/config -> prisma` CLI (not runtime API); resolving via `--force` would break Prisma 7 by downgrading to `6.12.0`.
2. **Thread Pool Contention Under High Concurrency:** Argon2id KDF runs on libuv's worker pool (`UV_THREADPOOL_SIZE=4` default). Rate-limiting and thread-pool tuning remain required in auth endpoint and deployment milestones.
3. **Frontend Unicode Length Semantics (`validateNewPassword`):** Deferred from B4.4 to B4.5 per scope boundaries (`password.length` UTF-16 code units vs Unicode code points).

---

## 7. Git Status

- `git diff --check`: Exited with code `0` (zero whitespace errors).
- `git status --short`:
  - `M Backend/package-lock.json`
  - `M Backend/package.json`
  - `?? Backend/src/utils/` (`Backend/src/utils/password.js`)
  - `?? Backend/tests/password.test.js`
  - `?? docs/designs/`
  - `?? docs/milestone-b4-4-report.md`
  - `?? docs/milestone-b4-4-1-report.md`
  - `?? docs/screenshots/`
- No files in `Frontend/` or `Backend/prisma/` were touched; nothing was staged, committed, pushed, or merged.
