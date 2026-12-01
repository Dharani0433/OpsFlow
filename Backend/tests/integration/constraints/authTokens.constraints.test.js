import crypto from 'crypto';
import { setupTestDatabase, disconnectTestDatabase } from '../helpers/testDatabase.js';
import {
  cleanTrackedRecords,
  verifyNoUnexpectedPreExistingRecords,
  verifyAllTablesEmpty,
  untrackRecord,
} from '../helpers/cleanup.js';
import {
  createUserFixture,
  createAuthTokenFixture,
  generateTokenHash,
} from '../helpers/fixtures.js';

describe('AuthToken Model Constraint & Integrity Integration Tests (Milestone B3.8.5)', () => {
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

  test('duplicate tokenHash is rejected by uq_auth_tokens_token_hash unique constraint (P2002 / 23505)', async () => {
    const user = await createUserFixture(prisma);
    const tokenHash = generateTokenHash();

    await createAuthTokenFixture(prisma, {
      userId: user.id,
      tokenHash,
      type: 'EMAIL_VERIFICATION',
    });

    const user2 = await createUserFixture(prisma);
    await expect(
      createAuthTokenFixture(prisma, {
        userId: user2.id,
        tokenHash,
        type: 'PASSWORD_RESET',
      })
    ).rejects.toThrow();

    const id2 = crypto.randomUUID();
    let pgError = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "auth_tokens" ("id", "user_id", "token_hash", "type", "created_at", "expires_at")
        VALUES (${id2}::uuid, ${user2.id}::uuid, ${tokenHash}, 'PASSWORD_RESET'::"auth_token_type", NOW(), NOW() + interval '1 hour');
      `;
    } catch (err) {
      pgError = err;
    }
    expect(pgError).not.toBeNull();
    expect(pgError.message || pgError.code).toMatch(/uq_auth_tokens_token_hash|unique constraint|23505|P2002/i);
  });

  test('nonexistent userId is rejected by auth_tokens_user_id_fkey foreign key (P2003 / 23503)', async () => {
    const nonExistentUserId = crypto.randomUUID();
    const tokenHash = generateTokenHash();

    let error = null;
    try {
      await prisma.authToken.create({
        data: {
          userId: nonExistentUserId,
          tokenHash,
          type: 'EMAIL_VERIFICATION',
          expiresAt: new Date(Date.now() + 3600000),
        },
      });
    } catch (err) {
      error = err;
    }
    expect(error).not.toBeNull();
    expect(error.code || error.message).toMatch(/P2003|auth_tokens_user_id_fkey|23503|foreign key/i);
  });

  test('invalid token type is rejected by auth_token_type enum (22P02)', async () => {
    const user = await createUserFixture(prisma);
    const id = crypto.randomUUID();
    const tokenHash = generateTokenHash();

    let error = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "auth_tokens" ("id", "user_id", "token_hash", "type", "created_at", "expires_at")
        VALUES (${id}::uuid, ${user.id}::uuid, ${tokenHash}, 'MAGIC_LINK'::"auth_token_type", NOW(), NOW() + interval '1 hour');
      `;
    } catch (err) {
      error = err;
    }
    expect(error).not.toBeNull();
    expect(error.message).toMatch(/invalid input value for enum auth_token_type|22P02/i);
  });

  test('invalid token hash length and format are rejected (23514)', async () => {
    const user = await createUserFixture(prisma);

    // Short (63 chars)
    const shortHash = 'b'.repeat(63);
    const id1 = crypto.randomUUID();
    let shortError = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "auth_tokens" ("id", "user_id", "token_hash", "type", "created_at", "expires_at")
        VALUES (${id1}::uuid, ${user.id}::uuid, ${shortHash}, 'EMAIL_VERIFICATION'::"auth_token_type", NOW(), NOW() + interval '1 hour');
      `;
    } catch (err) {
      shortError = err;
    }
    expect(shortError).not.toBeNull();
    expect(shortError.message).toMatch(/chk_auth_tokens_token_hash_format|23514/i);

    // Uppercase hex (64 chars)
    const upperHash = 'B'.repeat(64);
    const id2 = crypto.randomUUID();
    let upperError = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "auth_tokens" ("id", "user_id", "token_hash", "type", "created_at", "expires_at")
        VALUES (${id2}::uuid, ${user.id}::uuid, ${upperHash}, 'PASSWORD_RESET'::"auth_token_type", NOW(), NOW() + interval '1 hour');
      `;
    } catch (err) {
      upperError = err;
    }
    expect(upperError).not.toBeNull();
    expect(upperError.message).toMatch(/chk_auth_tokens_token_hash_format|23514/i);
  });

  test('expiresAt earlier than or equal to createdAt is rejected by chk_auth_tokens_expiration (23514)', async () => {
    const user = await createUserFixture(prisma);
    const tokenHash = generateTokenHash();

    // Earlier
    const id1 = crypto.randomUUID();
    let earlierError = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "auth_tokens" ("id", "user_id", "token_hash", "type", "created_at", "expires_at")
        VALUES (${id1}::uuid, ${user.id}::uuid, ${tokenHash}, 'EMAIL_VERIFICATION'::"auth_token_type", NOW(), NOW() - interval '10 minutes');
      `;
    } catch (err) {
      earlierError = err;
    }
    expect(earlierError).not.toBeNull();
    expect(earlierError.message).toMatch(/chk_auth_tokens_expiration|23514/i);

    // Equal
    const id2 = crypto.randomUUID();
    let equalError = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "auth_tokens" ("id", "user_id", "token_hash", "type", "created_at", "expires_at")
        VALUES (${id2}::uuid, ${user.id}::uuid, ${tokenHash}, 'EMAIL_VERIFICATION'::"auth_token_type", NOW(), NOW());
      `;
    } catch (err) {
      equalError = err;
    }
    expect(equalError).not.toBeNull();
    expect(equalError.message).toMatch(/chk_auth_tokens_expiration|23514/i);
  });

  test('valid EMAIL_VERIFICATION and PASSWORD_RESET records are accepted', async () => {
    const user = await createUserFixture(prisma);

    const emailToken = await createAuthTokenFixture(prisma, {
      userId: user.id,
      type: 'EMAIL_VERIFICATION',
    });

    const resetToken = await createAuthTokenFixture(prisma, {
      userId: user.id,
      type: 'PASSWORD_RESET',
    });

    expect(emailToken.id).toBeDefined();
    expect(emailToken.type).toBe('EMAIL_VERIFICATION');
    expect(resetToken.id).toBeDefined();
    expect(resetToken.type).toBe('PASSWORD_RESET');
  });

  test('cascading deletion: deleting an eligible user automatically cascades to their auth tokens (ON DELETE CASCADE)', async () => {
    const user = await createUserFixture(prisma);
    const token = await createAuthTokenFixture(prisma, { userId: user.id });

    expect(token.id).toBeDefined();

    await prisma.user.delete({ where: { id: user.id } });
    untrackRecord('users', user.id);
    untrackRecord('authTokens', token.id);

    const lookupToken = await prisma.authToken.findUnique({
      where: { id: token.id },
    });
    expect(lookupToken).toBeNull();
  });
});
