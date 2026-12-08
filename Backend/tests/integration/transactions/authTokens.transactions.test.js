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
  createAuthTokenFixture,
  generateTokenHash,
} from '../helpers/fixtures.js';

describe('AuthToken Transaction & Conditional Consumption Tests (Milestone B3.8.6)', () => {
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
   * Authoritative conditional token consumption pattern:
   * Uses an atomic single-statement conditional update:
   * WHERE id = :id AND type = :type AND used_at IS NULL AND revoked_at IS NULL AND expires_at > :now
   * SET used_at = :now
   *
   * Returns true if count === 1, or false if already used, expired, revoked, or wrong type.
   */
  async function consumeAuthTokenConditionally(client, { id, type, consumptionTime = new Date() }) {
    const result = await client.authToken.updateMany({
      where: {
        id,
        type,
        usedAt: null,
        revokedAt: null,
        expiresAt: { gt: consumptionTime },
      },
      data: {
        usedAt: consumptionTime,
      },
    });

    return result.count === 1;
  }

  test('valid unused EMAIL_VERIFICATION and PASSWORD_RESET tokens can be consumed atomically', async () => {
    const user = await createUserFixture(prisma);

    const emailToken = await createAuthTokenFixture(prisma, {
      userId: user.id,
      type: 'EMAIL_VERIFICATION',
      expiresAt: new Date(Date.now() + 3600000),
    });

    const resetToken = await createAuthTokenFixture(prisma, {
      userId: user.id,
      type: 'PASSWORD_RESET',
      expiresAt: new Date(Date.now() + 3600000),
    });

    const consumedEmail = await consumeAuthTokenConditionally(prisma, {
      id: emailToken.id,
      type: 'EMAIL_VERIFICATION',
    });
    expect(consumedEmail).toBe(true);

    const consumedReset = await consumeAuthTokenConditionally(prisma, {
      id: resetToken.id,
      type: 'PASSWORD_RESET',
    });
    expect(consumedReset).toBe(true);

    // Verify database state updated
    const updatedEmail = await prisma.authToken.findUnique({ where: { id: emailToken.id } });
    const updatedReset = await prisma.authToken.findUnique({ where: { id: resetToken.id } });
    expect(updatedEmail.usedAt).not.toBeNull();
    expect(updatedReset.usedAt).not.toBeNull();
  });

  test('replay prevention: previously consumed token cannot be consumed a second time', async () => {
    const user = await createUserFixture(prisma);
    const token = await createAuthTokenFixture(prisma, {
      userId: user.id,
      type: 'EMAIL_VERIFICATION',
      expiresAt: new Date(Date.now() + 3600000),
    });

    const firstAttempt = await consumeAuthTokenConditionally(prisma, {
      id: token.id,
      type: 'EMAIL_VERIFICATION',
    });
    expect(firstAttempt).toBe(true);

    // Second consumption attempt must be rejected
    const secondAttempt = await consumeAuthTokenConditionally(prisma, {
      id: token.id,
      type: 'EMAIL_VERIFICATION',
    });
    expect(secondAttempt).toBe(false);
  });

  test('expired token cannot be consumed', async () => {
    const user = await createUserFixture(prisma);
    const now = Date.now();
    const token = await createAuthTokenFixture(prisma, {
      userId: user.id,
      type: 'PASSWORD_RESET',
      expiresAt: new Date(now + 10000), // expires in 10s
    });

    // Attempt consumption with timestamp past expiresAt
    const consumptionTime = new Date(now + 20000); // 20s later
    const consumed = await consumeAuthTokenConditionally(prisma, {
      id: token.id,
      type: 'PASSWORD_RESET',
      consumptionTime,
    });

    expect(consumed).toBe(false);

    const persisted = await prisma.authToken.findUnique({ where: { id: token.id } });
    expect(persisted.usedAt).toBeNull();
  });

  test('token at exact expiration boundary cannot be consumed (expiresAt must be strictly greater)', async () => {
    const user = await createUserFixture(prisma);
    const now = new Date(Date.now() + 60000);
    const token = await createAuthTokenFixture(prisma, {
      userId: user.id,
      type: 'EMAIL_VERIFICATION',
      expiresAt: now,
    });

    // Consumption timestamp exactly equals expiresAt
    const consumed = await consumeAuthTokenConditionally(prisma, {
      id: token.id,
      type: 'EMAIL_VERIFICATION',
      consumptionTime: now,
    });

    expect(consumed).toBe(false);

    const persisted = await prisma.authToken.findUnique({ where: { id: token.id } });
    expect(persisted.usedAt).toBeNull();
  });

  test('revoked token cannot be consumed', async () => {
    const user = await createUserFixture(prisma);
    const token = await createAuthTokenFixture(prisma, {
      userId: user.id,
      type: 'PASSWORD_RESET',
      revokedAt: new Date(),
    });

    const consumed = await consumeAuthTokenConditionally(prisma, {
      id: token.id,
      type: 'PASSWORD_RESET',
    });

    expect(consumed).toBe(false);

    const persisted = await prisma.authToken.findUnique({ where: { id: token.id } });
    expect(persisted.usedAt).toBeNull();
  });

  test('token cannot be consumed using the wrong token type', async () => {
    const user = await createUserFixture(prisma);
    const token = await createAuthTokenFixture(prisma, {
      userId: user.id,
      type: 'EMAIL_VERIFICATION',
    });

    // Attempt to consume an EMAIL_VERIFICATION token as PASSWORD_RESET
    const consumed = await consumeAuthTokenConditionally(prisma, {
      id: token.id,
      type: 'PASSWORD_RESET',
    });

    expect(consumed).toBe(false);

    const persisted = await prisma.authToken.findUnique({ where: { id: token.id } });
    expect(persisted.usedAt).toBeNull();
  });

  test('unknown token ID cannot be consumed', async () => {
    const bogusId = crypto.randomUUID();
    const consumed = await consumeAuthTokenConditionally(prisma, {
      id: bogusId,
      type: 'EMAIL_VERIFICATION',
    });

    expect(consumed).toBe(false);
  });

  test('concurrent consumption: two racing consumption attempts produce exactly one successful consumer', async () => {
    const user = await createUserFixture(prisma);
    const token = await createAuthTokenFixture(prisma, {
      userId: user.id,
      type: 'EMAIL_VERIFICATION',
      expiresAt: new Date(Date.now() + 3600000),
    });

    const attempt1 = consumeAuthTokenConditionally(prisma, {
      id: token.id,
      type: 'EMAIL_VERIFICATION',
    });

    const attempt2 = consumeAuthTokenConditionally(prisma, {
      id: token.id,
      type: 'EMAIL_VERIFICATION',
    });

    const [res1, res2] = await Promise.all([attempt1, attempt2]);

    // Exactly one must succeed (true) and one must fail (false)
    const successCount = (res1 ? 1 : 0) + (res2 ? 1 : 0);
    expect(successCount).toBe(1);

    const persisted = await prisma.authToken.findUnique({ where: { id: token.id } });
    expect(persisted.usedAt).not.toBeNull();
  });

  test('transaction rollback: failure in subsequent operation rolls back token consumption', async () => {
    const user = await createUserFixture(prisma);
    const token = await createAuthTokenFixture(prisma, {
      userId: user.id,
      type: 'EMAIL_VERIFICATION',
      expiresAt: new Date(Date.now() + 3600000),
    });

    const consumptionTime = new Date();

    let error = null;
    try {
      await prisma.$transaction(async (tx) => {
        // Step 1: Conditionally consume token
        const consumed = await consumeAuthTokenConditionally(tx, {
          id: token.id,
          type: 'EMAIL_VERIFICATION',
          consumptionTime,
        });
        if (!consumed) {
          throw new Error('Token consumption failed');
        }

        // Step 2: Injected failure before committing
        throw new Error('Injected Error: Failure after token consumption');
      });
    } catch (err) {
      error = err;
    }

    expect(error).not.toBeNull();
    expect(error.message).toBe('Injected Error: Failure after token consumption');

    // Token must remain unconsumed in the database
    const persisted = await prisma.authToken.findUnique({ where: { id: token.id } });
    expect(persisted.usedAt).toBeNull();
  });

  test('atomic token consumption and user email verification in the same transaction', async () => {
    const user = await createUserFixture(prisma, { emailVerifiedAt: null });
    const token = await createAuthTokenFixture(prisma, {
      userId: user.id,
      type: 'EMAIL_VERIFICATION',
      expiresAt: new Date(Date.now() + 3600000),
    });

    const verificationTime = new Date();

    await prisma.$transaction(async (tx) => {
      const consumed = await consumeAuthTokenConditionally(tx, {
        id: token.id,
        type: 'EMAIL_VERIFICATION',
        consumptionTime: verificationTime,
      });

      if (!consumed) {
        throw new Error('Failed to consume verification token');
      }

      await tx.user.update({
        where: { id: user.id },
        data: { emailVerifiedAt: verificationTime },
      });
    });

    // Verify both token and user updated atomically
    const updatedToken = await prisma.authToken.findUnique({ where: { id: token.id } });
    const updatedUser = await prisma.user.findUnique({ where: { id: user.id } });

    expect(updatedToken.usedAt).not.toBeNull();
    expect(updatedUser.emailVerifiedAt).not.toBeNull();
    expect(updatedToken.usedAt.toISOString()).toBe(updatedUser.emailVerifiedAt.toISOString());
  });
});
