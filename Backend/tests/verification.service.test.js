import { jest } from '@jest/globals';
import { AuthTokenType } from '@prisma/client';
import {
  createVerificationService,
  EMAIL_VERIFICATION_TTL_MS,
  VerificationError,
  VERIFICATION_ERROR_CODES,
} from '../src/services/verification.service.js';
import { createRegistrationService } from '../src/services/registration.service.js';
import { EmailDeliveryError, EMAIL_ERROR_CODES } from '../src/services/email.service.js';
import { generateToken, hashToken } from '../src/utils/token.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const TOKEN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const VALID_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

function createVerificationMockPrisma({
  user = {
    id: USER_ID,
    email: 'alice@technova.example',
    fullName: 'Alice Johnson',
    emailVerifiedAt: null,
  },
  tokenRecord = null,
  claimCount = 1,
} = {}) {
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([{ id: USER_ID }]),
    user: {
      findUnique: jest.fn().mockResolvedValue(user),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    authToken: {
      findUnique: jest.fn().mockResolvedValue(tokenRecord),
      updateMany: jest
        .fn()
        .mockResolvedValueOnce({ count: claimCount })
        .mockResolvedValue({ count: 0 }),
      create: jest.fn(async (args) => ({
        id: TOKEN_ID,
        ...args.data,
      })),
    },
    session: {
      updateMany: jest.fn(),
    },
  };

  const prisma = {
    user: {
      findUnique: jest.fn().mockResolvedValue(user),
    },
    $transaction: jest.fn(async (cb) => cb(tx)),
  };

  return { prisma, tx };
}

describe('OpsFlow Email Verification Service Unit Tests (B5)', () => {
  test('issueVerificationToken revokes only prior EMAIL_VERIFICATION tokens and stores 24h SHA-256 hash', async () => {
    const fixedNow = new Date('2026-12-06T12:00:00.000Z');
    const rawToken = 'a'.repeat(64);
    const { prisma, tx } = createVerificationMockPrisma();

    // First authToken.updateMany in issueTokenInsideTx revokes prior verification tokens
    tx.authToken.updateMany = jest.fn().mockResolvedValue({ count: 1 });

    const service = createVerificationService({
      prisma,
      generateTokenFn: () => rawToken,
      nowFn: () => fixedNow,
    });

    const res = await service.issueVerificationToken({ userId: USER_ID });

    expect(res.issued).toBe(true);
    expect(res.token).toBe(rawToken);
    expect(res.expiresAt).toEqual(new Date(fixedNow.getTime() + EMAIL_VERIFICATION_TTL_MS));
    expect(tx.authToken.updateMany).toHaveBeenCalledWith({
      where: {
        userId: USER_ID,
        type: AuthTokenType.EMAIL_VERIFICATION,
        usedAt: null,
        revokedAt: null,
      },
      data: {
        revokedAt: fixedNow,
      },
    });
    expect(tx.authToken.create).toHaveBeenCalledWith({
      data: {
        userId: USER_ID,
        tokenHash: hashToken(rawToken),
        type: AuthTokenType.EMAIL_VERIFICATION,
        createdAt: fixedNow,
        expiresAt: new Date(fixedNow.getTime() + EMAIL_VERIFICATION_TTL_MS),
      },
      select: {
        id: true,
        expiresAt: true,
      },
    });
  });

  test('verifyEmailToken validates token, locks user row, consumes token atomically, and updates emailVerifiedAt', async () => {
    const fixedNow = new Date('2026-12-06T12:00:00.000Z');
    const rawToken = generateToken();
    const { prisma, tx } = createVerificationMockPrisma({
      tokenRecord: {
        id: TOKEN_ID,
        userId: USER_ID,
        type: AuthTokenType.EMAIL_VERIFICATION,
        expiresAt: new Date(fixedNow.getTime() + 60000),
        usedAt: null,
        revokedAt: null,
      },
      claimCount: 1,
    });

    const service = createVerificationService({
      prisma,
      nowFn: () => fixedNow,
    });

    const outcome = await service.verifyEmailToken(rawToken);
    expect(outcome).toEqual({ verified: true });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.authToken.findUnique).toHaveBeenCalledWith({
      where: { tokenHash: hashToken(rawToken) },
      select: {
        id: true,
        userId: true,
        type: true,
        expiresAt: true,
        usedAt: true,
        revokedAt: true,
      },
    });
    expect(tx.user.updateMany).toHaveBeenCalledWith({
      where: { id: USER_ID, emailVerifiedAt: null },
      data: { emailVerifiedAt: fixedNow },
    });
  });

  test('verifyEmailToken rejects malformed, wrong-type, expired, used, or revoked tokens uniformly', async () => {
    const fixedNow = new Date('2026-12-06T12:00:00.000Z');
    const rawToken = generateToken();

    // 1. Malformed token never hits DB
    const { prisma: unusedPrisma } = createVerificationMockPrisma();
    const unusedService = createVerificationService({ prisma: unusedPrisma });
    await expect(unusedService.verifyEmailToken('not-hex')).rejects.toMatchObject({
      name: 'VerificationError',
      code: VERIFICATION_ERROR_CODES.INVALID_OR_EXPIRED_TOKEN,
      statusCode: 400,
    });
    expect(unusedPrisma.$transaction).not.toHaveBeenCalled();

    // 2. Wrong token type (PASSWORD_RESET) rejected cleanly
    const { prisma: resetPrisma } = createVerificationMockPrisma({
      tokenRecord: {
        id: TOKEN_ID,
        userId: USER_ID,
        type: AuthTokenType.PASSWORD_RESET,
        expiresAt: new Date(fixedNow.getTime() + 60000),
        usedAt: null,
        revokedAt: null,
      },
    });
    const resetService = createVerificationService({ prisma: resetPrisma, nowFn: () => fixedNow });
    await expect(resetService.verifyEmailToken(rawToken)).rejects.toMatchObject({
      code: VERIFICATION_ERROR_CODES.INVALID_OR_EXPIRED_TOKEN,
    });

    // 3. Expired / used / revoked claimCount === 0 rejected cleanly
    const { prisma: expiredPrisma } = createVerificationMockPrisma({
      tokenRecord: {
        id: TOKEN_ID,
        userId: USER_ID,
        type: AuthTokenType.EMAIL_VERIFICATION,
        expiresAt: fixedNow,
        usedAt: null,
        revokedAt: null,
      },
      claimCount: 0,
    });
    const expiredService = createVerificationService({
      prisma: expiredPrisma,
      nowFn: () => fixedNow,
    });
    await expect(expiredService.verifyEmailToken(rawToken)).rejects.toMatchObject({
      code: VERIFICATION_ERROR_CODES.INVALID_OR_EXPIRED_TOKEN,
    });
  });

  test('resendVerificationEmail returns non-enumerating accepted for unknown and already-verified users', async () => {
    const sendEmailSpy = jest.fn();

    const { prisma: unknownPrisma } = createVerificationMockPrisma({ user: null });
    const unknownSvc = createVerificationService({
      prisma: unknownPrisma,
      sendVerificationEmailFn: sendEmailSpy,
    });
    await expect(unknownSvc.resendVerificationEmail('nobody@technova.example')).resolves.toEqual({
      accepted: true,
    });
    expect(sendEmailSpy).not.toHaveBeenCalled();

    const { prisma: verifiedPrisma } = createVerificationMockPrisma({
      user: {
        id: USER_ID,
        email: 'alice@technova.example',
        fullName: 'Alice Johnson',
        emailVerifiedAt: new Date('2026-12-05T00:00:00.000Z'),
      },
    });
    const verifiedSvc = createVerificationService({
      prisma: verifiedPrisma,
      sendVerificationEmailFn: sendEmailSpy,
    });
    await expect(verifiedSvc.resendVerificationEmail('ALICE@TECHNOVA.EXAMPLE')).resolves.toEqual({
      accepted: true,
    });
    expect(sendEmailSpy).not.toHaveBeenCalled();
  });

  test('resendVerificationEmail delivers trusted URL and propagates sanitized EmailDeliveryError', async () => {
    const fixedNow = new Date('2026-12-06T12:00:00.000Z');
    const rawToken = 'b'.repeat(64);
    const { prisma, tx } = createVerificationMockPrisma();
    tx.authToken.updateMany = jest.fn().mockResolvedValue({ count: 0 });

    const sendEmailSpy = jest
      .fn()
      .mockResolvedValueOnce({ delivered: true, messageId: 'm1', transportMode: 'test-json' })
      .mockRejectedValueOnce(
        new EmailDeliveryError(EMAIL_ERROR_CODES.DELIVERY_FAILED, 'Failed', 503)
      );

    const service = createVerificationService({
      prisma,
      generateTokenFn: () => rawToken,
      sendVerificationEmailFn: sendEmailSpy,
      buildTrustedAppUrlFn: (path, query) => `http://localhost:3000${path}?token=${query.token}`,
      nowFn: () => fixedNow,
    });

    await expect(service.resendVerificationEmail('  ALICE@TECHNOVA.EXAMPLE  ')).resolves.toEqual({
      accepted: true,
    });
    expect(sendEmailSpy).toHaveBeenCalledWith({
      to: 'alice@technova.example',
      verificationUrl: `http://localhost:3000/verify-email?token=${rawToken}`,
      expiresAt: new Date(fixedNow.getTime() + EMAIL_VERIFICATION_TTL_MS),
      userName: 'Alice Johnson',
      issuedAt: fixedNow,
    });

    await expect(service.resendVerificationEmail('alice@technova.example')).rejects.toThrow(
      EmailDeliveryError
    );
  });

  test('registration does NOT roll back or fail if post-commit verification email dispatch fails', async () => {
    const tx = {
      user: {
        create: jest.fn(async (args) => ({
          id: USER_ID,
          fullName: args.data.fullName,
          email: args.data.email,
          emailVerifiedAt: null,
        })),
      },
      organization: {
        create: jest.fn(async (args) => ({
          id: '22222222-2222-4222-8222-222222222222',
          name: args.data.name,
          slug: args.data.slug,
        })),
      },
      membership: {
        create: jest.fn(async (args) => ({
          role: args.data.role,
          status: args.data.status,
        })),
      },
    };
    const prismaClient = {
      $transaction: jest.fn(async (cb) => cb(tx)),
    };
    const failingVerificationDispatch = jest
      .fn()
      .mockRejectedValue(
        new EmailDeliveryError(EMAIL_ERROR_CODES.DELIVERY_FAILED, 'SMTP offline', 503)
      );

    const regService = createRegistrationService({
      prismaClient,
      hashPasswordFn: async () => VALID_HASH,
      sendVerificationForUserFn: failingVerificationDispatch,
    });

    const result = await regService.registerOrganization({
      companyName: 'TechNova Solutions',
      fullName: 'Alice Johnson',
      email: 'alice@technova.example',
      password: 'Correct Horse 123!',
      confirmPassword: 'Correct Horse 123!',
      acceptTerms: true,
    });

    expect(failingVerificationDispatch).toHaveBeenCalledWith({
      userId: USER_ID,
      organizationName: 'TechNova Solutions',
    });
    expect(result.user.id).toBe(USER_ID);
    expect(result.nextAction).toBe('VERIFY_EMAIL');
    expect(result.verificationEmailSent).toBe(false);
  });
});
