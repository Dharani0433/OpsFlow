import crypto from 'crypto';
import { hashPassword } from '../../src/utils/password.js';
import { generateToken, hashToken } from '../../src/utils/token.js';
import {
  revokeAllUserSessions,
  lockUserRowForAuth,
} from '../../src/services/session.service.js';
import { setupTestDatabase, disconnectTestDatabase } from './helpers/testDatabase.js';
import {
  cleanTrackedRecords,
  verifyNoUnexpectedPreExistingRecords,
  verifyAllTablesEmpty,
  trackRecord,
} from './helpers/cleanup.js';

function uniqueTag() {
  return crypto.randomBytes(4).toString('hex').toLowerCase();
}

describe('Shared Session Revocation PostgreSQL Integration Tests (AUTH-SESSION-001)', () => {
  let prisma;

  beforeAll(async () => {
    prisma = await setupTestDatabase();
    await verifyNoUnexpectedPreExistingRecords(prisma);
  });

  afterEach(async () => {
    await cleanTrackedRecords(prisma);
  });

  afterAll(async () => {
    const errors = [];
    try {
      await cleanTrackedRecords(prisma);
      await verifyAllTablesEmpty(prisma);
    } catch (err) {
      errors.push(err);
    } finally {
      try {
        await disconnectTestDatabase();
      } catch (err) {
        errors.push(err);
      }
    }
    if (errors.length > 0) {
      throw new Error(errors.map((e) => e?.message || String(e)).join('\n'));
    }
  });

  async function createUserFixture(tag) {
    const hash = await hashPassword('SessionTestPass123!');
    const user = await prisma.user.create({
      data: {
        fullName: `Session User ${tag}`,
        email: `session.${tag}@example.test`,
        passwordHash: hash,
      },
    });
    trackRecord('users', user.id);
    return user;
  }

  async function createSessionFixture(userId, { createdAt, expiresAt, revokedAt = null }) {
    const session = await prisma.session.create({
      data: {
        userId,
        tokenHash: hashToken(generateToken()),
        ...(createdAt ? { createdAt } : {}),
        expiresAt,
        revokedAt,
      },
    });
    trackRecord('sessions', session.id);
    return session;
  }

  test('revokeAllUserSessions revokes active and expired unrevoked sessions, preserves previously revoked timestamps, and isolates other users', async () => {
    const userA = await createUserFixture(uniqueTag());
    const userB = await createUserFixture(uniqueTag());

    const priorRevokedAt = new Date('2026-01-01T00:00:00.000Z');
    const revokeTimestamp = new Date('2026-12-06T12:00:00.000Z');
    const futureExpiry = new Date(Date.now() + 86400000);
    const pastCreatedAt = new Date(Date.now() - 172800000);
    const pastExpiry = new Date(Date.now() - 86400000);

    const active1 = await createSessionFixture(userA.id, { expiresAt: futureExpiry });
    const active2 = await createSessionFixture(userA.id, { expiresAt: futureExpiry });
    const expiredUnrevoked = await createSessionFixture(userA.id, {
      createdAt: pastCreatedAt,
      expiresAt: pastExpiry,
    });
    const alreadyRevoked = await createSessionFixture(userA.id, {
      expiresAt: futureExpiry,
      revokedAt: priorRevokedAt,
    });
    const otherUserSession = await createSessionFixture(userB.id, { expiresAt: futureExpiry });

    const outcome = await prisma.$transaction(async (tx) => {
      await lockUserRowForAuth(tx, userA.id);
      return revokeAllUserSessions(userA.id, { revokedAt: revokeTimestamp, tx });
    });

    expect(outcome).toEqual({ count: 3 });

    const refreshedActive1 = await prisma.session.findUnique({ where: { id: active1.id } });
    const refreshedActive2 = await prisma.session.findUnique({ where: { id: active2.id } });
    const refreshedExpired = await prisma.session.findUnique({ where: { id: expiredUnrevoked.id } });
    const refreshedAlready = await prisma.session.findUnique({ where: { id: alreadyRevoked.id } });
    const refreshedOther = await prisma.session.findUnique({ where: { id: otherUserSession.id } });

    expect(refreshedActive1.revokedAt).toEqual(revokeTimestamp);
    expect(refreshedActive2.revokedAt).toEqual(revokeTimestamp);
    expect(refreshedExpired.revokedAt).toEqual(revokeTimestamp);
    expect(refreshedAlready.revokedAt).toEqual(priorRevokedAt);
    expect(refreshedOther.revokedAt).toBeNull();
  });

  test('returns { count: 0 } when user has no unrevoked sessions and rolls back enclosing transaction on failure', async () => {
    const user = await createUserFixture(uniqueTag());
    const active = await createSessionFixture(user.id, {
      expiresAt: new Date(Date.now() + 86400000),
    });

    // Zero matching sessions for user with only already-revoked sessions or fresh user
    const emptyUser = await createUserFixture(uniqueTag());
    const zeroOutcome = await prisma.$transaction(async (tx) =>
      revokeAllUserSessions(emptyUser.id, { tx })
    );
    expect(zeroOutcome).toEqual({ count: 0 });

    // Enclosing transaction failure rolls back session revocation atomically
    await expect(
      prisma.$transaction(async (tx) => {
        const res = await revokeAllUserSessions(user.id, { tx });
        expect(res).toEqual({ count: 1 });
        throw new Error('Simulated password reset failure after session revocation');
      })
    ).rejects.toThrow('Simulated password reset failure after session revocation');

    const stillActive = await prisma.session.findUnique({ where: { id: active.id } });
    expect(stillActive.revokedAt).toBeNull();
  });
});
