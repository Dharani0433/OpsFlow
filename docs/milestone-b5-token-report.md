# OpsFlow — Milestone B5 Batch 1: Shared Secure Token Utility Report

**Project:** OpsFlow — Multi-tenant SaaS for Project, Issue & Incident Management
**Developer:** Developer A
**Working Branch:** `feature/auth-verification`
**Committed HEAD:** `ed14bde` (`Merge pull request #2 from Dharani0433/feature/auth-registration`)
**Milestone:** Phase 2.5, Batch 1 (B5.1–B5.3) — Shared Secure Authentication Token Utility (`AUTH-TOKEN-001`)
**Date:** December 5, 2026
**Environment:** Windows | Node.js `v24.12.0` | ES Modules | Native `node:crypto` | Jest `30.5.2`

---

## 1. Implementation Summary

Implemented and unit-tested OpsFlow's shared cryptographic token utility (`Backend/src/utils/token.js`) for email verification (`EMAIL_VERIFICATION`), password recovery (`PASSWORD_RESET`), and employee invitations (`Invitation`), strictly independent of Express, Prisma, PostgreSQL, email delivery, and environment configuration.

- `generateToken()`: synchronously generates `32` CSPRNG bytes via `crypto.randomBytes(32)` and returns an exact `64`-character lowercase hexadecimal string.
- `hashToken(rawToken)`: strictly accepts only primitive strings of exact length `64` matching lowercase hex (`^[0-9a-f]{64}$`, rejecting non-strings, uppercase, whitespace, ``/`
`, NUL bytes, and non-ASCII without trimming or normalizing) and computes SHA-256 over the UTF-8 representation (`crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex')`), matching the database `chk_*_token_hash_format` constraint (`^[a-f0-9]{64}$`).
- `TokenError` & `TOKEN_ERROR_CODES`: distinguishes invalid inputs (`TOKEN_INVALID_INPUT`, `400`) from internal CSPRNG/hashing failures (`TOKEN_GENERATION_FAILED`, `TOKEN_HASHING_FAILED`, `500`) without exposing raw tokens, hashes, or internal crypto provider error details.

---

## 2. Exact Complete Source — `Backend/src/utils/token.js`

```javascript
import crypto from 'node:crypto';

/**
 * ============================================================================
 * OpsFlow Shared Secure Authentication Token Utility (Milestone B5.1–B5.3)
 * ============================================================================
 *
 * Implements AUTH-TOKEN-001 cryptographic token primitives for:
 * - Email verification (`EMAIL_VERIFICATION`, provisional expiration: 24 hours)
 * - Password recovery (`PASSWORD_RESET`, AUTH-TOKEN-001 expiration: 15 minutes)
 * - Employee invitations (existing `Invitation` model)
 *
 * AUTH-TOKEN-001 Lifecycle Contract for Feature Services:
 * 1. Raw tokens are used ONLY for outbound delivery and client submission.
 * 2. Only SHA-256 digests (`hashToken(rawToken)`) are persisted in PostgreSQL
 *    (`chk_*_token_hash_format`: `^[a-f0-9]{64}$`).
 * 3. Token expiration (`expiresAt`), revocation (`revokedAt`), consumption (`usedAt`),
 *    and purpose enforcement belong to the consuming feature service, never this utility.
 * 4. Token consumption MUST be atomic and concurrency-safe inside a database transaction.
 * 5. A token MUST be treated as expired whenever `now >= expiresAt`.
 * 6. Issuing a replacement token MUST NOT revoke unrelated token types for that user.
 * 7. NEVER log raw tokens or SHA-256 token hashes.
 *
 * Pure utility: strictly independent of Express, Prisma, PostgreSQL, email, and env config.
 */

export const TOKEN_BYTE_LENGTH = 32;
export const TOKEN_HEX_LENGTH = 64;

export const AUTH_TOKEN_LIFECYCLE_CONTRACT = Object.freeze({
  rawByteLength: TOKEN_BYTE_LENGTH,
  hexLength: TOKEN_HEX_LENGTH,
  passwordResetExpirationMs: 15 * 60 * 1000, // 15 minutes (AUTH-TOKEN-001)
  emailVerificationExpirationMs: 24 * 60 * 60 * 1000, // Provisional 24 hours
});

/**
 * Documented error codes thrown by the OpsFlow shared token utility.
 */
export const TOKEN_ERROR_CODES = Object.freeze({
  INVALID_INPUT: 'TOKEN_INVALID_INPUT',
  GENERATION_FAILED: 'TOKEN_GENERATION_FAILED',
  HASHING_FAILED: 'TOKEN_HASHING_FAILED',
});

const LOWERCASE_HEX_64_REGEX = /^[0-9a-f]{64}$/;

/**
 * Sanitized error class for authentication token generation and hashing failures.
 * Never embeds raw tokens, token hashes, or original crypto provider messages.
 */
export class TokenError extends Error {
  /**
   * @param {string} code - One of TOKEN_ERROR_CODES
   * @param {string} message - Safe, sanitized diagnostic message
   * @param {number} [statusCode=500] - Suggested HTTP status code
   */
  constructor(code, message, statusCode = 500) {
    super(message);
    this.name = 'TokenError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

/**
 * Checks whether a value is a strict 64-character lowercase hexadecimal string
 * without trimming, normalizing, or permitting trailing newlines (`\n`/`\r`).
 *
 * @param {unknown} value
 * @returns {boolean}
 */
function isValidRawTokenFormat(value) {
  if (typeof value !== 'string') {
    return false;
  }

  if (value.length !== TOKEN_HEX_LENGTH) {
    return false;
  }

  // Explicit whitespace/control-char rejection in addition to exact length & hex check
  if (/[\s\r\n\0]/.test(value)) {
    return false;
  }

  return LOWERCASE_HEX_64_REGEX.test(value);
}

/**
 * Generates a fresh 256-bit cryptographically secure random authentication token
 * encoded as 64 lowercase hexadecimal characters.
 *
 * @returns {string} 64-character lowercase hexadecimal token
 * @throws {TokenError} TOKEN_GENERATION_FAILED on unexpected CSPRNG failure
 */
export function generateToken() {
  try {
    const randomBuffer = crypto.randomBytes(TOKEN_BYTE_LENGTH);
    if (!Buffer.isBuffer(randomBuffer) || randomBuffer.length !== TOKEN_BYTE_LENGTH) {
      throw new Error('Unexpected random byte buffer length');
    }

    const token = randomBuffer.toString('hex');
    if (!isValidRawTokenFormat(token)) {
      throw new Error('Unexpected encoded token format');
    }

    return token;
  } catch (_err) {
    throw new TokenError(
      TOKEN_ERROR_CODES.GENERATION_FAILED,
      'Unable to generate secure authentication token',
      500
    );
  }
}

/**
 * Computes the SHA-256 digest over the UTF-8 representation of a raw 64-character
 * lowercase hexadecimal token string (AUTH-TOKEN-001).
 *
 * Note: Does NOT trim, lowercase, or decode hex into binary bytes before hashing.
 *
 * @param {string} rawToken - Exact 64-character lowercase hexadecimal token
 * @returns {string} 64-character lowercase hexadecimal SHA-256 digest
 * @throws {TokenError} TOKEN_INVALID_INPUT or TOKEN_HASHING_FAILED
 */
export function hashToken(rawToken) {
  if (!isValidRawTokenFormat(rawToken)) {
    throw new TokenError(
      TOKEN_ERROR_CODES.INVALID_INPUT,
      'Token must be an exact 64-character lowercase hexadecimal string',
      400
    );
  }

  try {
    const digest = crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
    if (!isValidRawTokenFormat(digest)) {
      throw new Error('Unexpected digest format');
    }

    return digest;
  } catch (_err) {
    throw new TokenError(
      TOKEN_ERROR_CODES.HASHING_FAILED,
      'Unable to hash authentication token',
      500
    );
  }
}
```

---

## 3. Exact Complete Source — `Backend/tests/token.test.js`

```javascript
import crypto from 'node:crypto';
import { jest } from '@jest/globals';
import {
  generateToken,
  hashToken,
  TokenError,
  TOKEN_ERROR_CODES,
  TOKEN_BYTE_LENGTH,
  TOKEN_HEX_LENGTH,
  AUTH_TOKEN_LIFECYCLE_CONTRACT,
} from '../src/utils/token.js';

const LOWERCASE_HEX_64_REGEX = /^[0-9a-f]{64}$/;

describe('OpsFlow Shared Authentication Token Utility Tests (Milestone B5.1–B5.3)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('1. Token Generation (generateToken)', () => {
    test('returns a primitive 64-character lowercase hexadecimal string synchronously', () => {
      const token = generateToken();

      expect(typeof token).toBe('string');
      expect(token.length).toBe(64);
      expect(token).toMatch(LOWERCASE_HEX_64_REGEX);
      expect(token).toBe(token.toLowerCase());
      expect(TOKEN_BYTE_LENGTH).toBe(32);
      expect(TOKEN_HEX_LENGTH).toBe(64);
    });

    test('calls crypto.randomBytes(32) using native CSPRNG', () => {
      const randomBytesSpy = jest.spyOn(crypto, 'randomBytes');

      const token = generateToken();

      expect(randomBytesSpy).toHaveBeenCalledTimes(1);
      expect(randomBytesSpy).toHaveBeenCalledWith(32);
      expect(token).toMatch(LOWERCASE_HEX_64_REGEX);
    });

    test('produces distinct tokens across a sample of 256 calls (basic sanity check, not proof of cryptographic security)', () => {
      const generated = new Set();
      const sampleSize = 256;

      for (let i = 0; i < sampleSize; i += 1) {
        const token = generateToken();
        expect(typeof token).toBe('string');
        expect(token.length).toBe(64);
        expect(token).toMatch(LOWERCASE_HEX_64_REGEX);
        generated.add(token);
      }

      expect(generated.size).toBe(sampleSize);
    });

    test('converts unexpected CSPRNG failures and invalid buffer outputs into sanitized TokenError', () => {
      const randomBytesSpy = jest.spyOn(crypto, 'randomBytes');

      randomBytesSpy.mockImplementationOnce(() => {
        throw new Error('OpenSSL RNG entropy exhaustion internal detail 0xDEADBEEF');
      });

      let thrownErr;
      try {
        generateToken();
      } catch (err) {
        thrownErr = err;
      }

      expect(thrownErr).toBeInstanceOf(TokenError);
      expect(thrownErr.code).toBe(TOKEN_ERROR_CODES.GENERATION_FAILED);
      expect(thrownErr.statusCode).toBe(500);
      expect(thrownErr.message).not.toContain('OpenSSL');
      expect(thrownErr.message).not.toContain('0xDEADBEEF');

      // Short buffer returned unexpectedly must also fail safely
      randomBytesSpy.mockReturnValueOnce(Buffer.alloc(16));
      expect(() => generateToken()).toThrow(TokenError);
    });
  });

  describe('2. Token Hashing (hashToken)', () => {
    test('hashes valid 64-char lowercase hex token deterministically to 64-char lowercase hex SHA-256', () => {
      const rawToken = '0123456789abcdef'.repeat(4);

      const hash1 = hashToken(rawToken);
      const hash2 = hashToken(rawToken);

      expect(typeof hash1).toBe('string');
      expect(hash1.length).toBe(64);
      expect(hash1).toMatch(LOWERCASE_HEX_64_REGEX);
      expect(hash1).toBe(hash2);
    });

    test('produces different hashes for different valid tokens', () => {
      const tokenA = 'a'.repeat(64);
      const tokenB = 'b'.repeat(64);

      const hashA = hashToken(tokenA);
      const hashB = hashToken(tokenB);

      expect(hashA).not.toBe(hashB);
      expect(hashA).toMatch(LOWERCASE_HEX_64_REGEX);
      expect(hashB).toMatch(LOWERCASE_HEX_64_REGEX);
    });

    test('matches fixed known-answer SHA-256 over UTF-8 string and differs from decoded binary hex hashing', () => {
      const knownRaw = '0123456789abcdef'.repeat(4);
      // SHA-256 of the 64-byte UTF-8 ASCII string "0123456789abcdef..."
      const expectedUtf8Sha256 =
        'a8ae6e6ee929abea3afcfc5258c8ccd6f85273e0d4626d26c7279f3250f77c8e';
      // SHA-256 if hex were erroneously decoded to 32 binary bytes first
      const decodedBinaryHexSha256 =
        '4884fdaafea47c29fea7159d0daddd9c085d6200e1359e85bb81736af6b7c837';

      const actualHash = hashToken(knownRaw);

      expect(actualHash).toBe(expectedUtf8Sha256);
      expect(actualHash).not.toBe(decodedBinaryHexSha256);

      // Second independent known-answer check ("a" * 64)
      expect(hashToken('a'.repeat(64))).toBe(
        'ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb'
      );
      expect(hashToken('a'.repeat(64))).not.toBe(
        'e0e77a507412b120f6ede61f62295b1a7b2ff19d3dcc8f7253e51663470c888e'
      );
    });

    test('hashes freshly generated tokens cleanly', () => {
      const rawToken = generateToken();
      const tokenHash = hashToken(rawToken);

      expect(tokenHash).toMatch(LOWERCASE_HEX_64_REGEX);
      expect(tokenHash).not.toBe(rawToken);
    });
  });

  describe('3. Strict Invalid Input Rejection (hashToken)', () => {
    const invalidInputs = [
      ['undefined', undefined],
      ['null', null],
      ['number', 123456],
      ['NaN', Number.NaN],
      ['boolean true', true],
      ['boolean false', false],
      ['plain object', {}],
      ['object with toString returning valid token', { toString: () => 'a'.repeat(64) }],
      ['empty array', []],
      ['array containing valid token', ['a'.repeat(64)]],
      ['Buffer containing 64 hex ASCII bytes', Buffer.from('a'.repeat(64), 'utf8')],
      ['Buffer containing 32 raw bytes', Buffer.alloc(32, 0xaa)],
      // eslint-disable-next-line no-new-wrappers
      ['boxed String object', new String('a'.repeat(64))],
      ['empty string', ''],
      ['63-character lowercase hex string', 'a'.repeat(63)],
      ['65-character lowercase hex string', 'a'.repeat(65)],
      ['uppercase hexadecimal (all uppercase)', 'A'.repeat(64)],
      ['mixed-case hexadecimal', `${'a'.repeat(32)}${'F'.repeat(32)}`],
      ['non-hexadecimal ASCII characters', 'g'.repeat(64)],
      ['non-hexadecimal symbol characters', `${'a'.repeat(63)}!`],
      ['leading space (64 total)', ` ${'a'.repeat(63)}`],
      ['leading space (65 total)', ` ${'a'.repeat(64)}`],
      ['trailing space (64 total)', `${'a'.repeat(63)} `],
      ['trailing space (65 total)', `${'a'.repeat(64)} `],
      ['internal whitespace', `${'a'.repeat(31)}  ${'a'.repeat(31)}`],
      ['trailing newline LF (65 total)', `${'a'.repeat(64)}\n`],
      ['trailing newline LF (64 total)', `${'a'.repeat(63)}\n`],
      ['trailing carriage return CR (64 total)', `${'a'.repeat(63)}\r`],
      ['trailing CRLF', `${'a'.repeat(62)}\r\n`],
      ['embedded null character', `${'a'.repeat(32)}\0${'a'.repeat(31)}`],
      ['non-ASCII character (64 UTF-16 length)', `é${'a'.repeat(63)}`],
      ['non-ASCII emoji surrogate pair', `🔐${'a'.repeat(62)}`],
    ];

    test.each(invalidInputs)(
      'rejects %s without trimming or normalizing',
      (_label, badInput) => {
        let caught;
        try {
          hashToken(badInput);
        } catch (err) {
          caught = err;
        }

        expect(caught).toBeInstanceOf(TokenError);
        expect(caught.code).toBe(TOKEN_ERROR_CODES.INVALID_INPUT);
        expect(caught.statusCode).toBe(400);
      }
    );
  });

  describe('4. Security & Diagnostic Isolation', () => {
    test('thrown errors never expose raw token values or sensitive crypto provider errors', () => {
      const sensitiveRawSuffix = 'deadbeefcafebabe'.repeat(4);
      const invalidSentinel = `${sensitiveRawSuffix}!`;

      let invalidErr;
      try {
        hashToken(invalidSentinel);
      } catch (err) {
        invalidErr = err;
      }

      expect(invalidErr).toBeInstanceOf(TokenError);
      expect(invalidErr.message).not.toContain('deadbeef');
      expect(invalidErr.message).not.toContain(invalidSentinel);

      const createHashSpy = jest.spyOn(crypto, 'createHash').mockImplementationOnce(() => {
        throw new Error('Secret crypto provider failure: HSM key handle 0x99887766');
      });

      let cryptoErr;
      try {
        hashToken(sensitiveRawSuffix);
      } catch (err) {
        cryptoErr = err;
      }

      expect(createHashSpy).toHaveBeenCalledTimes(1);
      expect(cryptoErr).toBeInstanceOf(TokenError);
      expect(cryptoErr.code).toBe(TOKEN_ERROR_CODES.HASHING_FAILED);
      expect(cryptoErr.statusCode).toBe(500);
      expect(cryptoErr.message).not.toContain('HSM');
      expect(cryptoErr.message).not.toContain('0x99887766');
      expect(cryptoErr.message).not.toContain(sensitiveRawSuffix);
    });

    test('never logs token values or digests to console during generation or hashing', () => {
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {});

      const raw = generateToken();
      hashToken(raw);
      expect(() => hashToken('invalid')).toThrow(TokenError);

      expect(logSpy).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
      expect(infoSpy).not.toHaveBeenCalled();
    });

    test('exposes immutable AUTH_TOKEN_LIFECYCLE_CONTRACT constants per AUTH-TOKEN-001', () => {
      expect(Object.isFrozen(AUTH_TOKEN_LIFECYCLE_CONTRACT)).toBe(true);
      expect(AUTH_TOKEN_LIFECYCLE_CONTRACT.passwordResetExpirationMs).toBe(15 * 60 * 1000);
      expect(AUTH_TOKEN_LIFECYCLE_CONTRACT.emailVerificationExpirationMs).toBe(24 * 60 * 60 * 1000);
      expect(AUTH_TOKEN_LIFECYCLE_CONTRACT.rawByteLength).toBe(32);
      expect(AUTH_TOKEN_LIFECYCLE_CONTRACT.hexLength).toBe(64);
    });
  });
});
```

---

## 4. AUTH-TOKEN-001 Compatibility Checklist

| Contract Requirement | Verification |
| :--- | :--- |
| 256-bit CSPRNG (`crypto.randomBytes(32)`) -> 64 lowercase hex string | Verified (`generateToken`) |
| SHA-256 over UTF-8 of raw 64-char lowercase hex string (not decoded bytes) | Verified (`hashToken` + known-answer tests) |
| Compatible with PostgreSQL `chk_*_token_hash_format` (`^[a-f0-9]{64}$`) | Verified across `sessions`, `auth_tokens`, `invitations` |
| Raw tokens never logged or embedded in thrown `TokenError` messages | Verified in unit tests |
| Utility has zero Express/Prisma/DB/email/env coupling | Verified by imports and isolation |
| Expiration owned by consuming feature services (`15m` recovery / `24h` provisional email verification) | Documented in `AUTH_TOKEN_LIFECYCLE_CONTRACT` (`B5.4+` scope) |

---

## 5. Known-Answer Hashing Evidence

- Input `"0123456789abcdef".repeat(4)` (`64` lowercase hex UTF-8 chars):
  - **Expected UTF-8 SHA-256 (`hashToken` output):** `a8ae6e6ee929abea3afcfc5258c8ccd6f85273e0d4626d26c7279f3250f77c8e`
  - **Rejected binary-decoded SHA-256 (`Buffer.from(raw, 'hex')`):** `4884fdaafea47c29fea7159d0daddd9c085d6200e1359e85bb81736af6b7c837`
- Input `"a".repeat(64)`:
  - **Expected UTF-8 SHA-256:** `ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb`
  - **Rejected binary-decoded SHA-256:** `e0e77a507412b120f6ede61f62295b1a7b2ff19d3dcc8f7253e51663470c888e`

---

## 6. Actual Test Commands, Outputs & Exit Codes

| Check | Command | Observed Result | Exit Code |
| :--- | :--- | :--- | :---: |
| Syntax checks | `node --check src/utils/token.js` & `node --check tests/token.test.js` | `Syntax checks passed` | `0` |
| Focused token tests | `node --experimental-vm-modules node_modules/jest/bin/jest.js tests/token.test.js --runInBand --verbose` | `1 / 1` suite, **`43 / 43` passed** (`3.111 s`) | `0` |
| Full Backend unit/API suite | `npm test` (`Backend`) | `17 / 17` suites, **`491 / 491` passed** (`36.581 s`; `448` existing + `43` new) | `0` |

*(PostgreSQL integration and Frontend tests were not rerun because this batch is an isolated pure utility without database, Express, or frontend modifications.)*

---

## 7. Git Status, Whitespace & File Inventory

- **Branch & HEAD:** `## feature/auth-verification...origin/feature/auth-verification` at `ed14bde`
- **Created Authorized Files (`3`):**
  1. `Backend/src/utils/token.js`
  2. `Backend/tests/token.test.js`
  3. `docs/milestone-b5-token-report.md`
- **Existing Untracked Pre-Existing Dirs (Untouched):** `docs/designs/`, `docs/screenshots/`
- **Tracked Modifications:** `0` (`git diff --stat` empty; `git diff --check` exited `0`)
- **Trailing Whitespace Verification:** Verified `0` trailing whitespace lines across `Backend/src/utils/token.js`, `Backend/tests/token.test.js`, and `docs/milestone-b5-token-report.md`.
- **Git Operations:** No staging, committing, pushing, merging, or branch switching executed.

---

## 8. Remaining Limitations & Blockers/Deviations

- **Remaining Limitations:**
  - `Backend/src/utils/token.js` implements pure cryptographic token generation and hashing primitives only; database storage (`auth_tokens` / `invitations`), purpose validation, atomic consumption (`now >= expiresAt`, `usedAt`, `revokedAt`), HTTP routes, and outbound email delivery belong to subsequent B5 batches and Developer B features.
  - Repeated `generateToken()` uniqueness assertions in `token.test.js` verify basic runtime sanity over `256` calls and do not constitute formal statistical proof of CSPRNG entropy.
- **Blockers or Deviations:** None.
