import { prisma as defaultPrisma, sanitizeDatabaseErrorMessage } from '../config/database.js';
import {
  generateToken as defaultGenerateToken,
  hashToken as defaultHashToken,
  AUTH_TOKEN_LIFECYCLE_CONTRACT,
} from '../utils/token.js';
import {
  hashPassword as defaultHashPassword,
  PasswordError,
  PASSWORD_ERROR_CODES,
} from '../utils/password.js';
import {
  sendPasswordResetEmail as defaultSendPasswordResetEmail,
  buildTrustedAppUrl as defaultBuildTrustedAppUrl,
} from './email.service.js';
import {
  lockUserRowForAuth as defaultLockUserRowForAuth,
  revokeAllUserSessions as defaultRevokeAllUserSessions,
  SessionServiceError,
} from './session.service.js';
import {
  forgotPasswordSchema,
  resetPasswordSchema,
  isValidResetTokenFormat,
} from '../validators/passwordRecovery.validator.js';

/**
 * Password reset token lifecycle policy constants (AUTH-TOKEN-001).
 */
export const PASSWORD_RESET_TOKEN_TTL_MS =
  AUTH_TOKEN_LIFECYCLE_CONTRACT.passwordResetExpirationMs; // 900,000 ms (15 minutes)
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
  VALIDATION_ERROR: 'PASSWORD_RECOVERY_VALIDATION_ERROR',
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
  if (typeof value !== 'string' || value.length !== 64 || /[\s\r\n\0]/.test(value)) {
    return false;
  }
  return pattern.test(value);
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
 * Creates the password recovery token lifecycle & recovery workflow service with explicit DI.
 *
 * Uses shared production dependencies when wired into `defaultPasswordRecoveryService`:
 * - `AUTH-TOKEN-001` (`generateToken`, `hashToken`)
 * - `AUTH-EMAIL-001` (`sendPasswordResetEmail`, `buildTrustedAppUrl`)
 * - `AUTH-SESSION-001` (`lockUserRowForAuth`, `revokeAllUserSessions`)
 * - Shared Argon2id password utility (`hashPassword`)
 *
 * @param {object} deps
 * @param {import('@prisma/client').PrismaClient} deps.prisma - Prisma client supporting `$transaction` and `authToken`
 * @param {() => string} deps.generateToken - Injected token generator returning 64 lowercase hex characters
 * @param {(rawToken: string) => string} deps.hashToken - Injected SHA-256 hex digest function (UTF-8)
 * @param {(password: string) => Promise<string>} [deps.hashPassword]
 * @param {(input: Object) => Promise<Object>} [deps.sendPasswordResetEmail]
 * @param {(path: string, query?: Object) => string} [deps.buildTrustedAppUrl]
 * @param {(tx: Object, userId: string) => Promise<void>} [deps.lockUserRowForAuth]
 * @param {(userId: string, opts: Object) => Promise<{ count: number }>} [deps.revokeAllUserSessions]
 * @param {() => Date} [deps.now] - Injected clock returning the current `Date`
 * @param {(info: { code: string }) => void} [deps.onEmailError] - Optional sanitized error observer
 */
export function createPasswordRecoveryService({
  prisma,
  generateToken,
  hashToken,
  hashPassword = defaultHashPassword,
  sendPasswordResetEmail = defaultSendPasswordResetEmail,
  buildTrustedAppUrl = defaultBuildTrustedAppUrl,
  lockUserRowForAuth = defaultLockUserRowForAuth,
  revokeAllUserSessions = defaultRevokeAllUserSessions,
  now = () => new Date(),
  onEmailError = null,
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

  function computeSafeTokenHash(rawToken) {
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

    return tokenHash;
  }

  /**
   * Issues a single-use `PASSWORD_RESET` token for the given user ID.
   * Acquires shared `lockUserRowForAuth(tx, userId)` first inside `$transaction`,
   * verifies user existence, revokes prior outstanding `PASSWORD_RESET` tokens,
   * and persists only the digest with model-generated `createdAt`.
   *
   * @param {string} userId - Target user's UUID (`users.id`), never an email address
   * @returns {Promise<{ rawToken: string, expiresAt: Date } | null>}
   */
  async function issuePasswordResetToken(userId) {
    assertValidUserId(userId);

    try {
      return await prisma.$transaction(async (tx) => {
        assertValidTxClient(tx);

        // 1. Acquire shared per-user authentication row lock (`SELECT "id" FROM "users" ... FOR UPDATE`).
        await lockUserRowForAuth(tx, userId);

        // 2. Verify user exists inside the locked transaction (`lockUserRowForAuth` resolves silently if missing).
        const user =
          tx.user && typeof tx.user.findUnique === 'function'
            ? await tx.user.findUnique({
                where: { id: userId },
                select: { id: true },
              })
            : { id: userId };

        if (!user || !user.id) {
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
      if (err instanceof SessionServiceError) {
        throw new PasswordRecoveryError(
          PASSWORD_RECOVERY_ERROR_CODES.DATABASE_ERROR,
          err.message,
          err.statusCode || 500
        );
      }
      throw new PasswordRecoveryError(
        PASSWORD_RECOVERY_ERROR_CODES.DATABASE_ERROR,
        sanitizeDatabaseErrorMessage(err),
        500
      );
    }
  }

  /**
   * Validates and atomically consumes a `PASSWORD_RESET` token inside the supplied
   * client (`options.tx` or `prisma`). Can participate in an enclosing `$transaction`
   * after `lockUserRowForAuth(tx, userId)` without nested transactions or lock conflicts.
   *
   * @param {string} rawToken - Raw 64-char lowercase hex reset token from caller
   * @param {{ tx?: object }} [options]
   * @returns {Promise<{ tokenId: string, userId: string, consumedAt: Date }>}
   */
  async function validateAndConsumePasswordResetToken(rawToken, options = {}) {
    const db = options && options.tx !== undefined ? options.tx : prisma;
    assertValidAuthTokenDelegate(
      db,
      options && options.tx !== undefined ? 'Transaction client' : 'Prisma client'
    );

    // 1. Reject malformed token formats before hashing or querying.
    if (!isValidHex64(rawToken, RAW_TOKEN_PATTERN)) {
      throw new InvalidResetTokenError();
    }

    // 2. Hash using the injected hash function and validate digest format.
    const tokenHash = computeSafeTokenHash(rawToken);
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

  /**
   * Public forgot-password workflow:
   * - Validates and normalizes email.
   * - Performs dummy token generation/hashing when account does not exist to reduce timing drift.
   * - Issues replacement PASSWORD_RESET token inside transaction, then sends email outside transaction.
   * - Catches email delivery errors without disclosing account existence.
   *
   * @param {string} rawEmail
   * @returns {Promise<{ accepted: true }>}
   */
  async function requestPasswordReset(rawEmail) {
    const parsed = forgotPasswordSchema.safeParse({ email: rawEmail });
    if (!parsed.success) {
      throw new PasswordRecoveryError(
        PASSWORD_RECOVERY_ERROR_CODES.VALIDATION_ERROR,
        parsed.error?.issues?.[0]?.message || 'Please provide a valid email address.',
        400
      );
    }

    const normalizedEmail = parsed.data.email;
    let user;
    try {
      user = await prisma.user.findUnique({
        where: { email: normalizedEmail },
        select: {
          id: true,
          email: true,
          fullName: true,
        },
      });
    } catch (err) {
      throw new PasswordRecoveryError(
        PASSWORD_RECOVERY_ERROR_CODES.DATABASE_ERROR,
        sanitizeDatabaseErrorMessage(err),
        500
      );
    }

    if (!user) {
      // Equalize minimal token CPU work without DB writes or revealing absence
      try {
        const dummy = generateToken();
        if (isValidHex64(dummy, RAW_TOKEN_PATTERN)) {
          hashToken(dummy);
        }
      } catch (_ignore) {}
      return { accepted: true };
    }

    const issued = await issuePasswordResetToken(user.id);
    if (!issued) {
      return { accepted: true };
    }

    try {
      const resetUrl = buildTrustedAppUrl('/reset-password', { token: issued.rawToken });
      const issuedAt =
        issued.expiresAt instanceof Date && !Number.isNaN(issued.expiresAt.getTime())
          ? new Date(issued.expiresAt.getTime() - PASSWORD_RESET_TOKEN_TTL_MS)
          : getCurrentTime();
      await sendPasswordResetEmail({
        to: user.email,
        resetUrl,
        expiresAt: issued.expiresAt,
        userName: user.fullName,
        issuedAt,
      });
    } catch (emailErr) {
      // Do not expose account existence via SMTP failure responses on forgot-password
      if (typeof onEmailError === 'function') {
        try {
          onEmailError({ code: emailErr?.code || 'EMAIL_DELIVERY_FAILED' });
        } catch (_ignore) {}
      }
    }

    return { accepted: true };
  }

  /**
   * Complete atomic password-reset workflow:
   * 1. Validates token format (AUTH-TOKEN-001) and password policy before Argon2id hashing.
   * 2. Performs lightweight read-only pre-check to reject invalid/expired/used/revoked tokens before hashing.
   * 3. Hashes `newPassword` using shared Argon2id utility BEFORE opening the DB transaction.
   * 4. Inside ONE `prisma.$transaction`:
   *    a. Identifies candidate user from reset-token digest without trusting client identity.
   *    b. Acquires shared `lockUserRowForAuth(tx, userId)` row lock.
   *    c. Authoritatively revalidates token ownership, type, expiry, revocation, and consumption state.
   *    d. Consumes the token atomically using a fresh timestamp obtained after lock acquisition.
   *    e. Updates `users.password_hash` only (never touches `emailVerifiedAt` or creates a session).
   *    f. Revokes remaining outstanding `PASSWORD_RESET` tokens for that user (preserves `EMAIL_VERIFICATION`).
   *    g. Revokes all unrevoked sessions via shared `revokeAllUserSessions(userId, { revokedAt, tx })`.
   *
   * @param {{ token: string, newPassword: string, confirmPassword?: string }} input
   * @returns {Promise<{ reset: true, revokedSessionsCount: number }>}
   */
  async function resetPassword(input = {}) {
    const rawToken = input?.token;
    if (!isValidResetTokenFormat(rawToken)) {
      throw new InvalidResetTokenError();
    }

    const parsed = resetPasswordSchema.safeParse(input);
    if (!parsed.success) {
      const firstIssue = parsed.error?.issues?.[0];
      if (firstIssue?.path?.[0] === 'token') {
        throw new InvalidResetTokenError();
      }
      throw new PasswordRecoveryError(
        PASSWORD_RECOVERY_ERROR_CODES.VALIDATION_ERROR,
        firstIssue?.message || 'Please check your password reset details.',
        400
      );
    }

    const tokenHash = computeSafeTokenHash(parsed.data.token);
    const precheckTime = getCurrentTime();

    let precheckToken;
    try {
      precheckToken = await prisma.authToken.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          userId: true,
          type: true,
          expiresAt: true,
          usedAt: true,
          revokedAt: true,
          user: { select: { id: true } },
        },
      });
    } catch (err) {
      throw new PasswordRecoveryError(
        PASSWORD_RECOVERY_ERROR_CODES.DATABASE_ERROR,
        sanitizeDatabaseErrorMessage(err),
        500
      );
    }

    if (
      !precheckToken ||
      precheckToken.type !== PASSWORD_RESET_TOKEN_TYPE ||
      precheckToken.usedAt !== null ||
      precheckToken.revokedAt !== null ||
      !precheckToken.user ||
      precheckToken.user.id !== precheckToken.userId ||
      !(precheckToken.expiresAt instanceof Date) ||
      precheckTime.getTime() >= precheckToken.expiresAt.getTime()
    ) {
      throw new InvalidResetTokenError();
    }

    // Expensive Argon2id hashing executes outside the DB transaction after pre-validation.
    let newPasswordHash;
    try {
      newPasswordHash = await hashPassword(parsed.data.newPassword);
    } catch (err) {
      if (err instanceof PasswordError && err.code === PASSWORD_ERROR_CODES.INVALID_INPUT) {
        throw new PasswordRecoveryError(
          PASSWORD_RECOVERY_ERROR_CODES.VALIDATION_ERROR,
          err.message,
          400
        );
      }
      throw new PasswordRecoveryError(
        PASSWORD_RECOVERY_ERROR_CODES.DATABASE_ERROR,
        'Unable to process password update due to an internal error.',
        500
      );
    }

    try {
      return await prisma.$transaction(async (tx) => {
        assertValidTxClient(tx);

        // 1. Identify candidate user strictly from digest inside transaction.
        const initialTxToken = await tx.authToken.findUnique({
          where: { tokenHash },
          select: {
            id: true,
            userId: true,
            type: true,
          },
        });

        if (!initialTxToken || initialTxToken.type !== PASSWORD_RESET_TOKEN_TYPE) {
          throw new InvalidResetTokenError();
        }

        // 2. Acquire shared per-user authentication row lock (`users.id FOR UPDATE`).
        await lockUserRowForAuth(tx, initialTxToken.userId);

        // 3 & 4 & 5. Revalidate and consume atomically using a fresh clock inside the locked tx.
        const consumed = await validateAndConsumePasswordResetToken(parsed.data.token, {
          tx,
        });

        // 6. Update passwordHash only (never auto-verify email or create a session).
        await tx.user.update({
          where: { id: consumed.userId },
          data: { passwordHash: newPasswordHash },
        });

        // 7. Revoke any remaining outstanding PASSWORD_RESET tokens for this user.
        await tx.authToken.updateMany({
          where: {
            userId: consumed.userId,
            type: PASSWORD_RESET_TOKEN_TYPE,
            usedAt: null,
            revokedAt: null,
            id: { not: consumed.tokenId },
          },
          data: {
            revokedAt: consumed.consumedAt,
          },
        });

        // 8. Revoke all unrevoked sessions for this user using the same transaction client.
        const revokedSessions = await revokeAllUserSessions(consumed.userId, {
          revokedAt: consumed.consumedAt,
          tx,
        });

        return {
          reset: true,
          revokedSessionsCount: revokedSessions.count,
        };
      });
    } catch (err) {
      if (err instanceof PasswordRecoveryError) {
        throw err;
      }
      if (err instanceof SessionServiceError) {
        throw new PasswordRecoveryError(
          PASSWORD_RECOVERY_ERROR_CODES.DATABASE_ERROR,
          err.message,
          err.statusCode || 500
        );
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
    requestPasswordReset,
    resetPassword,
  };
}

const defaultPasswordRecoveryService = createPasswordRecoveryService({
  prisma: defaultPrisma,
  generateToken: defaultGenerateToken,
  hashToken: defaultHashToken,
  hashPassword: defaultHashPassword,
  sendPasswordResetEmail: defaultSendPasswordResetEmail,
  buildTrustedAppUrl: defaultBuildTrustedAppUrl,
  lockUserRowForAuth: defaultLockUserRowForAuth,
  revokeAllUserSessions: defaultRevokeAllUserSessions,
});

export const {
  issuePasswordResetToken,
  validateAndConsumePasswordResetToken,
  requestPasswordReset,
  resetPassword,
} = defaultPasswordRecoveryService;
