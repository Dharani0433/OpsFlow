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
