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
