import { AuthTokenType } from '@prisma/client';
import { prisma as defaultPrisma } from '../config/database.js';
import {
  generateToken as defaultGenerateToken,
  hashToken as defaultHashToken,
  AUTH_TOKEN_LIFECYCLE_CONTRACT,
} from '../utils/token.js';
import {
  sendVerificationEmail as defaultSendVerificationEmail,
  buildTrustedAppUrl as defaultBuildTrustedAppUrl,
  EmailDeliveryError,
} from './email.service.js';
import { lockUserRowForAuth as defaultLockUserRowForAuth } from './session.service.js';
import { isValidRegistrationEmail } from '../validators/registration.validator.js';

export const EMAIL_VERIFICATION_TTL_MS =
  AUTH_TOKEN_LIFECYCLE_CONTRACT.emailVerificationExpirationMs;

export const VERIFICATION_ERROR_CODES = Object.freeze({
  INVALID_OR_EXPIRED_TOKEN: 'INVALID_OR_EXPIRED_TOKEN',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  INTERNAL_SERVER_ERROR: 'INTERNAL_SERVER_ERROR',
});

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RAW_TOKEN_HEX_REGEX = /^[a-f0-9]{64}$/;

/**
 * Sanitized domain error for email verification workflows.
 * Never embeds raw verification tokens, hashes, emails, or database stack details.
 */
export class VerificationError extends Error {
  /**
   * @param {string} code - One of VERIFICATION_ERROR_CODES
   * @param {string} message - Safe public message
   * @param {number} [statusCode=400]
   */
  constructor(code, message, statusCode = 400) {
    super(message);
    this.name = 'VerificationError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

function assertValidUserId(userId) {
  if (typeof userId !== 'string' || !UUID_REGEX.test(userId)) {
    throw new VerificationError(
      VERIFICATION_ERROR_CODES.VALIDATION_ERROR,
      'Invalid user identifier.',
      400
    );
  }
}

/**
 * Factory creating OpsFlow's email verification service with dependency injection
 * for isolated unit tests alongside default PostgreSQL + Nodemailer wiring.
 *
 * @param {Object} [dependencies]
 */
export function createVerificationService(dependencies = {}) {
  const prisma = dependencies.prisma || defaultPrisma;
  const generateTokenFn = dependencies.generateTokenFn || defaultGenerateToken;
  const hashTokenFn = dependencies.hashTokenFn || defaultHashToken;
  const sendVerificationEmailFn =
    dependencies.sendVerificationEmailFn || defaultSendVerificationEmail;
  const buildTrustedAppUrlFn = dependencies.buildTrustedAppUrlFn || defaultBuildTrustedAppUrl;
  const lockUserRowForAuthFn = dependencies.lockUserRowForAuthFn || defaultLockUserRowForAuth;
  const nowFn = dependencies.nowFn || (() => new Date());

  async function issueTokenInsideTx(tx, userId) {
    assertValidUserId(userId);
    await lockUserRowForAuthFn(tx, userId);

    const user = await tx.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        emailVerifiedAt: true,
      },
    });

    if (!user) {
      return { issued: false, reason: 'USER_NOT_FOUND' };
    }

    if (user.emailVerifiedAt !== null) {
      return { issued: false, reason: 'ALREADY_VERIFIED' };
    }

    const issuedAt = nowFn();
    const expiresAt = new Date(issuedAt.getTime() + EMAIL_VERIFICATION_TTL_MS);

    // Revoke only prior EMAIL_VERIFICATION tokens; never disturb PASSWORD_RESET tokens
    await tx.authToken.updateMany({
      where: {
        userId: user.id,
        type: AuthTokenType.EMAIL_VERIFICATION,
        usedAt: null,
        revokedAt: null,
      },
      data: {
        revokedAt: issuedAt,
      },
    });

    const rawToken = generateTokenFn();
    const tokenHash = hashTokenFn(rawToken);

    const createdToken = await tx.authToken.create({
      data: {
        userId: user.id,
        tokenHash,
        type: AuthTokenType.EMAIL_VERIFICATION,
        createdAt: issuedAt,
        expiresAt,
      },
      select: {
        id: true,
        expiresAt: true,
      },
    });

    return {
      issued: true,
      token: rawToken,
      tokenId: createdToken.id,
      issuedAt,
      expiresAt: createdToken.expiresAt,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
      },
    };
  }

  /**
   * Issues a fresh 24-hour EMAIL_VERIFICATION token, replacing any prior active verification tokens.
   * Accepts an optional enclosing Prisma transaction `tx`.
   *
   * @param {{ userId: string, tx?: Object }} input
   */
  async function issueVerificationToken({ userId, tx } = {}) {
    assertValidUserId(userId);
    if (tx) {
      return issueTokenInsideTx(tx, userId);
    }
    return prisma.$transaction(async (innerTx) => issueTokenInsideTx(innerTx, userId));
  }

  /**
   * Issues a verification token and sends the verification email outside DB locks/transactions.
   *
   * @param {{ userId: string }} input
   */
  async function sendVerificationForUser({ userId, organizationName } = {}) {
    const issued = await issueVerificationToken({ userId });
    if (!issued.issued) {
      return { issued: false, delivered: false, reason: issued.reason };
    }

    const verificationUrl = buildTrustedAppUrlFn('/verify-email', { token: issued.token });
    await sendVerificationEmailFn({
      to: issued.user.email,
      verificationUrl,
      expiresAt: issued.expiresAt,
      userName: issued.user.fullName,
      ...(issued.issuedAt ? { issuedAt: issued.issuedAt } : {}),
      ...(typeof organizationName === 'string' && organizationName.trim().length > 0
        ? { organizationName: organizationName.trim() }
        : {}),
    });

    return {
      issued: true,
      delivered: true,
      expiresAt: issued.expiresAt,
    };
  }

  /**
   * Atomically consumes an EMAIL_VERIFICATION token and marks the user's email verified.
   * Fails closed on invalid format, expired (now >= expiresAt), used, revoked, or wrong-type tokens.
   *
   * @param {string} rawToken
   * @returns {Promise<{ verified: true }>}
   */
  async function verifyEmailToken(rawToken) {
    const normalizedToken = typeof rawToken === 'string' ? rawToken.trim() : '';
    if (!RAW_TOKEN_HEX_REGEX.test(normalizedToken)) {
      throw new VerificationError(
        VERIFICATION_ERROR_CODES.INVALID_OR_EXPIRED_TOKEN,
        'Verification link is invalid or has expired.',
        400
      );
    }

    const tokenHash = hashTokenFn(normalizedToken);

    try {
      return await prisma.$transaction(async (tx) => {
        const tokenRecord = await tx.authToken.findUnique({
          where: { tokenHash },
          select: {
            id: true,
            userId: true,
            type: true,
            expiresAt: true,
            usedAt: true,
            revokedAt: true,
          },
        });

        if (!tokenRecord || tokenRecord.type !== AuthTokenType.EMAIL_VERIFICATION) {
          throw new VerificationError(
            VERIFICATION_ERROR_CODES.INVALID_OR_EXPIRED_TOKEN,
            'Verification link is invalid or has expired.',
            400
          );
        }

        // Serialize concurrent verify/resend requests on the same user row
        await lockUserRowForAuthFn(tx, tokenRecord.userId);

        const now = nowFn();
        const claimed = await tx.authToken.updateMany({
          where: {
            id: tokenRecord.id,
            type: AuthTokenType.EMAIL_VERIFICATION,
            usedAt: null,
            revokedAt: null,
            expiresAt: { gt: now },
          },
          data: {
            usedAt: now,
          },
        });

        if (claimed.count !== 1) {
          throw new VerificationError(
            VERIFICATION_ERROR_CODES.INVALID_OR_EXPIRED_TOKEN,
            'Verification link is invalid or has expired.',
            400
          );
        }

        // Revoke any remaining active verification tokens for this user
        await tx.authToken.updateMany({
          where: {
            userId: tokenRecord.userId,
            type: AuthTokenType.EMAIL_VERIFICATION,
            usedAt: null,
            revokedAt: null,
            id: { not: tokenRecord.id },
          },
          data: {
            revokedAt: now,
          },
        });

        await tx.user.updateMany({
          where: {
            id: tokenRecord.userId,
            emailVerifiedAt: null,
          },
          data: {
            emailVerifiedAt: now,
          },
        });

        return { verified: true };
      });
    } catch (err) {
      if (err instanceof VerificationError) {
        throw err;
      }
      throw new VerificationError(
        VERIFICATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
        'Unable to process email verification due to an internal error.',
        500
      );
    }
  }

  /**
   * Resends an email verification link when an unverified account exists for the email.
   * Returns identical non-enumerating success for unknown and already-verified addresses.
   * Propagates sanitized email delivery errors cleanly without pretending delivery succeeded.
   *
   * @param {string} rawEmail
   */
  async function resendVerificationEmail(rawEmail) {
    const normalizedEmail = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
    if (!isValidRegistrationEmail(normalizedEmail)) {
      throw new VerificationError(
        VERIFICATION_ERROR_CODES.VALIDATION_ERROR,
        'Please provide a valid email address.',
        400
      );
    }

    let user;
    try {
      user = await prisma.user.findUnique({
        where: { email: normalizedEmail },
        select: {
          id: true,
          emailVerifiedAt: true,
        },
      });
    } catch (_err) {
      throw new VerificationError(
        VERIFICATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
        'Unable to process verification resend due to an internal error.',
        500
      );
    }

    if (!user || user.emailVerifiedAt !== null) {
      return { accepted: true };
    }

    try {
      await sendVerificationForUser({ userId: user.id });
      return { accepted: true };
    } catch (err) {
      if (err instanceof EmailDeliveryError) {
        throw err;
      }
      throw new VerificationError(
        VERIFICATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
        'Unable to process verification resend due to an internal error.',
        500
      );
    }
  }

  return {
    issueVerificationToken,
    sendVerificationForUser,
    verifyEmailToken,
    resendVerificationEmail,
  };
}

const defaultVerificationService = createVerificationService();

export const {
  issueVerificationToken,
  sendVerificationForUser,
  verifyEmailToken,
  resendVerificationEmail,
} = defaultVerificationService;
