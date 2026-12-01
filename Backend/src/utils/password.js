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
 * @param {string} options.errorCode - Error code to throw on failure
 * @param {string} options.defaultMessage - Fallback sanitized error message
 * @param {number} options.minMemoryCost
 * @param {number} options.maxMemoryCost
 * @param {number} options.minTimeCost
 * @param {number} options.maxTimeCost
 * @param {number} options.minParallelism
 * @param {number} options.maxParallelism
 * @param {number} options.minSaltBytes
 * @param {number} options.maxSaltBytes
 * @param {number} options.minDigestBytes
 * @param {number} options.maxDigestBytes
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
