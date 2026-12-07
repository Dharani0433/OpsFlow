import crypto from 'crypto';
import { setupTestDatabase, disconnectTestDatabase } from './helpers/testDatabase.js';
import {
  cleanTrackedRecords,
  verifyNoUnexpectedPreExistingRecords,
  verifyAllTablesEmpty,
  trackRecord,
} from './helpers/cleanup.js';
import { createUserFixture, createAuthTokenFixture } from './helpers/fixtures.js';
import {
  PASSWORD_RESET_TOKEN_TTL_MS,
  PASSWORD_RECOVERY_ERROR_CODES,
  PasswordRecoveryError,
  InvalidResetTokenError,
  createPasswordRecoveryService,
} from '../../src/services/passwordRecovery.service.js';

function testGenerateToken() {
  return crypto.randomBytes(32).toString('hex');
}

function testHashToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

describe('Password Recovery Token Lifecycle Service (Integration Tests — B7.3)', () => {
  let prisma;
  const createdUserIds = new Set();

  async function createTrackedUser(overrides = {}) {
    const user = await createUserFixture(prisma, overrides);
    createdUserIds.add(user.id);
    return user;
  }

  async function trackUserTokensForCleanup() {
    if (createdUserIds.size === 0) return;
    const tokens = await prisma.authToken.findMany({
      where: { userId: { in: Array.from(createdUserIds) } },
      select: { id: true },
    });
    for (const token of tokens) {
      trackRecord('authTokens', token.id);
    }
  }

  beforeAll(async () => {
    prisma = await setupTestDatabase();
    await verifyNoUnexpectedPreExistingRecords(prisma);
  });

  afterEach(async () => {
    await trackUserTokensForCleanup();
    await cleanTrackedRecords(prisma);
    createdUserIds.clear();
  });

  afterAll(async () => {
    await trackUserTokensForCleanup();
    await cleanTrackedRecords(prisma);
    await verifyAllTablesEmpty(prisma);
    await disconnectTestDatabase();
  });

  test('issuance persists only the SHA-256 digest and exact 15-minute expiry without modifying user state', async () => {
    const user = await createTrackedUser({ emailVerifiedAt: null });
    const injectedNow = new Date(Date.now() + 5_000);
    const service = createPasswordRecoveryService({
      prisma,
      generateToken: testGenerateToken,
      hashToken: testHashToken,
      now: () => injectedNow,
    });

    const issued = await service.issuePasswordResetToken(user.id);

    expect(issued).not.toBeNull();
    expect(issued.rawToken).toMatch(/^[a-f0-9]{64}$/);
    expect(issued.expiresAt.getTime() - injectedNow.getTime()).toBe(PASSWORD_RESET_TOKEN_TTL_MS);
    expect(issued).not.toHaveProperty('tokenHash');

    const expectedDigest = testHashToken(issued.rawToken);
    const rows = await prisma.authToken.findMany({ where: { userId: user.id } });
    expect(rows).toHaveLength(1);

    const record = rows[0];
    expect(record.tokenHash).toBe(expectedDigest);
    expect(record.tokenHash).not.toBe(issued.rawToken);
    expect(record.type).toBe('PASSWORD_RESET');
    expect(record.usedAt).toBeNull();
    expect(record.revokedAt).toBeNull();
    expect(record.createdAt).toBeInstanceOf(Date);
    expect(Number.isNaN(record.createdAt.getTime())).toBe(false);
    expect(record.expiresAt.getTime()).toBeGreaterThan(record.createdAt.getTime());
  });

  test('nonexistent user returns null and creates zero auth_tokens rows', async () => {
    const service = createPasswordRecoveryService({
      prisma,
      generateToken: testGenerateToken,
      hashToken: testHashToken,
    });

    const result = await service.issuePasswordResetToken(crypto.randomUUID());
    expect(result).toBeNull();

    const count = await prisma.authToken.count();
    expect(count).toBe(0);
  });

  test('reissuing revokes previous PASSWORD_RESET tokens while leaving EMAIL_VERIFICATION untouched', async () => {
    const user = await createTrackedUser({ emailVerifiedAt: null });
    const emailTokenRaw = testGenerateToken();
    const emailToken = await createAuthTokenFixture(prisma, {
      userId: user.id,
      tokenHash: testHashToken(emailTokenRaw),
      type: 'EMAIL_VERIFICATION',
      expiresAt: new Date(Date.now() + 3_600_000),
    });

    const baseTime = new Date();
    let currentClock = baseTime;
    const service = createPasswordRecoveryService({
      prisma,
      generateToken: testGenerateToken,
      hashToken: testHashToken,
      now: () => currentClock,
    });

    const first = await service.issuePasswordResetToken(user.id);
    currentClock = new Date(baseTime.getTime() + 120_000);
    const second = await service.issuePasswordResetToken(user.id);

    const firstRow = await prisma.authToken.findUnique({
      where: { tokenHash: testHashToken(first.rawToken) },
    });
    const secondRow = await prisma.authToken.findUnique({
      where: { tokenHash: testHashToken(second.rawToken) },
    });
    const emailRow = await prisma.authToken.findUnique({
      where: { id: emailToken.id },
    });

    expect(firstRow.revokedAt).not.toBeNull();
    expect(firstRow.revokedAt.toISOString()).toBe(currentClock.toISOString());
    expect(firstRow.usedAt).toBeNull();

    expect(secondRow.revokedAt).toBeNull();
    expect(secondRow.usedAt).toBeNull();

    expect(emailRow.revokedAt).toBeNull();
    expect(emailRow.usedAt).toBeNull();
  });

  test('expired, used, revoked, and wrong-type tokens cannot be consumed, and valid consumption does not verify email or create sessions', async () => {
    const user = await createTrackedUser({ emailVerifiedAt: null });
    const t0 = new Date();
    let clock = t0;

    const service = createPasswordRecoveryService({
      prisma,
      generateToken: testGenerateToken,
      hashToken: testHashToken,
      now: () => clock,
    });

    // 1. Wrong type (EMAIL_VERIFICATION) cannot be consumed
    const emailRaw = testGenerateToken();
    await createAuthTokenFixture(prisma, {
      userId: user.id,
      tokenHash: testHashToken(emailRaw),
      type: 'EMAIL_VERIFICATION',
      createdAt: t0,
      expiresAt: new Date(t0.getTime() + 3_600_000),
    });
    await expect(service.validateAndConsumePasswordResetToken(emailRaw)).rejects.toThrow(
      InvalidResetTokenError
    );

    // 2. Revoked token (superseded by reissue) cannot be consumed
    const revokedIssued = await service.issuePasswordResetToken(user.id);
    clock = new Date(t0.getTime() + 1_000);
    const activeIssued = await service.issuePasswordResetToken(user.id);

    await expect(
      service.validateAndConsumePasswordResetToken(revokedIssued.rawToken)
    ).rejects.toThrow(InvalidResetTokenError);

    // 3. Exact expiry boundary (now === expiresAt) and post-expiry cannot be consumed
    const expiringIssued = await service.issuePasswordResetToken(user.id);
    // Re-issue superseded activeIssued; now test expiringIssued at exact expiry
    clock = expiringIssued.expiresAt;
    await expect(
      service.validateAndConsumePasswordResetToken(expiringIssued.rawToken)
    ).rejects.toThrow(InvalidResetTokenError);

    clock = new Date(expiringIssued.expiresAt.getTime() + 1000);
    await expect(
      service.validateAndConsumePasswordResetToken(expiringIssued.rawToken)
    ).rejects.toThrow(InvalidResetTokenError);

    const stillUnused = await prisma.authToken.findUnique({
      where: { tokenHash: testHashToken(expiringIssued.rawToken) },
    });
    expect(stillUnused.usedAt).toBeNull();

    // 4. Fresh valid token consumes once, second attempt (used) fails
    clock = new Date(t0.getTime() + 10_000);
    const freshIssued = await service.issuePasswordResetToken(user.id);
    clock = new Date(t0.getTime() + 60_000);

    const consumed = await service.validateAndConsumePasswordResetToken(freshIssued.rawToken);
    expect(consumed.userId).toBe(user.id);
    expect(consumed.consumedAt.toISOString()).toBe(clock.toISOString());

    await expect(
      service.validateAndConsumePasswordResetToken(freshIssued.rawToken)
    ).rejects.toThrow(InvalidResetTokenError);

    // Verify passwordHash, emailVerifiedAt, and sessions remain untouched
    const persistedUser = await prisma.user.findUnique({ where: { id: user.id } });
    expect(persistedUser.passwordHash).toBe(user.passwordHash);
    expect(persistedUser.emailVerifiedAt).toBeNull();
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(0);

    // Unused variable check for activeIssued
    expect(activeIssued.rawToken).toBeDefined();
  });

  test('concurrent consumption: only one consumer succeeds for the same reset token', async () => {
    const user = await createTrackedUser();
    const service = createPasswordRecoveryService({
      prisma,
      generateToken: testGenerateToken,
      hashToken: testHashToken,
    });

    const issued = await service.issuePasswordResetToken(user.id);

    const attempts = Array.from({ length: 5 }, () =>
      service.validateAndConsumePasswordResetToken(issued.rawToken)
    );
    const results = await Promise.allSettled(attempts);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(4);
    for (const r of rejected) {
      expect(r.reason).toBeInstanceOf(InvalidResetTokenError);
    }

    const row = await prisma.authToken.findUnique({
      where: { tokenHash: testHashToken(issued.rawToken) },
    });
    expect(row.usedAt).not.toBeNull();
  });

  test('concurrent issuance for the same user serializes via row lock and leaves at most one outstanding reset token', async () => {
    const user = await createTrackedUser();
    const service = createPasswordRecoveryService({
      prisma,
      generateToken: testGenerateToken,
      hashToken: testHashToken,
    });

    const issuedResults = await Promise.all(
      Array.from({ length: 6 }, () => service.issuePasswordResetToken(user.id))
    );

    expect(issuedResults.every((r) => r && typeof r.rawToken === 'string')).toBe(true);

    const allTokens = await prisma.authToken.findMany({
      where: { userId: user.id, type: 'PASSWORD_RESET' },
    });
    expect(allTokens).toHaveLength(6);

    const outstanding = allTokens.filter((t) => t.usedAt === null && t.revokedAt === null);
    const revoked = allTokens.filter((t) => t.revokedAt !== null);

    expect(outstanding).toHaveLength(1);
    expect(revoked).toHaveLength(5);

    // Only the single outstanding raw token can be consumed
    const consumeOutcomes = await Promise.allSettled(
      issuedResults.map((item) => service.validateAndConsumePasswordResetToken(item.rawToken))
    );
    const succeeded = consumeOutcomes.filter((r) => r.status === 'fulfilled');
    expect(succeeded).toHaveLength(1);
    expect(succeeded[0].value.tokenId).toBe(outstanding[0].id);
  });

  test('different users do not interfere with each other tokens', async () => {
    const userA = await createTrackedUser();
    const userB = await createTrackedUser();
    const service = createPasswordRecoveryService({
      prisma,
      generateToken: testGenerateToken,
      hashToken: testHashToken,
    });

    const tokenA1 = await service.issuePasswordResetToken(userA.id);
    const tokenB1 = await service.issuePasswordResetToken(userB.id);

    // Reissuing for User A must not revoke User B's token
    const tokenA2 = await service.issuePasswordResetToken(userA.id);

    const rowB1 = await prisma.authToken.findUnique({
      where: { tokenHash: testHashToken(tokenB1.rawToken) },
    });
    expect(rowB1.revokedAt).toBeNull();
    expect(rowB1.usedAt).toBeNull();

    // User A's first token was revoked, second works; User B's token works
    await expect(service.validateAndConsumePasswordResetToken(tokenA1.rawToken)).rejects.toThrow(
      InvalidResetTokenError
    );

    const consumedA2 = await service.validateAndConsumePasswordResetToken(tokenA2.rawToken);
    const consumedB1 = await service.validateAndConsumePasswordResetToken(tokenB1.rawToken);

    expect(consumedA2.userId).toBe(userA.id);
    expect(consumedB1.userId).toBe(userB.id);
  });

  test('failed issuance and consumption transactions roll back cleanly without partial token state', async () => {
    const user = await createTrackedUser();
    const fixedToken = testGenerateToken();

    // 1. Create an initial valid token using fixedToken
    const firstService = createPasswordRecoveryService({
      prisma,
      generateToken: () => fixedToken,
      hashToken: testHashToken,
    });
    await firstService.issuePasswordResetToken(user.id);

    // 2. Attempt a second issuance that returns the SAME token so INSERT fails on uq_auth_tokens_token_hash
    //    AFTER tx.authToken.updateMany has executed inside the transaction.
    await expect(firstService.issuePasswordResetToken(user.id)).rejects.toMatchObject({
      code: PASSWORD_RECOVERY_ERROR_CODES.DATABASE_ERROR,
    });

    // Verify rollback: original token must still be unrevoked, and still only 1 token row exists
    const tokensAfterFailedIssuance = await prisma.authToken.findMany({
      where: { userId: user.id, type: 'PASSWORD_RESET' },
    });
    expect(tokensAfterFailedIssuance).toHaveLength(1);
    expect(tokensAfterFailedIssuance[0].revokedAt).toBeNull();
    expect(tokensAfterFailedIssuance[0].usedAt).toBeNull();

    // 3. Verify consumption rollback when used inside an outer $transaction that aborts
    await expect(
      prisma.$transaction(async (tx) => {
        const consumed = await firstService.validateAndConsumePasswordResetToken(fixedToken, {
          tx,
        });
        expect(consumed.userId).toBe(user.id);
        throw new Error('Simulated downstream failure after token consumption');
      })
    ).rejects.toThrow('Simulated downstream failure after token consumption');

    const tokenAfterRollback = await prisma.authToken.findUnique({
      where: { id: tokensAfterFailedIssuance[0].id },
    });
    expect(tokenAfterRollback.usedAt).toBeNull();
  });
});
