import crypto from 'crypto';
import request from 'supertest';
import { AuthTokenType } from '@prisma/client';
import { createApp } from '../../src/app.js';
import { createRateLimiter } from '../../src/middleware/rateLimiter.js';
import { disconnectDatabase } from '../../src/config/database.js';
import { setupTestDatabase, disconnectTestDatabase } from './helpers/testDatabase.js';
import {
  cleanTrackedRecords,
  verifyNoUnexpectedPreExistingRecords,
  verifyAllTablesEmpty,
  trackRecord,
} from './helpers/cleanup.js';
import { generateToken, hashToken } from '../../src/utils/token.js';
import { createVerificationService } from '../../src/services/verification.service.js';
import { registerOrganization } from '../../src/services/registration.service.js';

function uniqueTag() {
  return crypto.randomBytes(4).toString('hex').toLowerCase();
}

describe('Email Verification PostgreSQL Integration Tests (B5)', () => {
  let prisma;
  let app;
  let regLimiter;
  let verifyLimiter;
  let resendLimiter;

  beforeAll(async () => {
    prisma = await setupTestDatabase();
    await verifyNoUnexpectedPreExistingRecords(prisma);

    regLimiter = createRateLimiter({ name: 'int-verify-reg', windowMs: 60000, limit: 50 });
    verifyLimiter = createRateLimiter({ name: 'int-verify-submit', windowMs: 60000, limit: 50 });
    resendLimiter = createRateLimiter({ name: 'int-verify-resend', windowMs: 60000, limit: 50 });
    app = createApp({
      registrationRateLimiter: regLimiter,
      verifyEmailRateLimiter: verifyLimiter,
      resendVerificationRateLimiter: resendLimiter,
    });
  });

  afterEach(async () => {
    await cleanTrackedRecords(prisma);
  });

  afterAll(async () => {
    regLimiter?.shutdown?.();
    verifyLimiter?.shutdown?.();
    resendLimiter?.shutdown?.();
    await cleanTrackedRecords(prisma);
    await verifyAllTablesEmpty(prisma);
    await disconnectDatabase();
    await disconnectTestDatabase();
  });

  test('registration issues EMAIL_VERIFICATION token, resend replaces only EMAIL_VERIFICATION preserving PASSWORD_RESET, and concurrent verification is single-use', async () => {
    const tag = uniqueTag();
    const email = `verify.${tag}@example.test`;

    const regResult = await registerOrganization({
      companyName: `Verify Co ${tag}`,
      fullName: `Verify User ${tag}`,
      email,
      password: `OpsFlow-Verify-${tag}!`,
      confirmPassword: `OpsFlow-Verify-${tag}!`,
      acceptTerms: true,
    });

    trackRecord('users', regResult.user.id);
    trackRecord('organizations', regResult.organization.id);
    const membership = await prisma.membership.findUnique({
      where: {
        userId_organizationId: {
          userId: regResult.user.id,
          organizationId: regResult.organization.id,
        },
      },
    });
    if (membership) trackRecord('memberships', membership.id);

    // 1. Verify registration created exactly 1 EMAIL_VERIFICATION token
    const initialTokens = await prisma.authToken.findMany({
      where: { userId: regResult.user.id },
    });
    expect(initialTokens).toHaveLength(1);
    expect(initialTokens[0].type).toBe(AuthTokenType.EMAIL_VERIFICATION);

    // Seed an active PASSWORD_RESET token to verify isolation
    const resetRawToken = generateToken();
    const resetTokenRow = await prisma.authToken.create({
      data: {
        userId: regResult.user.id,
        tokenHash: hashToken(resetRawToken),
        type: AuthTokenType.PASSWORD_RESET,
        expiresAt: new Date(Date.now() + 900000),
      },
    });
    trackRecord('authTokens', resetTokenRow.id);

    // 2. Capture raw token issued on resend via local verification service spy
    let capturedVerificationUrl = '';
    const capturingService = createVerificationService({
      prisma,
      sendVerificationEmailFn: async ({ verificationUrl }) => {
        capturedVerificationUrl = verificationUrl;
        return { delivered: true, messageId: 'captured', transportMode: 'spy' };
      },
    });

    await capturingService.resendVerificationEmail(email);
    const newRawToken = new URL(capturedVerificationUrl).searchParams.get('token');
    expect(newRawToken).toMatch(/^[a-f0-9]{64}$/);

    // Old verification token must be revoked; PASSWORD_RESET token must stay untouched
    const reloadedInitial = await prisma.authToken.findUnique({
      where: { id: initialTokens[0].id },
    });
    const reloadedReset = await prisma.authToken.findUnique({
      where: { id: resetTokenRow.id },
    });
    expect(reloadedInitial.revokedAt).not.toBeNull();
    expect(reloadedReset.revokedAt).toBeNull();
    expect(reloadedReset.usedAt).toBeNull();

    // 3. Reject verification attempt using PASSWORD_RESET token or revoked verification token
    const wrongTypeRes = await request(app)
      .post('/api/auth/verify-email')
      .send({ token: resetRawToken });
    expect(wrongTypeRes.status).toBe(400);
    expect(wrongTypeRes.body.code).toBe('INVALID_OR_EXPIRED_TOKEN');

    // 4. Fire two concurrent verify-email HTTP requests with the active token: exactly one succeeds
    const [resA, resB] = await Promise.all([
      request(app).post('/api/auth/verify-email').send({ token: newRawToken }),
      request(app).post('/api/auth/verify-email').send({ token: newRawToken }),
    ]);

    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([200, 400]);

    const verifiedUser = await prisma.user.findUnique({ where: { id: regResult.user.id } });
    expect(verifiedUser.emailVerifiedAt).not.toBeNull();
  });

  test('verifyEmailToken rejects token at exact expiration boundary (now >= expiresAt)', async () => {
    const tag = uniqueTag();
    const createdAt = new Date('2026-12-06T10:00:00.000Z');
    const expiresAt = new Date('2026-12-07T10:00:00.000Z');
    const user = await prisma.user.create({
      data: {
        fullName: `Expiry User ${tag}`,
        email: `expiry.${tag}@example.test`,
        passwordHash:
          '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
      },
    });
    trackRecord('users', user.id);

    const rawToken = generateToken();
    const tokenRow = await prisma.authToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(rawToken),
        type: AuthTokenType.EMAIL_VERIFICATION,
        createdAt,
        expiresAt,
      },
    });
    trackRecord('authTokens', tokenRow.id);

    const exactBoundaryService = createVerificationService({
      prisma,
      nowFn: () => expiresAt,
    });

    await expect(exactBoundaryService.verifyEmailToken(rawToken)).rejects.toMatchObject({
      code: 'INVALID_OR_EXPIRED_TOKEN',
    });

    const userAfter = await prisma.user.findUnique({ where: { id: user.id } });
    expect(userAfter.emailVerifiedAt).toBeNull();
  });
});
