import { jest } from '@jest/globals';
import { AuthTokenType } from '@prisma/client';
import { setupTestDatabase, disconnectTestDatabase } from './helpers/testDatabase.js';
import {
  cleanTrackedRecords,
  verifyNoUnexpectedPreExistingRecords,
  verifyAllTablesEmpty,
  trackRecord,
} from './helpers/cleanup.js';
import { createUserFixture, createSessionFixture } from './helpers/fixtures.js';
import { generateToken, hashToken } from '../../src/utils/token.js';
import { hashPassword, verifyPassword } from '../../src/utils/password.js';
import { createPasswordRecoveryService } from '../../src/services/passwordRecovery.service.js';
import { createAuthService } from '../../src/services/auth.service.js';

describe('Password Recovery End-to-End Flow (Protected PostgreSQL Integration Tests)', () => {
  let prisma;
  const createdUserIds = new Set();

  async function createRealPasswordUser(plainPassword, overrides = {}) {
    const passwordHash = await hashPassword(plainPassword);
    const user = await createUserFixture(prisma, {
      passwordHash,
      emailVerifiedAt: new Date(),
      ...overrides,
    });
    createdUserIds.add(user.id);
    return user;
  }

  async function trackUserChildren() {
    if (createdUserIds.size === 0) return;
    const uids = Array.from(createdUserIds);
    const [tokens, sessions] = await Promise.all([
      prisma.authToken.findMany({ where: { userId: { in: uids } }, select: { id: true } }),
      prisma.session.findMany({ where: { userId: { in: uids } }, select: { id: true } }),
    ]);
    for (const t of tokens) trackRecord('authTokens', t.id);
    for (const s of sessions) trackRecord('sessions', s.id);
  }

  beforeAll(async () => {
    prisma = await setupTestDatabase();
    await verifyNoUnexpectedPreExistingRecords(prisma);
  });

  afterEach(async () => {
    await trackUserChildren();
    await cleanTrackedRecords(prisma);
    createdUserIds.clear();
  });

  afterAll(async () => {
    await trackUserChildren();
    await cleanTrackedRecords(prisma);
    await verifyAllTablesEmpty(prisma);
    await disconnectTestDatabase();
  });

  test('requestPasswordReset + resetPassword updates password, revokes active & unrevoked expired sessions, preserves prior revokedAt, other users, and EMAIL_VERIFICATION', async () => {
    const oldPass = 'OldSecretPassword1!';
    const newPass = 'BrandNewPassphrase99!';
    const userA = await createRealPasswordUser(oldPass);
    const userB = await createRealPasswordUser('OtherUserPass123!');

    const pastRevokedAt = new Date(Date.now() - 3600_000);
    const sActive1 = await createSessionFixture(prisma, { userId: userA.id });
    const sActive2 = await createSessionFixture(prisma, { userId: userA.id });
    const sExpiredUnrevoked = await createSessionFixture(prisma, {
      userId: userA.id,
      createdAt: new Date(Date.now() - 60_000),
      expiresAt: new Date(Date.now() - 10_000),
      revokedAt: null,
    });
    const sAlreadyRevoked = await createSessionFixture(prisma, {
      userId: userA.id,
      revokedAt: pastRevokedAt,
    });
    const sUserB = await createSessionFixture(prisma, { userId: userB.id });

    const emailVerifyToken = await prisma.authToken.create({
      data: {
        userId: userA.id,
        tokenHash: hashToken(generateToken()),
        type: AuthTokenType.EMAIL_VERIFICATION,
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });
    trackRecord('authTokens', emailVerifyToken.id);

    let capturedResetToken = null;
    const sendPasswordResetEmail = jest.fn(async ({ resetUrl }) => {
      capturedResetToken = new URL(resetUrl).searchParams.get('token');
    });

    const recoveryService = createPasswordRecoveryService({
      prisma,
      generateToken,
      hashToken,
      sendPasswordResetEmail,
    });
    const authService = createAuthService({ prisma });

    // Unknown user acknowledgment matches known user acknowledgment
    const unknownAck = await recoveryService.requestPasswordReset('nobody@example.test');
    const knownAck = await recoveryService.requestPasswordReset(userA.email);
    expect(unknownAck).toEqual(knownAck);
    expect(knownAck).toEqual({ accepted: true });
    expect(sendPasswordResetEmail).toHaveBeenCalledTimes(1);
    expect(capturedResetToken).toMatch(/^[a-f0-9]{64}$/);

    // Complete password reset
    const resetResult = await recoveryService.resetPassword({
      token: capturedResetToken,
      newPassword: newPass,
    });
    expect(resetResult.reset).toBe(true);
    expect(resetResult.revokedSessionsCount).toBe(3);

    // Old password rejected, new password accepted
    await expect(
      authService.loginUser({ email: userA.email, password: oldPass })
    ).rejects.toMatchObject({ statusCode: 401 });

    const loginOk = await authService.loginUser({ email: userA.email, password: newPass });
    expect(loginOk.user.id).toBe(userA.id);

    // Session & token state verification
    const [rS1, rS2, rSExp, rSPrev, rSB, rVerify] = await Promise.all([
      prisma.session.findUnique({ where: { id: sActive1.id } }),
      prisma.session.findUnique({ where: { id: sActive2.id } }),
      prisma.session.findUnique({ where: { id: sExpiredUnrevoked.id } }),
      prisma.session.findUnique({ where: { id: sAlreadyRevoked.id } }),
      prisma.session.findUnique({ where: { id: sUserB.id } }),
      prisma.authToken.findUnique({ where: { id: emailVerifyToken.id } }),
    ]);

    expect(rS1.revokedAt).not.toBeNull();
    expect(rS2.revokedAt).not.toBeNull();
    expect(rSExp.revokedAt).not.toBeNull();
    expect(rSPrev.revokedAt.getTime()).toBe(pastRevokedAt.getTime());
    expect(rSB.revokedAt).toBeNull();
    expect(rVerify.revokedAt).toBeNull();
    expect(rVerify.usedAt).toBeNull();

    // Token replay must fail
    await expect(
      recoveryService.resetPassword({ token: capturedResetToken, newPassword: 'AnotherPassword1!' })
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test('concurrent same-token and different-token resets allow exactly one reset under PostgreSQL FOR UPDATE serialization', async () => {
    const user = await createRealPasswordUser('InitialPass123!');
    const recoveryService = createPasswordRecoveryService({
      prisma,
      generateToken,
      hashToken,
      sendPasswordResetEmail: async () => {},
    });

    const issued = await recoveryService.issuePasswordResetToken(user.id);

    // Same token concurrent race -> exactly 1 succeeds
    const sameTokenRace = await Promise.allSettled([
      recoveryService.resetPassword({ token: issued.rawToken, newPassword: 'RacePasswordOne1!' }),
      recoveryService.resetPassword({ token: issued.rawToken, newPassword: 'RacePasswordTwo2!' }),
    ]);
    const sameWinners = sameTokenRace.filter((r) => r.status === 'fulfilled');
    const sameLosers = sameTokenRace.filter((r) => r.status === 'rejected');
    expect(sameWinners).toHaveLength(1);
    expect(sameLosers).toHaveLength(1);

    // Re-issue a fresh token, then race with an invalidated earlier token
    const issued2 = await recoveryService.issuePasswordResetToken(user.id);
    const issued3 = await recoveryService.issuePasswordResetToken(user.id);
    const multiRace = await Promise.allSettled([
      recoveryService.resetPassword({ token: issued2.rawToken, newPassword: 'MultiPasswordA1!' }),
      recoveryService.resetPassword({ token: issued3.rawToken, newPassword: 'MultiPasswordB2!' }),
    ]);
    expect(multiRace.filter((r) => r.status === 'fulfilled')).toHaveLength(1);

    const dbUser = await prisma.user.findUnique({ where: { id: user.id } });
    expect(await verifyPassword(dbUser.passwordHash, 'MultiPasswordB2!')).toBe(true);
  });

  test('loginUser concurrently racing with resetPassword never creates a stale session after password changes', async () => {
    const oldPass = 'ConcurrentOldPass1!';
    const user = await createRealPasswordUser(oldPass);
    const recoveryService = createPasswordRecoveryService({
      prisma,
      generateToken,
      hashToken,
      sendPasswordResetEmail: async () => {},
    });
    const authService = createAuthService({ prisma });
    const issued = await recoveryService.issuePasswordResetToken(user.id);

    await Promise.allSettled([
      recoveryService.resetPassword({ token: issued.rawToken, newPassword: 'ConcurrentNewPass2!' }),
      authService.loginUser({ email: user.email, password: oldPass }),
    ]);

    // If login ran concurrently with reset and saw old password hash before reset committed,
    // resetPassword revoked all sessions for that user in tx; if login ran after, hash check rejected it.
    // Either way, once both complete, zero unrevoked sessions for user may exist (if login ran BEFORE reset, reset revoked it!).
    const dbUser = await prisma.user.findUnique({ where: { id: user.id } });
    expect(await verifyPassword(dbUser.passwordHash, 'ConcurrentNewPass2!')).toBe(true);
    const unrevoked = await prisma.session.count({
      where: { userId: user.id, revokedAt: null },
    });
    expect(unrevoked).toBe(0);
  });
});
