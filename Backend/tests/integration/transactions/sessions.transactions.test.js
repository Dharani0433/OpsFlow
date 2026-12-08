import crypto from 'crypto';
import { setupTestDatabase, disconnectTestDatabase } from '../helpers/testDatabase.js';
import {
  cleanTrackedRecords,
  verifyNoUnexpectedPreExistingRecords,
  verifyAllTablesEmpty,
  trackRecord,
} from '../helpers/cleanup.js';
import {
  createUserFixture,
  createSessionFixture,
  generateTokenHash,
} from '../helpers/fixtures.js';

describe('Session Transaction & Lifecycle Integration Tests (Milestone B3.8.6)', () => {
  let prisma;

  beforeAll(async () => {
    prisma = await setupTestDatabase();
    await verifyNoUnexpectedPreExistingRecords(prisma);
  });

  afterEach(async () => {
    await cleanTrackedRecords(prisma);
  });

  afterAll(async () => {
    await cleanTrackedRecords(prisma);
    await verifyAllTablesEmpty(prisma);
    await disconnectTestDatabase();
  });

  /**
   * Helper simulating active session lookup:
   * Requires:
   * - Matching tokenHash
   * - revokedAt IS NULL
   * - expiresAt > currentTimestamp
   */
  async function findActiveSessionByTokenHash(client, tokenHash, asOfTime = new Date()) {
    return await client.session.findFirst({
      where: {
        tokenHash,
        revokedAt: null,
        expiresAt: { gt: asOfTime },
      },
    });
  }

  test('multiple valid sessions can belong to the same user', async () => {
    const user = await createUserFixture(prisma);

    const s1 = await createSessionFixture(prisma, { userId: user.id });
    const s2 = await createSessionFixture(prisma, { userId: user.id });
    const s3 = await createSessionFixture(prisma, { userId: user.id });

    const userSessions = await prisma.session.findMany({ where: { userId: user.id } });
    expect(userSessions.length).toBe(3);

    const activeSession1 = await findActiveSessionByTokenHash(prisma, s1.tokenHash);
    const activeSession2 = await findActiveSessionByTokenHash(prisma, s2.tokenHash);
    const activeSession3 = await findActiveSessionByTokenHash(prisma, s3.tokenHash);

    expect(activeSession1).not.toBeNull();
    expect(activeSession2).not.toBeNull();
    expect(activeSession3).not.toBeNull();
  });

  test('revoking one session does not revoke unrelated sessions of that user', async () => {
    const user = await createUserFixture(prisma);

    const s1 = await createSessionFixture(prisma, { userId: user.id });
    const s2 = await createSessionFixture(prisma, { userId: user.id });

    // Revoke s1
    const revokeTime = new Date();
    await prisma.session.update({
      where: { id: s1.id },
      data: { revokedAt: revokeTime },
    });

    const activeS1 = await findActiveSessionByTokenHash(prisma, s1.tokenHash);
    const activeS2 = await findActiveSessionByTokenHash(prisma, s2.tokenHash);

    expect(activeS1).toBeNull(); // s1 is revoked
    expect(activeS2).not.toBeNull(); // s2 remains active
    expect(activeS2.id).toBe(s2.id);
  });

  test('revoking all sessions for one user does not affect another user sessions', async () => {
    const userA = await createUserFixture(prisma);
    const userB = await createUserFixture(prisma);

    const sessionA1 = await createSessionFixture(prisma, { userId: userA.id });
    const sessionA2 = await createSessionFixture(prisma, { userId: userA.id });
    const sessionB1 = await createSessionFixture(prisma, { userId: userB.id });
    const sessionB2 = await createSessionFixture(prisma, { userId: userB.id });

    // Revoke all sessions for userA
    const revokeTime = new Date();
    await prisma.session.updateMany({
      where: { userId: userA.id, revokedAt: null },
      data: { revokedAt: revokeTime },
    });

    // User A sessions should be revoked
    const activeA1 = await findActiveSessionByTokenHash(prisma, sessionA1.tokenHash);
    const activeA2 = await findActiveSessionByTokenHash(prisma, sessionA2.tokenHash);
    expect(activeA1).toBeNull();
    expect(activeA2).toBeNull();

    // User B sessions must remain active
    const activeB1 = await findActiveSessionByTokenHash(prisma, sessionB1.tokenHash);
    const activeB2 = await findActiveSessionByTokenHash(prisma, sessionB2.tokenHash);
    expect(activeB1).not.toBeNull();
    expect(activeB2).not.toBeNull();
  });

  test('session revocation and a related database operation commit atomically', async () => {
    const user = await createUserFixture(prisma);
    const session = await createSessionFixture(prisma, { userId: user.id });

    const revokeTime = new Date();
    const updatedName = 'Updated User Name During Logout';

    await prisma.$transaction(async (tx) => {
      // 1. Revoke session
      await tx.session.update({
        where: { id: session.id },
        data: { revokedAt: revokeTime },
      });

      // 2. Update user profile/timestamp in same transaction
      await tx.user.update({
        where: { id: user.id },
        data: { fullName: updatedName },
      });
    });

    const persistedSession = await prisma.session.findUnique({ where: { id: session.id } });
    const persistedUser = await prisma.user.findUnique({ where: { id: user.id } });

    expect(persistedSession.revokedAt).not.toBeNull();
    expect(persistedUser.fullName).toBe(updatedName);
  });

  test('rollback: failure in session revocation transaction restores previous state', async () => {
    const user = await createUserFixture(prisma);
    const session = await createSessionFixture(prisma, { userId: user.id });
    const originalName = user.fullName;

    let error = null;
    try {
      await prisma.$transaction(async (tx) => {
        await tx.session.update({
          where: { id: session.id },
          data: { revokedAt: new Date() },
        });

        // Injected failure
        throw new Error('Simulated failure during atomic logout transaction');
      });
    } catch (err) {
      error = err;
    }

    expect(error).not.toBeNull();
    expect(error.message).toBe('Simulated failure during atomic logout transaction');

    // Session must remain active and unrevoked
    const persistedSession = await prisma.session.findUnique({ where: { id: session.id } });
    expect(persistedSession.revokedAt).toBeNull();

    const activeSession = await findActiveSessionByTokenHash(prisma, session.tokenHash);
    expect(activeSession).not.toBeNull();
  });

  test('conditional session lookup excludes expired and revoked sessions', async () => {
    const user = await createUserFixture(prisma);
    const now = Date.now();

    // 1. Active session
    const active = await createSessionFixture(prisma, {
      userId: user.id,
      expiresAt: new Date(now + 3600000),
    });

    // 2. Revoked session
    const revoked = await createSessionFixture(prisma, {
      userId: user.id,
      expiresAt: new Date(now + 3600000),
      revokedAt: new Date(now - 1000),
    });

    // 3. Expired session
    const expired = await createSessionFixture(prisma, {
      userId: user.id,
      expiresAt: new Date(now + 10000), // expired relative to query
    });

    const queryTime = new Date(now + 20000);

    const foundActive = await findActiveSessionByTokenHash(prisma, active.tokenHash, queryTime);
    const foundRevoked = await findActiveSessionByTokenHash(prisma, revoked.tokenHash, queryTime);
    const foundExpired = await findActiveSessionByTokenHash(prisma, expired.tokenHash, queryTime);

    expect(foundActive).not.toBeNull();
    expect(foundActive.id).toBe(active.id);

    expect(foundRevoked).toBeNull();
    expect(foundExpired).toBeNull();
  });
});
