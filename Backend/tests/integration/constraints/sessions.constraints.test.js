import crypto from 'crypto';
import { setupTestDatabase, disconnectTestDatabase } from '../helpers/testDatabase.js';
import {
  cleanTrackedRecords,
  verifyNoUnexpectedPreExistingRecords,
  verifyAllTablesEmpty,
  trackRecord,
  untrackRecord,
} from '../helpers/cleanup.js';
import {
  createUserFixture,
  createSessionFixture,
  generateTokenHash,
} from '../helpers/fixtures.js';

describe('Session Model Constraint & Integrity Integration Tests (Milestone B3.8.5)', () => {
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

  test('duplicate tokenHash is rejected by uq_sessions_token_hash unique constraint (P2002 / 23505)', async () => {
    const user = await createUserFixture(prisma);
    const tokenHash = generateTokenHash();

    await createSessionFixture(prisma, {
      userId: user.id,
      tokenHash,
    });

    const user2 = await createUserFixture(prisma);
    await expect(
      createSessionFixture(prisma, {
        userId: user2.id,
        tokenHash,
      })
    ).rejects.toThrow();

    const id2 = crypto.randomUUID();
    let pgError = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "sessions" ("id", "user_id", "token_hash", "created_at", "expires_at", "last_used_at")
        VALUES (${id2}::uuid, ${user2.id}::uuid, ${tokenHash}, NOW(), NOW() + interval '1 day', NOW());
      `;
    } catch (err) {
      pgError = err;
    }
    expect(pgError).not.toBeNull();
    expect(pgError.message || pgError.code).toMatch(/uq_sessions_token_hash|unique constraint|23505|P2002/i);
  });

  test('nonexistent userId is rejected by sessions_user_id_fkey foreign key (P2003 / 23503)', async () => {
    const nonExistentUserId = crypto.randomUUID();
    const tokenHash = generateTokenHash();

    let error = null;
    try {
      await prisma.session.create({
        data: {
          userId: nonExistentUserId,
          tokenHash,
          expiresAt: new Date(Date.now() + 3600000),
        },
      });
    } catch (err) {
      error = err;
    }
    expect(error).not.toBeNull();
    expect(error.code || error.message).toMatch(/P2003|sessions_user_id_fkey|23503|foreign key/i);
  });

  test('token hashes shorter or longer than 64 characters are rejected (23514)', async () => {
    const user = await createUserFixture(prisma);

    // 63 chars (too short)
    const shortHash = 'a'.repeat(63);
    const id1 = crypto.randomUUID();
    let shortError = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "sessions" ("id", "user_id", "token_hash", "created_at", "expires_at", "last_used_at")
        VALUES (${id1}::uuid, ${user.id}::uuid, ${shortHash}, NOW(), NOW() + interval '1 day', NOW());
      `;
    } catch (err) {
      shortError = err;
    }
    expect(shortError).not.toBeNull();
    expect(shortError.message).toMatch(/chk_sessions_token_hash_format|23514/i);

    // 65 chars (too long)
    const longHash = 'a'.repeat(65);
    const id2 = crypto.randomUUID();
    let longError = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "sessions" ("id", "user_id", "token_hash", "created_at", "expires_at", "last_used_at")
        VALUES (${id2}::uuid, ${user.id}::uuid, ${longHash}, NOW(), NOW() + interval '1 day', NOW());
      `;
    } catch (err) {
      longError = err;
    }
    expect(longError).not.toBeNull();
    expect(longError.message).toMatch(/chk_sessions_token_hash_format|23514/i);
  });

  test('uppercase hexadecimal and non-hexadecimal token hashes are rejected (23514)', async () => {
    const user = await createUserFixture(prisma);

    // Uppercase hex
    const upperHex = 'A'.repeat(64);
    const id1 = crypto.randomUUID();
    let upperError = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "sessions" ("id", "user_id", "token_hash", "created_at", "expires_at", "last_used_at")
        VALUES (${id1}::uuid, ${user.id}::uuid, ${upperHex}, NOW(), NOW() + interval '1 day', NOW());
      `;
    } catch (err) {
      upperError = err;
    }
    expect(upperError).not.toBeNull();
    expect(upperError.message).toMatch(/chk_sessions_token_hash_format|23514/i);

    // Non-hex characters (e.g. 'g')
    const nonHex = 'g'.repeat(64);
    const id2 = crypto.randomUUID();
    let nonHexError = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "sessions" ("id", "user_id", "token_hash", "created_at", "expires_at", "last_used_at")
        VALUES (${id2}::uuid, ${user.id}::uuid, ${nonHex}, NOW(), NOW() + interval '1 day', NOW());
      `;
    } catch (err) {
      nonHexError = err;
    }
    expect(nonHexError).not.toBeNull();
    expect(nonHexError.message).toMatch(/chk_sessions_token_hash_format|23514/i);
  });

  test('expiresAt earlier than createdAt is rejected by chk_sessions_expiration (23514)', async () => {
    const user = await createUserFixture(prisma);
    const id = crypto.randomUUID();
    const tokenHash = generateTokenHash();

    let error = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "sessions" ("id", "user_id", "token_hash", "created_at", "expires_at", "last_used_at")
        VALUES (${id}::uuid, ${user.id}::uuid, ${tokenHash}, NOW(), NOW() - interval '1 hour', NOW());
      `;
    } catch (err) {
      error = err;
    }
    expect(error).not.toBeNull();
    expect(error.message).toMatch(/chk_sessions_expiration|23514/i);
  });

  test('expiresAt equal to createdAt is rejected by chk_sessions_expiration (23514)', async () => {
    const user = await createUserFixture(prisma);
    const id = crypto.randomUUID();
    const tokenHash = generateTokenHash();

    let error = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "sessions" ("id", "user_id", "token_hash", "created_at", "expires_at", "last_used_at")
        VALUES (${id}::uuid, ${user.id}::uuid, ${tokenHash}, NOW(), NOW(), NOW());
      `;
    } catch (err) {
      error = err;
    }
    expect(error).not.toBeNull();
    expect(error.message).toMatch(/chk_sessions_expiration|23514/i);
  });

  test('valid session records are accepted', async () => {
    const user = await createUserFixture(prisma);
    const session = await createSessionFixture(prisma, {
      userId: user.id,
    });

    expect(session.id).toBeDefined();
    expect(session.userId).toBe(user.id);
    expect(session.expiresAt.getTime()).toBeGreaterThan(session.createdAt.getTime());
  });

  test('cascading deletion: deleting an eligible user automatically cascades to their sessions (ON DELETE CASCADE)', async () => {
    const user = await createUserFixture(prisma);
    const session = await createSessionFixture(prisma, { userId: user.id });

    expect(session.id).toBeDefined();

    // Deleting user should cascade and delete session
    await prisma.user.delete({ where: { id: user.id } });
    untrackRecord('users', user.id);
    untrackRecord('sessions', session.id);

    const lookupSession = await prisma.session.findUnique({
      where: { id: session.id },
    });
    expect(lookupSession).toBeNull();
  });
});
