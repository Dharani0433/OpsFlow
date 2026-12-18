import { prisma as defaultPrisma } from '../config/database.js';
import {
  generateToken as defaultGenerateToken,
  hashToken as defaultHashToken,
} from '../utils/token.js';
import {
  verifyPassword as defaultVerifyPassword,
  PasswordError,
} from '../utils/password.js';
import { lockUserRowForAuth as defaultLockUserRowForAuth } from './session.service.js';
import {
  isValidRegistrationEmail,
  isWellFormedUnicode,
} from '../validators/registration.validator.js';

export const SESSION_DURATION_MS = Object.freeze({
  standard: 24 * 60 * 60 * 1000, // 24 hours
  rememberMe: 30 * 24 * 60 * 60 * 1000, // 30 days
});

export const AUTH_ERROR_CODES = Object.freeze({
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  EMAIL_NOT_VERIFIED: 'EMAIL_NOT_VERIFIED',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  CSRF_VALIDATION_FAILED: 'CSRF_VALIDATION_FAILED',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  INTERNAL_SERVER_ERROR: 'INTERNAL_SERVER_ERROR',
});

// Precomputed Argon2id hash with standard OpsFlow parameters to equalize work when user email does not exist
const DUMMY_ARGON2_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$7kAsNxX7nFGI4zsZG+QFqg$cy3tPS4TvvE/8dZ1wsFz89Ek7QrtSWeKSm0D56chrm4';

const RAW_TOKEN_HEX_REGEX = /^[a-f0-9]{64}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SESSION_TOUCH_INTERVAL_MS = 60 * 1000;

/**
 * Sanitized authentication and session domain error.
 * Never embeds credentials, raw session tokens, hashes, or database stack details.
 */
export class AuthError extends Error {
  /**
   * @param {string} code - One of AUTH_ERROR_CODES
   * @param {string} message - Safe public-facing diagnostic message
   * @param {number} [statusCode=401]
   */
  constructor(code, message, statusCode = 401) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

/**
 * Factory creating OpsFlow authentication and session services with dependency injection
 * for isolated unit testing and PostgreSQL integration execution.
 *
 * @param {Object} [dependencies]
 */
export function createAuthService(dependencies = {}) {
  const prisma = dependencies.prisma || defaultPrisma;
  const verifyPasswordFn = dependencies.verifyPasswordFn || defaultVerifyPassword;
  const generateTokenFn = dependencies.generateTokenFn || defaultGenerateToken;
  const hashTokenFn = dependencies.hashTokenFn || defaultHashToken;
  const lockUserRowForAuthFn = dependencies.lockUserRowForAuthFn || defaultLockUserRowForAuth;
  const nowFn = dependencies.nowFn || (() => new Date());

  /**
   * Authenticates user credentials, enforces email verification AFTER password verification
   * (preventing pre-auth verification status enumeration), acquires a per-user lock before creating
   * the session (coordinating cleanly with concurrent password reset revocation), and persists
   * an opaque 256-bit SHA-256-hashed session record.
   *
   * @param {{ email: string, password: string, rememberMe?: boolean }} input
   */
  async function loginUser({ email, password, rememberMe = false } = {}) {
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (
      !isValidRegistrationEmail(normalizedEmail) ||
      typeof password !== 'string' ||
      password.length === 0 ||
      !isWellFormedUnicode(password) ||
      typeof rememberMe !== 'boolean'
    ) {
      throw new AuthError(
        AUTH_ERROR_CODES.VALIDATION_ERROR,
        'Please check your login credentials.',
        400
      );
    }

    let user;
    try {
      user = await prisma.user.findUnique({
        where: { email: normalizedEmail },
        select: {
          id: true,
          fullName: true,
          email: true,
          passwordHash: true,
          emailVerifiedAt: true,
        },
      });
    } catch (_err) {
      throw new AuthError(
        AUTH_ERROR_CODES.INTERNAL_SERVER_ERROR,
        'Unable to process login due to an internal error.',
        500
      );
    }

    // Perform Argon2id verification even when user is missing or Google-only (passwordHash === null)
    // to reduce account-existence and auth-method timing differences.
    if (!user || typeof user.passwordHash !== 'string' || user.passwordHash.length === 0) {
      try {
        await verifyPasswordFn(DUMMY_ARGON2_HASH, password);
      } catch (_ignore) {
        // Ignore dummy hash failure; uniform rejection below
      }
      throw new AuthError(
        AUTH_ERROR_CODES.INVALID_CREDENTIALS,
        'Invalid email or password.',
        401
      );
    }

    let passwordMatched = false;
    try {
      passwordMatched = (await verifyPasswordFn(user.passwordHash, password)) === true;
    } catch (err) {
      if (err instanceof PasswordError) {
        throw new AuthError(
          AUTH_ERROR_CODES.INTERNAL_SERVER_ERROR,
          'Unable to verify credentials due to an internal error.',
          500
        );
      }
      throw new AuthError(
        AUTH_ERROR_CODES.INTERNAL_SERVER_ERROR,
        'Unable to verify credentials due to an internal error.',
        500
      );
    }

    if (!passwordMatched) {
      throw new AuthError(
        AUTH_ERROR_CODES.INVALID_CREDENTIALS,
        'Invalid email or password.',
        401
      );
    }

    // Only check email verification AFTER proving knowledge of the valid password
    if (user.emailVerifiedAt === null) {
      throw new AuthError(
        AUTH_ERROR_CODES.EMAIL_NOT_VERIFIED,
        'Please verify your email address before logging in.',
        403
      );
    }

    const durationMs = rememberMe ? SESSION_DURATION_MS.rememberMe : SESSION_DURATION_MS.standard;

    try {
      return await prisma.$transaction(async (tx) => {
        // Coordinate with concurrent password reset + session revocation via row-level user lock
        await lockUserRowForAuthFn(tx, user.id);

        const freshUser = await tx.user.findUnique({
          where: { id: user.id },
          select: {
            id: true,
            fullName: true,
            email: true,
            passwordHash: true,
            emailVerifiedAt: true,
          },
        });

        // If password changed/removed or account disappeared while acquiring lock, fail closed
        if (
          !freshUser ||
          typeof freshUser.passwordHash !== 'string' ||
          freshUser.passwordHash !== user.passwordHash
        ) {
          throw new AuthError(
            AUTH_ERROR_CODES.INVALID_CREDENTIALS,
            'Invalid email or password.',
            401
          );
        }

        if (freshUser.emailVerifiedAt === null) {
          throw new AuthError(
            AUTH_ERROR_CODES.EMAIL_NOT_VERIFIED,
            'Please verify your email address before logging in.',
            403
          );
        }

        const now = nowFn();
        const expiresAt = new Date(now.getTime() + durationMs);
        const sessionToken = generateTokenFn();
        const tokenHash = hashTokenFn(sessionToken);
        const csrfToken = generateTokenFn();

        const createdSession = await tx.session.create({
          data: {
            userId: freshUser.id,
            tokenHash,
            createdAt: now,
            expiresAt,
            lastUsedAt: now,
            reauthenticatedAt: now,
          },
          select: {
            id: true,
            expiresAt: true,
          },
        });

        return {
          user: {
            id: freshUser.id,
            fullName: freshUser.fullName,
            email: freshUser.email,
            emailVerified: true,
          },
          session: {
            id: createdSession.id,
            expiresAt: createdSession.expiresAt,
            rememberMe: Boolean(rememberMe),
          },
          sessionToken,
          csrfToken,
        };
      });
    } catch (err) {
      if (err instanceof AuthError) {
        throw err;
      }
      throw new AuthError(
        AUTH_ERROR_CODES.INTERNAL_SERVER_ERROR,
        'Unable to create session due to an internal error.',
        500
      );
    }
  }

  /**
   * Resolves an opaque raw session token into a verified active authenticated session context.
   * Rejects malformed, unknown, revoked, expired (now >= expiresAt), or unverified sessions.
   *
   * @param {string} rawSessionToken
   */
  async function getAuthenticatedSession(rawSessionToken) {
    const normalized = typeof rawSessionToken === 'string' ? rawSessionToken.trim() : '';
    if (!RAW_TOKEN_HEX_REGEX.test(normalized)) {
      throw new AuthError(AUTH_ERROR_CODES.UNAUTHENTICATED, 'Authentication required.', 401);
    }

    const tokenHash = hashTokenFn(normalized);
    let sessionRecord;
    try {
      sessionRecord = await prisma.session.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          userId: true,
          expiresAt: true,
          revokedAt: true,
          lastUsedAt: true,
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              emailVerifiedAt: true,
            },
          },
        },
      });
    } catch (_err) {
      throw new AuthError(
        AUTH_ERROR_CODES.INTERNAL_SERVER_ERROR,
        'Unable to validate session due to an internal error.',
        500
      );
    }

    const now = nowFn();
    if (
      !sessionRecord ||
      sessionRecord.revokedAt !== null ||
      !(sessionRecord.expiresAt instanceof Date) ||
      now.getTime() >= sessionRecord.expiresAt.getTime() ||
      !sessionRecord.user ||
      sessionRecord.user.emailVerifiedAt === null
    ) {
      throw new AuthError(AUTH_ERROR_CODES.UNAUTHENTICATED, 'Authentication required.', 401);
    }

    const lastUsedMs =
      sessionRecord.lastUsedAt instanceof Date ? sessionRecord.lastUsedAt.getTime() : 0;
    if (now.getTime() - lastUsedMs >= SESSION_TOUCH_INTERVAL_MS) {
      try {
        await prisma.session.updateMany({
          where: {
            id: sessionRecord.id,
            revokedAt: null,
          },
          data: {
            lastUsedAt: now,
          },
        });
      } catch (_ignoreTouchFailure) {
        // Non-critical telemetry update must not invalidate an active session
      }
    }

    return {
      user: {
        id: sessionRecord.user.id,
        fullName: sessionRecord.user.fullName,
        email: sessionRecord.user.email,
        emailVerified: true,
      },
      session: {
        id: sessionRecord.id,
        expiresAt: sessionRecord.expiresAt,
      },
    };
  }

  /**
   * Revokes a single session cleanly on logout.
   *
   * @param {string} sessionId
   */
  async function logoutSession(sessionId) {
    if (typeof sessionId !== 'string' || !UUID_REGEX.test(sessionId)) {
      throw new AuthError(AUTH_ERROR_CODES.UNAUTHENTICATED, 'Authentication required.', 401);
    }

    try {
      const now = nowFn();
      const updated = await prisma.session.updateMany({
        where: {
          id: sessionId,
          revokedAt: null,
        },
        data: {
          revokedAt: now,
        },
      });
      return { revoked: updated.count > 0 };
    } catch (_err) {
      throw new AuthError(
        AUTH_ERROR_CODES.INTERNAL_SERVER_ERROR,
        'Unable to terminate session due to an internal error.',
        500
      );
    }
  }

  return {
    loginUser,
    getAuthenticatedSession,
    logoutSession,
  };
}

const defaultAuthService = createAuthService();

export const { loginUser, getAuthenticatedSession, logoutSession } = defaultAuthService;
