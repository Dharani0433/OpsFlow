import { sanitizeDatabaseErrorMessage } from '../config/database.js';

/**
 * Password reset token lifecycle policy constants (AUTH-TOKEN-001).
 */
export const PASSWORD_RESET_TOKEN_TTL_MS = 15 * 60 * 1000; // 900,000 ms (15 minutes)
export const PASSWORD_RESET_TOKEN_TYPE = 'PASSWORD_RESET';

/**
 * Expected format for raw reset tokens and SHA-256 hex digests (AUTH-TOKEN-001
 * & PostgreSQL chk_auth_tokens_token_hash_format: 64 lowercase hex characters).
 */
export const RAW_TOKEN_PATTERN = /^[a-f0-9]{64}$/;
export const TOKEN_DIGEST_PATTERN = /^[a-f0-9]{64}$/;
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const GENERIC_INVALID_RESET_TOKEN_MESSAGE =
  'This password reset link is invalid or has expired. Please request a new one.';

export const PASSWORD_RECOVERY_ERROR_CODES = Object.freeze({
  INVALID_CONFIGURATION: 'PASSWORD_RECOVERY_INVALID_CONFIGURATION',
  INVALID_USER_ID: 'PASSWORD_RECOVERY_INVALID_USER_ID',
  INVALID_GENERATED_TOKEN: 'PASSWORD_RECOVERY_INVALID_GENERATED_TOKEN',
  INVALID_TOKEN_DIGEST: 'PASSWORD_RECOVERY_INVALID_TOKEN_DIGEST',
  INVALID_RESET_TOKEN: 'PASSWORD_RECOVERY_INVALID_RESET_TOKEN',
  DATABASE_ERROR: 'PASSWORD_RECOVERY_DATABASE_ERROR',
});

/**
 * Base sanitized error for password recovery token lifecycle operations.
 * Never embeds raw tokens, token digests, passwords, or reset URLs.
 */
export class PasswordRecoveryError extends Error {
  /**
   * @param {string} code - One of PASSWORD_RECOVERY_ERROR_CODES
   * @param {string} message - Safe, sanitized error message
   * @param {number} [statusCode=500] - Suggested HTTP status code
   */
  constructor(code, message, statusCode = 500) {
    super(message);
    this.name = 'PasswordRecoveryError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

/**
 * Uniform sanitized error thrown for all unusable password reset tokens
 * (malformed, nonexistent, expired, used, revoked, wrong type, or missing user).
 * Intentionally avoids distinguishing failure causes.
 */
export class InvalidResetTokenError extends PasswordRecoveryError {
  /**
   * @param {string} [message=GENERIC_INVALID_RESET_TOKEN_MESSAGE]
   */
  constructor(message = GENERIC_INVALID_RESET_TOKEN_MESSAGE) {
    super(PASSWORD_RECOVERY_ERROR_CODES.INVALID_RESET_TOKEN, message, 400);
    this.name = 'InvalidResetTokenError';
  }
}

function isValidHex64(value, pattern) {
  return typeof value === 'string' && pattern.test(value);
}

function assertValidUserId(userId) {
  if (typeof userId !== 'string' || !UUID_PATTERN.test(userId)) {
    throw new PasswordRecoveryError(
      PASSWORD_RECOVERY_ERROR_CODES.INVALID_USER_ID,
      'User identifier must be a valid UUID string',
      400
    );
  }
}

function assertValidAuthTokenDelegate(client, contextLabel) {
  if (
    !client ||
    !client.authToken ||
    typeof client.authToken.findUnique !== 'function' ||
    typeof client.authToken.updateMany !== 'function' ||
    typeof client.authToken.create !== 'function'
  ) {
    throw new PasswordRecoveryError(
      PASSWORD_RECOVERY_ERROR_CODES.INVALID_CONFIGURATION,
      `${contextLabel} must provide valid authToken model operations`,
      500
    );
  }
}

function assertValidTxClient(tx) {
  if (!tx || typeof tx.$queryRaw !== 'function') {
    throw new PasswordRecoveryError(
      PASSWORD_RECOVERY_ERROR_CODES.INVALID_CONFIGURATION,
      'Transaction client must provide $queryRaw for row-level locking',
      500
    );
  }
  assertValidAuthTokenDelegate(tx, 'Transaction client');
}

/**
 * Creates the password recovery token lifecycle service with explicit dependency injection.
 *
 * Architectural Boundary (B7.3 -> B7.4):
 * - This service owns ONLY the `PASSWORD_RESET` token lifecycle:
 *   1. Serialized token issuance (`issuePasswordResetToken`)
 *   2. Token validation and atomic single-use consumption (`validateAndConsumePasswordResetToken`)
 * - It deliberately does NOT update `users.password_hash`, verify `users.email_verified_at`,
 *   create authenticated `sessions`, or revoke active `sessions`.
 * - The future B7.4 `resetPassword` orchestrator must:
 *   1. Validate input & hash the new password outside the DB transaction (Argon2id).
 *   2. Open `prisma.$transaction(async (tx) => { ... })`.
 *   3. Call `validateAndConsumePasswordResetToken(rawToken, { tx })` so token consumption participates
 *      in the same ACID transaction as `tx.user.update` (password_hash) and Developer A's
 *      session-revocation service (pending separate interface agreement).
 *
 * @param {object} deps
 * @param {import('@prisma/client').PrismaClient} deps.prisma - Prisma client supporting `$transaction` and `authToken`
 * @param {() => string} deps.generateToken - Injected token generator returning 64 lowercase hex characters
 * @param {(rawToken: string) => string} deps.hashToken - Injected SHA-256 hex digest function (UTF-8)
 * @param {() => Date} [deps.now] - Injected clock returning the current `Date`
 */
export function createPasswordRecoveryService({
  prisma,
  generateToken,
  hashToken,
  now = () => new Date(),
} = {}) {
  if (!prisma || typeof prisma.$transaction !== 'function') {
    throw new PasswordRecoveryError(
      PASSWORD_RECOVERY_ERROR_CODES.INVALID_CONFIGURATION,
      'Prisma client with $transaction support is required',
      500
    );
  }
  assertValidAuthTokenDelegate(prisma, 'Prisma client');

  if (typeof generateToken !== 'function') {
    throw new PasswordRecoveryError(
      PASSWORD_RECOVERY_ERROR_CODES.INVALID_CONFIGURATION,
      'generateToken dependency must be a function',
      500
    );
  }

  if (typeof hashToken !== 'function') {
    throw new PasswordRecoveryError(
      PASSWORD_RECOVERY_ERROR_CODES.INVALID_CONFIGURATION,
      'hashToken dependency must be a function',
      500
    );
  }

  if (typeof now !== 'function') {
    throw new PasswordRecoveryError(
      PASSWORD_RECOVERY_ERROR_CODES.INVALID_CONFIGURATION,
      'now clock dependency must be a function',
      500
    );
  }

  function getCurrentTime() {
    const current = now();
    if (!(current instanceof Date) || Number.isNaN(current.getTime())) {
      throw new PasswordRecoveryError(
        PASSWORD_RECOVERY_ERROR_CODES.INVALID_CONFIGURATION,
        'Clock dependency must return a valid Date instance',
        500
      );
    }
    return current;
  }

  function generateAndHashResetToken() {
    let rawToken;
    try {
      rawToken = generateToken();
    } catch (err) {
      if (err instanceof PasswordRecoveryError) {
        throw err;
      }
      throw new PasswordRecoveryError(
        PASSWORD_RECOVERY_ERROR_CODES.INVALID_GENERATED_TOKEN,
        'Reset token generation failed due to an internal error',
        500
      );
    }

    if (!isValidHex64(rawToken, RAW_TOKEN_PATTERN)) {
      throw new PasswordRecoveryError(
        PASSWORD_RECOVERY_ERROR_CODES.INVALID_GENERATED_TOKEN,
        'Generated reset token must be exactly 64 lowercase hexadecimal characters',
        500
      );
    }

    let tokenHash;
    try {
      tokenHash = hashToken(rawToken);
    } catch (err) {
      if (err instanceof PasswordRecoveryError) {
        throw err;
      }
      throw new PasswordRecoveryError(
        PASSWORD_RECOVERY_ERROR_CODES.INVALID_TOKEN_DIGEST,
        'Token hashing failed due to an internal error',
        500
      );
    }

    if (!isValidHex64(tokenHash, TOKEN_DIGEST_PATTERN)) {
      throw new PasswordRecoveryError(
        PASSWORD_RECOVERY_ERROR_CODES.INVALID_TOKEN_DIGEST,
        'Computed token digest must be exactly 64 lowercase hexadecimal characters',
        500
      );
    }

    return { rawToken, tokenHash };
  }

  /**
   * Issues a single-use `PASSWORD_RESET` token for the given user ID.
   *
   * Concurrency safety:
   * - Runs inside `prisma.$transaction` and acquires a PostgreSQL row-level lock
   *   (`SELECT "id" FROM "users" WHERE "id" = $1::uuid FOR UPDATE`) before verifying
   *   user existence, revoking prior outstanding `PASSWORD_RESET` tokens, and inserting
   *   the new digest record.
   * - Concurrent issuance requests for the same user serialize on the user row lock so
   *   at most one outstanding `PASSWORD_RESET` token remains active after commit.
   * - `EMAIL_VERIFICATION` tokens are never modified or revoked.
   *
   * @param {string} userId - Target user's UUID (`users.id`), never an email address
   * @returns {Promise<{ rawToken: string, expiresAt: Date } | null>}
   *   Returns `{ rawToken, expiresAt }` for email delivery (never the digest),
   *   or `null` if no user exists for `userId`.
   */
  async function issuePasswordResetToken(userId) {
    assertValidUserId(userId);

    try {
      return await prisma.$transaction(async (tx) => {
        assertValidTxClient(tx);

        // 1 & 2. Lock the user row first (PostgreSQL FOR UPDATE) and verify existence.
        const lockedUsers = await tx.$queryRaw`
          SELECT "id"
          FROM "users"
          WHERE "id" = ${userId}::uuid
          FOR UPDATE
        `;

        if (!Array.isArray(lockedUsers) || lockedUsers.length === 0 || !lockedUsers[0]?.id) {
          return null;
        }

        // Capture timestamp after acquiring the row lock so concurrent serialized requests
        // observe monotonic issuance/revocation ordering.
        const issuedAt = getCurrentTime();
        const expiresAt = new Date(issuedAt.getTime() + PASSWORD_RESET_TOKEN_TTL_MS);

        // Generate raw token and compute validated digest without storing raw token.
        const { rawToken, tokenHash } = generateAndHashResetToken();

        // 3. Revoke previous outstanding PASSWORD_RESET tokens for this user only.
        // EMAIL_VERIFICATION tokens are never affected.
        await tx.authToken.updateMany({
          where: {
            userId,
            type: PASSWORD_RESET_TOKEN_TYPE,
            usedAt: null,
            revokedAt: null,
          },
          data: {
            revokedAt: issuedAt,
          },
        });

        // 4. Persist only the digest, userId, PASSWORD_RESET type, and expiry.
        // createdAt is generated by the Prisma/PostgreSQL default.
        await tx.authToken.create({
          data: {
            userId,
            tokenHash,
            type: PASSWORD_RESET_TOKEN_TYPE,
            expiresAt,
          },
        });

        return {
          rawToken,
          expiresAt,
        };
      });
    } catch (err) {
      if (err instanceof PasswordRecoveryError) {
        throw err;
      }
      throw new PasswordRecoveryError(
        PASSWORD_RECOVERY_ERROR_CODES.DATABASE_ERROR,
        sanitizeDatabaseErrorMessage(err),
        500
      );
    }
  }

  /**
   * Validates and atomically consumes a `PASSWORD_RESET` token.
   *
   * Boundary & atomicity:
   * - Rejects malformed raw tokens before calling `hashToken` or querying the database.
   * - Performs an initial lookup checking digest, type, `usedAt`, `revokedAt`, expiry
   *   (`now >= expiresAt` is expired), and associated user existence.
   * - Treats the conditional `updateMany` as the authoritative single-use gate, repeating
   *   all validity conditions and requiring `count === 1`.
   * - Never reveals whether a failure was due to format, absence, expiry, prior use,
   *   revocation, wrong type, or missing user.
   * - Accepts an optional `{ tx }` transaction-scoped Prisma client so the future B7.4
   *   password-reset orchestrator can compose token consumption atomically with password
   *   update and session revocation. Does NOT modify passwords or sessions itself.
   *
   * @param {string} rawToken - Raw 64-char lowercase hex reset token from caller
   * @param {{ tx?: object }} [options]
   * @returns {Promise<{ tokenId: string, userId: string, consumedAt: Date }>}
   */
  async function validateAndConsumePasswordResetToken(rawToken, options = {}) {
    const db = options && options.tx !== undefined ? options.tx : prisma;
    assertValidAuthTokenDelegate(db, options && options.tx !== undefined ? 'Transaction client' : 'Prisma client');

    // 1. Reject malformed token formats before hashing or querying.
    if (!isValidHex64(rawToken, RAW_TOKEN_PATTERN)) {
      throw new InvalidResetTokenError();
    }

    // 2. Hash using the injected hash function and validate digest format.
    let tokenHash;
    try {
      tokenHash = hashToken(rawToken);
    } catch (err) {
      if (err instanceof PasswordRecoveryError) {
        throw err;
      }
      throw new PasswordRecoveryError(
        PASSWORD_RECOVERY_ERROR_CODES.INVALID_TOKEN_DIGEST,
        'Token hashing failed due to an internal error',
        500
      );
    }

    if (!isValidHex64(tokenHash, TOKEN_DIGEST_PATTERN)) {
      throw new PasswordRecoveryError(
        PASSWORD_RECOVERY_ERROR_CODES.INVALID_TOKEN_DIGEST,
        'Computed token digest must be exactly 64 lowercase hexadecimal characters',
        500
      );
    }

    const lookupTime = getCurrentTime();

    try {
      // 3. Initial lookup checking digest, type, usedAt, revokedAt, expiry, and associated user.
      const existingToken = await db.authToken.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          userId: true,
          type: true,
          expiresAt: true,
          usedAt: true,
          revokedAt: true,
          user: {
            select: {
              id: true,
            },
          },
        },
      });

      if (!existingToken) {
        throw new InvalidResetTokenError();
      }

      if (existingToken.type !== PASSWORD_RESET_TOKEN_TYPE) {
        throw new InvalidResetTokenError();
      }

      if (existingToken.usedAt !== null && existingToken.usedAt !== undefined) {
        throw new InvalidResetTokenError();
      }

      if (existingToken.revokedAt !== null && existingToken.revokedAt !== undefined) {
        throw new InvalidResetTokenError();
      }

      if (
        !existingToken.user ||
        typeof existingToken.user.id !== 'string' ||
        existingToken.user.id !== existingToken.userId
      ) {
        throw new InvalidResetTokenError();
      }

      const expiresAt =
        existingToken.expiresAt instanceof Date
          ? existingToken.expiresAt
          : new Date(existingToken.expiresAt);

      // Treat now >= expiresAt as expired.
      if (Number.isNaN(expiresAt.getTime()) || lookupTime.getTime() >= expiresAt.getTime()) {
        throw new InvalidResetTokenError();
      }

      // Re-read the clock immediately before conditional updateMany to avoid stale timestamps.
      const consumptionTime = getCurrentTime();
      if (consumptionTime.getTime() >= expiresAt.getTime()) {
        throw new InvalidResetTokenError();
      }

      // 4. Conditional update is the final authority for single-use atomic consumption.
      const updateResult = await db.authToken.updateMany({
        where: {
          id: existingToken.id,
          userId: existingToken.user.id,
          tokenHash,
          type: PASSWORD_RESET_TOKEN_TYPE,
          usedAt: null,
          revokedAt: null,
          expiresAt: {
            gt: consumptionTime,
          },
        },
        data: {
          usedAt: consumptionTime,
        },
      });

      if (!updateResult || updateResult.count !== 1) {
        throw new InvalidResetTokenError();
      }

      return {
        tokenId: existingToken.id,
        userId: existingToken.user.id,
        consumedAt: consumptionTime,
      };
    } catch (err) {
      if (err instanceof PasswordRecoveryError) {
        throw err;
      }
      throw new PasswordRecoveryError(
        PASSWORD_RECOVERY_ERROR_CODES.DATABASE_ERROR,
        sanitizeDatabaseErrorMessage(err),
        500
      );
    }
  }

  return {
    issuePasswordResetToken,
    validateAndConsumePasswordResetToken,
  };
}
