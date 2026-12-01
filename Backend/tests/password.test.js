import { jest } from '@jest/globals';
import argon2 from 'argon2';
import {
  PASSWORD_HASH_CONFIG,
  PASSWORD_VERIFY_LIMITS,
  PASSWORD_ERROR_CODES,
  PasswordError,
  hashPassword,
  verifyPassword,
  createPasswordUtility,
} from '../src/utils/password.js';

const CANONICAL_16B_B64 = Buffer.alloc(16, 0).toString('base64').replace(/=+$/, '');
const CANONICAL_32B_B64 = Buffer.alloc(32, 0).toString('base64').replace(/=+$/, '');
const CANONICAL_64B_B64 = Buffer.alloc(64, 1).toString('base64').replace(/=+$/, '');
const SHORT_15B_B64 = Buffer.alloc(15, 0).toString('base64').replace(/=+$/, '');
const LONG_65B_B64 = Buffer.alloc(65, 1).toString('base64').replace(/=+$/, '');
const SHORT_31B_B64 = Buffer.alloc(31, 0).toString('base64').replace(/=+$/, '');
// Non-canonical trailing bits: 16 bytes = 22 chars (4 unused bits); flipping last 'A' -> 'B' sets unused bit
const NONCANONICAL_16B_B64 = `${CANONICAL_16B_B64.slice(0, -1)}B`;
// Non-canonical trailing bits: 32 bytes = 43 chars (2 unused bits); flipping last 'A' -> 'B' sets unused bit
const NONCANONICAL_32B_B64 = `${CANONICAL_32B_B4_PREFIX(CANONICAL_32B_B64)}B`;

function CANONICAL_32B_B4_PREFIX(s) {
  return s.slice(0, -1);
}

describe('OpsFlow Password Hashing Utility (Milestone B4.4 & B4.4.1)', () => {
  describe('1. Centralized Configuration, Limits & Hash Structure', () => {
    test('exposes immutable centralized Argon2id hashing and verification limit configs', () => {
      expect(Object.isFrozen(PASSWORD_HASH_CONFIG)).toBe(true);
      expect(PASSWORD_HASH_CONFIG).toEqual({
        type: argon2.argon2id,
        memoryCost: 19456,
        timeCost: 2,
        parallelism: 1,
        hashLength: 32,
      });

      expect(Object.isFrozen(PASSWORD_VERIFY_LIMITS)).toBe(true);
      expect(PASSWORD_VERIFY_LIMITS).toEqual({
        maxEncodedLength: 512,
        supportedVersion: 19,
        minTimeCost: 1,
        maxTimeCost: 4,
        minParallelism: 1,
        maxParallelism: 4,
        maxMemoryCost: 65536,
        minSaltBytes: 16,
        maxSaltBytes: 64,
        minDigestBytes: 32,
        maxDigestBytes: 64,
      });

      expect(() => {
        PASSWORD_HASH_CONFIG.memoryCost = 1024;
      }).toThrow(TypeError);

      expect(() => {
        PASSWORD_VERIFY_LIMITS.maxMemoryCost = 999999;
      }).toThrow(TypeError);
    });

    test('1. valid password produces an encoded Argon2id hash', async () => {
      const hash = await hashPassword('synthetic-test-password-1');

      expect(typeof hash).toBe('string');
      expect(hash.startsWith('$argon2id$')).toBe(true);
    });

    test('2. generated hash is not equal to and does not contain the plaintext password', async () => {
      const plaintext = 'OpsFlowSyntheticPass!987';
      const hash = await hashPassword(plaintext);

      expect(hash).not.toBe(plaintext);
      expect(hash).not.toContain(plaintext);
    });

    test('14. encoded hashes contain the expected Argon2id parameters, 16-byte salt, and 32-byte digest', async () => {
      const hash = await hashPassword('OpsFlowParamCheck!42');
      const parts = hash.split('$');

      expect(parts).toHaveLength(6);
      expect(parts[0]).toBe('');
      expect(parts[1]).toBe('argon2id');
      expect(parts[2]).toBe('v=19');
      expect(parts[3]).toBe('m=19456,t=2,p=1');

      const saltBytes = Buffer.from(parts[4], 'base64');
      const digestBytes = Buffer.from(parts[5], 'base64');
      expect(saltBytes.byteLength).toBe(16);
      expect(digestBytes.byteLength).toBe(32);
    });
  });

  describe('2. Core Hashing & Verification Semantics (Real Argon2)', () => {
    test('3. correct password verifies successfully', async () => {
      const password = 'correct horse battery staple';
      const hash = await hashPassword(password);

      const isValid = await verifyPassword(hash, password);
      expect(isValid).toBe(true);
    });

    test('4. incorrect password returns false', async () => {
      const hash = await hashPassword('OpsFlowCorrectSecret!1');

      const isValid = await verifyPassword(hash, 'OpsFlowWrongSecret!2');
      expect(isValid).toBe(false);
    });

    test('5 & 6. identical passwords produce different hashes and both verify independently', async () => {
      const password = 'IdenticalSyntheticPassphrase!';
      const hashA = await hashPassword(password);
      const hashB = await hashPassword(password);

      expect(hashA).not.toBe(hashB);
      expect(await verifyPassword(hashA, password)).toBe(true);
      expect(await verifyPassword(hashB, password)).toBe(true);
    });

    test('7. leading and trailing spaces are preserved without silent trimming', async () => {
      const spacedPassword = '  passphrase with edges  ';
      const hash = await hashPassword(spacedPassword);

      expect(await verifyPassword(hash, spacedPassword)).toBe(true);
      expect(await verifyPassword(hash, spacedPassword.trim())).toBe(false);
      expect(await verifyPassword(hash, '  passphrase with edges')).toBe(false);
      expect(await verifyPassword(hash, 'passphrase with edges  ')).toBe(false);
    });

    test('8. password verification is strictly case-sensitive', async () => {
      const mixedCase = 'CaseSensitiveOpsFlow99';
      const hash = await hashPassword(mixedCase);

      expect(await verifyPassword(hash, mixedCase)).toBe(true);
      expect(await verifyPassword(hash, mixedCase.toLowerCase())).toBe(false);
      expect(await verifyPassword(hash, mixedCase.toUpperCase())).toBe(false);
    });

    test('9. Unicode passwords are supported without silent normalization or modification', async () => {
      const unicodePassword = '🔐🛡️OpsFlow-Üñîçødé-日本語';
      const hash = await hashPassword(unicodePassword);

      expect(await verifyPassword(hash, unicodePassword)).toBe(true);
      expect(await verifyPassword(hash, '🔐🛡️OpsFlow-Unicøde-日本語')).toBe(false);

      // Verify Unicode NFC vs NFD forms are NOT silently normalized
      const nfc = 'caf\u00e9-passphrase';
      const nfd = 'cafe\u0301-passphrase';
      const nfcHash = await hashPassword(nfc);
      expect(await verifyPassword(nfcHash, nfc)).toBe(true);
      expect(await verifyPassword(nfcHash, nfd)).toBe(false);
    });

    test('preserves embedded NUL characters without C-string truncation', async () => {
      const withNul = 'prefix\0suffix';
      const hash = await hashPassword(withNul);

      expect(await verifyPassword(hash, withNul)).toBe(true);
      expect(await verifyPassword(hash, 'prefix')).toBe(false);
    });

    test('10. passwords of 8 and 128 characters can be hashed and verified', async () => {
      const minPolicyPass = 'A'.repeat(8);
      const maxPolicyPass = 'B'.repeat(128);

      const minHash = await hashPassword(minPolicyPass);
      const maxHash = await hashPassword(maxPolicyPass);

      expect(await verifyPassword(minHash, minPolicyPass)).toBe(true);
      expect(await verifyPassword(maxHash, maxPolicyPass)).toBe(true);
      expect(await verifyPassword(maxHash, `${maxPolicyPass}extra`)).toBe(false);
    });

    test('16. password verification does not enforce new-registration minimum or maximum length rules', async () => {
      const singleChar = 'x';
      const legacyShort = 'old1';
      const longPass = 'L'.repeat(150);

      const singleHash = await hashPassword(singleChar);
      const shortHash = await hashPassword(legacyShort);
      const longHash = await hashPassword(longPass);

      expect(await verifyPassword(singleHash, singleChar)).toBe(true);
      expect(await verifyPassword(shortHash, legacyShort)).toBe(true);
      expect(await verifyPassword(longHash, longPass)).toBe(true);
      expect(await verifyPassword(shortHash, 'old2')).toBe(false);
    });
  });

  describe('3. Plaintext Input Validation & Error Classification (INVALID_INPUT / 400)', () => {
    const invalidInputs = [
      null,
      undefined,
      12345678,
      true,
      false,
      {},
      ['password'],
      Buffer.from('password-buffer'),
      () => 'password',
    ];

    test.each(invalidInputs)(
      '11a. hashPassword rejects invalid plaintext argument type with INVALID_INPUT (400): %p',
      async (badInput) => {
        await expect(hashPassword(badInput)).rejects.toMatchObject({
          name: 'PasswordError',
          code: PASSWORD_ERROR_CODES.INVALID_INPUT,
          statusCode: 400,
        });
      }
    );

    test.each(invalidInputs)(
      '11b. verifyPassword rejects invalid plaintext password type with INVALID_INPUT (400): %p',
      async (badInput) => {
        const validHash = `$argon2id$v=19$m=19456,t=2,p=1$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}`;
        const mockVerify = jest.fn();
        const { verifyPassword: isolatedVerify } = createPasswordUtility({
          hash: jest.fn(),
          verify: mockVerify,
        });

        await expect(isolatedVerify(validHash, badInput)).rejects.toMatchObject({
          name: 'PasswordError',
          code: PASSWORD_ERROR_CODES.INVALID_INPUT,
          statusCode: 400,
        });
        expect(mockVerify).not.toHaveBeenCalled();
      }
    );

    test('12. empty password input is rejected with INVALID_INPUT (400) in both hashPassword and verifyPassword', async () => {
      await expect(hashPassword('')).rejects.toMatchObject({
        name: 'PasswordError',
        code: PASSWORD_ERROR_CODES.INVALID_INPUT,
        statusCode: 400,
      });

      const validHash = await hashPassword('non-empty-password');
      await expect(verifyPassword(validHash, '')).rejects.toMatchObject({
        name: 'PasswordError',
        code: PASSWORD_ERROR_CODES.INVALID_INPUT,
        statusCode: 400,
      });
    });

    const malformedUnicodeStrings = [
      '\uD800',
      '\uDFFF',
      'prefix-\uD83D-suffix',
      'prefix-\uDC00-suffix',
      '\uDC00\uD800',
    ];

    test.each(malformedUnicodeStrings)(
      '15a. hashPassword rejects malformed Unicode string with INVALID_INPUT (400)',
      async (badUnicode) => {
        await expect(hashPassword(badUnicode)).rejects.toMatchObject({
          name: 'PasswordError',
          code: PASSWORD_ERROR_CODES.INVALID_INPUT,
          statusCode: 400,
        });
      }
    );

    test.each(malformedUnicodeStrings)(
      '15b. verifyPassword rejects malformed Unicode string with INVALID_INPUT (400)',
      async (badUnicode) => {
        const validHash = `$argon2id$v=19$m=19456,t=2,p=1$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}`;
        await expect(verifyPassword(validHash, badUnicode)).rejects.toMatchObject({
          name: 'PasswordError',
          code: PASSWORD_ERROR_CODES.INVALID_INPUT,
          statusCode: 400,
        });
      }
    );
  });

  describe('4. Hardened Stored Hash Verification & Pre-Provider Guards (B4.4.1)', () => {
    const nonStringStoredHashes = [
      null,
      undefined,
      123456,
      true,
      false,
      {},
      ['$argon2id$...'],
      Buffer.from('$argon2id$...'),
      () => '$argon2id$...',
    ];

    test.each(nonStringStoredHashes)(
      'non-string stored hash argument is classified as MALFORMED_HASH (500) and never invokes provider: %p',
      async (badHash) => {
        const mockVerify = jest.fn();
        const { verifyPassword: isolatedVerify } = createPasswordUtility({
          hash: jest.fn(),
          verify: mockVerify,
        });

        await expect(isolatedVerify(badHash, 'AnyValidPass!')).rejects.toMatchObject({
          name: 'PasswordError',
          code: PASSWORD_ERROR_CODES.MALFORMED_HASH,
          statusCode: 500,
        });
        expect(mockVerify).not.toHaveBeenCalled();
      }
    );

    const rejectedStoredHashes = [
      { label: 'empty string', hash: '' },
      { label: 'whitespace string', hash: '   ' },
      { label: 'plaintext string', hash: 'plaintext-not-a-hash' },
      { label: 'incomplete PHC', hash: '$argon2id$' },
      { label: 'missing digest segment', hash: `$argon2id$v=19$m=19456,t=2,p=1$${CANONICAL_16B_B64}` },
      {
        label: 'extra PHC segment',
        hash: `$argon2id$v=19$m=19456,t=2,p=1$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}$extra`,
      },
      {
        label: 'unsupported argon2i algorithm',
        hash: `$argon2i$v=19$m=19456,t=2,p=1$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}`,
      },
      {
        label: 'unsupported argon2d algorithm',
        hash: `$argon2d$v=19$m=19456,t=2,p=1$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}`,
      },
      {
        label: 'unsupported bcrypt hash',
        hash: '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy',
      },
      {
        label: 'unsupported Argon2 version v=16',
        hash: `$argon2id$v=16$m=19456,t=2,p=1$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}`,
      },
      {
        label: 'unsupported Argon2 version v=99',
        hash: `$argon2id$v=99$m=19456,t=2,p=1$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}`,
      },
      {
        label: 'excessive memory cost (65537 KiB > 65536)',
        hash: `$argon2id$v=19$m=65537,t=2,p=1$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}`,
      },
      {
        label: 'excessive memory cost (4 GiB)',
        hash: `$argon2id$v=19$m=4194304,t=2,p=1$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}`,
      },
      {
        label: 'excessive time cost (t=5 > 4)',
        hash: `$argon2id$v=19$m=19456,t=5,p=1$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}`,
      },
      {
        label: 'excessive parallelism (p=5 > 4)',
        hash: `$argon2id$v=19$m=19456,t=2,p=5$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}`,
      },
      {
        label: 'memory cost below 8 * parallelism (m=8, p=2)',
        hash: `$argon2id$v=19$m=8,t=2,p=2$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}`,
      },
      {
        label: 'non-safe integer memory cost',
        hash: `$argon2id$v=19$m=9007199254740992,t=2,p=1$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}`,
      },
      {
        label: 'unexpected associated data parameter',
        hash: `$argon2id$v=19$m=19456,t=2,p=1,data=AAAA$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}`,
      },
      {
        label: 'unexpected arbitrary parameter',
        hash: `$argon2id$v=19$m=19456,t=2,p=1,x=1$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}`,
      },
      {
        label: 'duplicate parameter',
        hash: `$argon2id$v=19$m=19456,m=19456,t=2$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}`,
      },
      {
        label: 'leading zero in numeric parameter',
        hash: `$argon2id$v=19$m=019456,t=2,p=1$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}`,
      },
      {
        label: 'oversized encoded hash (> 512 characters)',
        hash: `$argon2id$v=19$m=19456,t=2,p=1$${'A'.repeat(250)}$${'B'.repeat(250)}`,
      },
      {
        label: 'salt too short (15 bytes < 16)',
        hash: `$argon2id$v=19$m=19456,t=2,p=1$${SHORT_15B_B64}$${CANONICAL_32B_B64}`,
      },
      {
        label: 'salt too long (65 bytes > 64)',
        hash: `$argon2id$v=19$m=19456,t=2,p=1$${LONG_65B_B64}$${CANONICAL_32B_B64}`,
      },
      {
        label: 'digest too short (31 bytes < 32)',
        hash: `$argon2id$v=19$m=19456,t=2,p=1$${CANONICAL_16B_B64}$${SHORT_31B_B64}`,
      },
      {
        label: 'digest too long (65 bytes > 64)',
        hash: `$argon2id$v=19$m=19456,t=2,p=1$${CANONICAL_16B_B64}$${LONG_65B_B64}`,
      },
      {
        label: 'padded Base64 salt (with =)',
        hash: `$argon2id$v=19$m=19456,t=2,p=1$${CANONICAL_16B_B64}==$${CANONICAL_32B_B64}`,
      },
      {
        label: 'URL-safe Base64 characters (-/_)',
        hash: `$argon2id$v=19$m=19456,t=2,p=1$${CANONICAL_16B_B64.slice(0, -2)}-_$${CANONICAL_32B_B64}`,
      },
      {
        label: 'non-canonical Base64 salt (non-zero unused trailing bits)',
        hash: `$argon2id$v=19$m=19456,t=2,p=1$${NONCANONICAL_16B_B64}$${CANONICAL_32B_B64}`,
      },
      {
        label: 'non-canonical Base64 digest (non-zero unused trailing bits)',
        hash: `$argon2id$v=19$m=19456,t=2,p=1$${CANONICAL_16B_B64}$${NONCANONICAL_32B_B64}`,
      },
    ];

    test.each(rejectedStoredHashes)(
      'rejects $label with MALFORMED_HASH (500) before invoking Argon2 provider',
      async ({ hash }) => {
        const mockVerify = jest.fn();
        const { verifyPassword: isolatedVerify } = createPasswordUtility({
          hash: jest.fn(),
          verify: mockVerify,
        });

        await expect(isolatedVerify(hash, 'AnyValidPassword123!')).rejects.toMatchObject({
          name: 'PasswordError',
          code: PASSWORD_ERROR_CODES.MALFORMED_HASH,
          statusCode: 500,
        });
        expect(mockVerify).not.toHaveBeenCalled();

        // Also assert real exported verifyPassword rejects without executing expensive KDF
        await expect(verifyPassword(hash, 'AnyValidPassword123!')).rejects.toMatchObject({
          name: 'PasswordError',
          code: PASSWORD_ERROR_CODES.MALFORMED_HASH,
          statusCode: 500,
        });
      }
    );

    test('permits upper practical boundary hash (m=65536, t=4, p=4, 64B salt, 64B digest) to reach provider', async () => {
      const maxValidHash = `$argon2id$v=19$m=65536,t=4,p=4$${CANONICAL_64B_B64}$${CANONICAL_64B_B64}`;
      const mockVerify = jest.fn().mockResolvedValue(true);
      const { verifyPassword: isolatedVerify } = createPasswordUtility({
        hash: jest.fn(),
        verify: mockVerify,
      });

      const result = await isolatedVerify(maxValidHash, 'BoundaryValidPassword!');
      expect(result).toBe(true);
      expect(mockVerify).toHaveBeenCalledTimes(1);
    });

    test('real Argon2id verifies valid historical hash with differing valid parameters within bounds', async () => {
      const historicalHash = await argon2.hash('HistoricalValidPass!', {
        type: argon2.argon2id,
        memoryCost: 8192,
        timeCost: 3,
        parallelism: 2,
        hashLength: 32,
      });

      expect(await verifyPassword(historicalHash, 'HistoricalValidPass!')).toBe(true);
      expect(await verifyPassword(historicalHash, 'WrongHistoricalPass!')).toBe(false);
    });
  });

  describe('5. Generated Hash Output Validation & Provider Failure Sanitization (B4.4.1)', () => {
    const invalidGeneratedOutputs = [
      { label: 'non-string output', output: 12345 },
      { label: 'wrong algorithm (argon2i)', output: `$argon2i$v=19$m=19456,t=2,p=1$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}` },
      { label: 'wrong version (v=16)', output: `$argon2id$v=16$m=19456,t=2,p=1$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}` },
      { label: 'wrong memoryCost (8192)', output: `$argon2id$v=19$m=8192,t=2,p=1$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}` },
      { label: 'wrong timeCost (3)', output: `$argon2id$v=19$m=19456,t=3,p=1$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}` },
      { label: 'wrong parallelism (2)', output: `$argon2id$v=19$m=19456,t=2,p=2$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}` },
      { label: 'unexpected data parameter', output: `$argon2id$v=19$m=19456,t=2,p=1,data=AAAA$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}` },
      { label: 'wrong salt length (64B instead of 16B)', output: `$argon2id$v=19$m=19456,t=2,p=1$${CANONICAL_64B_B64}$${CANONICAL_32B_B64}` },
      { label: 'wrong digest length (64B instead of 32B)', output: `$argon2id$v=19$m=19456,t=2,p=1$${CANONICAL_16B_B64}$${CANONICAL_64B_B64}` },
      { label: 'non-canonical Base64 output', output: `$argon2id$v=19$m=19456,t=2,p=1$${NONCANONICAL_16B_B64}$${CANONICAL_32B_B64}` },
      { label: 'malformed PHC structure', output: '$argon2id$corrupted' },
    ];

    test.each(invalidGeneratedOutputs)(
      'rejects provider output with $label using sanitized HASHING_FAILED (500)',
      async ({ output }) => {
        const { hashPassword: isolatedHash } = createPasswordUtility({
          hash: jest.fn().mockResolvedValue(output),
          verify: jest.fn(),
        });

        await expect(isolatedHash('ValidInputPass!')).rejects.toMatchObject({
          name: 'PasswordError',
          code: PASSWORD_ERROR_CODES.HASHING_FAILED,
          statusCode: 500,
          message: 'Password hashing failed due to an internal error',
        });
      }
    );

    test('internal hashing failure throws sanitized PasswordError without exposing raw library details', async () => {
      const sensitiveRawError = new Error('Native argon2 failure while processing secret-buffer-xyz');
      const { hashPassword: isolatedHash } = createPasswordUtility({
        hash: jest.fn().mockRejectedValue(sensitiveRawError),
        verify: jest.fn(),
      });

      let caughtError = null;
      try {
        await isolatedHash('SyntheticInputPass!');
      } catch (err) {
        caughtError = err;
      }

      expect(caughtError).toBeInstanceOf(PasswordError);
      expect(caughtError.code).toBe(PASSWORD_ERROR_CODES.HASHING_FAILED);
      expect(caughtError.statusCode).toBe(500);
      expect(caughtError.message).toBe('Password hashing failed due to an internal error');
      expect(caughtError.message).not.toContain('secret-buffer-xyz');
      expect(caughtError.message).not.toContain('SyntheticInputPass!');
      expect(caughtError.cause).toBeUndefined();
    });

    test('internal verification failure throws PasswordError instead of returning false and scrubs raw details', async () => {
      const validHash = await hashPassword('SyntheticValidPass!');
      const sensitiveRawError = new Error('Memory allocation failed for digest $argon2id$sensitive');
      const { verifyPassword: isolatedVerify } = createPasswordUtility({
        hash: jest.fn(),
        verify: jest.fn().mockRejectedValue(sensitiveRawError),
      });

      let caughtError = null;
      try {
        await isolatedVerify(validHash, 'SyntheticValidPass!');
      } catch (err) {
        caughtError = err;
      }

      expect(caughtError).toBeInstanceOf(PasswordError);
      expect(caughtError.code).toBe(PASSWORD_ERROR_CODES.VERIFICATION_FAILED);
      expect(caughtError.statusCode).toBe(500);
      expect(caughtError.message).toBe('Password verification failed due to an internal error');
      expect(caughtError.message).not.toContain('Memory allocation failed');
      expect(caughtError.message).not.toContain('$argon2id$sensitive');
      expect(caughtError.cause).toBeUndefined();
    });

    test('non-boolean verification provider return value throws sanitized VERIFICATION_FAILED (500)', async () => {
      const validHash = `$argon2id$v=19$m=19456,t=2,p=1$${CANONICAL_16B_B64}$${CANONICAL_32B_B64}`;
      const { verifyPassword: isolatedVerify } = createPasswordUtility({
        hash: jest.fn(),
        verify: jest.fn().mockResolvedValue('not-a-boolean'),
      });

      await expect(isolatedVerify(validHash, 'SyntheticValidPass!')).rejects.toMatchObject({
        name: 'PasswordError',
        code: PASSWORD_ERROR_CODES.VERIFICATION_FAILED,
        statusCode: 500,
        message: 'Password verification failed due to an internal error',
      });
    });
  });
});
