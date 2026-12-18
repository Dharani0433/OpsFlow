import crypto from 'crypto';
import { setupTestDatabase, disconnectTestDatabase } from '../helpers/testDatabase.js';
import {
  cleanTrackedRecords,
  verifyNoUnexpectedPreExistingRecords,
  verifyAllTablesEmpty,
  trackRecord,
} from '../helpers/cleanup.js';
import { createUserFixture, generateSyntheticPasswordHash } from '../helpers/fixtures.js';

describe('User Model Constraint & Integrity Integration Tests (Milestone B3.8.5)', () => {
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

  test('duplicate email is rejected by uq_users_email unique constraint (P2002 / 23505)', async () => {
    const email = `unique-${Date.now()}@example.test`;
    await createUserFixture(prisma, { email });

    await expect(
      createUserFixture(prisma, { email })
    ).rejects.toThrow();

    // Verify rejection via raw query captures PostgreSQL 23505 unique violation
    const id2 = crypto.randomUUID();
    let pgError = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "users" ("id", "full_name", "email", "password_hash", "created_at", "updated_at")
        VALUES (${id2}::uuid, 'Second User', ${email}, ${generateSyntheticPasswordHash()}, NOW(), NOW());
      `;
    } catch (err) {
      pgError = err;
    }
    expect(pgError).not.toBeNull();
    expect(pgError.message || pgError.code).toMatch(/uq_users_email|unique constraint|23505|P2002/i);
  });

  test('uppercase email is rejected by chk_users_email_lowercase CHECK constraint (23514)', async () => {
    const id = crypto.randomUUID();
    const uppercaseEmail = `UPPERCASE-${Date.now()}@EXAMPLE.TEST`;

    let error = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "users" ("id", "full_name", "email", "password_hash", "created_at", "updated_at")
        VALUES (${id}::uuid, 'Uppercase User', ${uppercaseEmail}, ${generateSyntheticPasswordHash()}, NOW(), NOW());
      `;
    } catch (err) {
      error = err;
    }

    expect(error).not.toBeNull();
    expect(error.message).toMatch(/chk_users_email_lowercase|23514|check constraint/i);
  });

  test('empty full name is rejected by chk_users_full_name_nonempty CHECK constraint (23514)', async () => {
    const id = crypto.randomUUID();
    const email = `empty-name-${Date.now()}@example.test`;

    let error = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "users" ("id", "full_name", "email", "password_hash", "created_at", "updated_at")
        VALUES (${id}::uuid, '', ${email}, ${generateSyntheticPasswordHash()}, NOW(), NOW());
      `;
    } catch (err) {
      error = err;
    }

    expect(error).not.toBeNull();
    expect(error.message).toMatch(/chk_users_full_name_nonempty|23514|check constraint/i);
  });

  test('whitespace-only full name is rejected (spaces, tabs, newlines) (23514)', async () => {
    const testCases = ['   ', '\t\t', '\n\n', ' \t \n '];

    for (const whitespaceName of testCases) {
      const id = crypto.randomUUID();
      const email = `ws-${Date.now()}-${crypto.randomBytes(3).toString('hex')}@example.test`;

      let error = null;
      try {
        await prisma.$executeRaw`
          INSERT INTO "users" ("id", "full_name", "email", "password_hash", "created_at", "updated_at")
          VALUES (${id}::uuid, ${whitespaceName}, ${email}, ${generateSyntheticPasswordHash()}, NOW(), NOW());
        `;
      } catch (err) {
        error = err;
      }

      expect(error).not.toBeNull();
      expect(error.message).toMatch(/chk_users_full_name_nonempty|23514|check constraint/i);
    }
  });

  test('required database fields reject NULL (23502 / NOT NULL violation)', async () => {
    const id = crypto.randomUUID();
    const validEmail = `notnull-${Date.now()}@example.test`;

    // NULL full_name
    let nullNameError = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "users" ("id", "full_name", "email", "password_hash", "created_at", "updated_at")
        VALUES (${id}::uuid, NULL, ${validEmail}, ${generateSyntheticPasswordHash()}, NOW(), NOW());
      `;
    } catch (err) {
      nullNameError = err;
    }
    expect(nullNameError).not.toBeNull();
    expect(nullNameError.message).toMatch(/null value in column "full_name"|23502|not-null constraint/i);

    // NULL email
    let nullEmailError = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "users" ("id", "full_name", "email", "password_hash", "created_at", "updated_at")
        VALUES (${id}::uuid, 'Valid Name', NULL, ${generateSyntheticPasswordHash()}, NOW(), NOW());
      `;
    } catch (err) {
      nullEmailError = err;
    }
    expect(nullEmailError).not.toBeNull();
    expect(nullEmailError.message).toMatch(/null value in column "email"|23502|not-null constraint/i);

    // Nullable password_hash is permitted (v1.2.0 supports Google-only accounts without stored dummy passwords)
    const googleOnlyId = crypto.randomUUID();
    await prisma.$executeRaw`
      INSERT INTO "users" ("id", "full_name", "email", "password_hash", "created_at", "updated_at")
      VALUES (${googleOnlyId}::uuid, 'Google Only User', ${validEmail}, NULL, NOW(), NOW());
    `;
    trackRecord('users', googleOnlyId);
    const createdGoogleOnly = await prisma.user.findUnique({
      where: { id: googleOnlyId },
      select: { id: true, passwordHash: true },
    });
    expect(createdGoogleOnly).toEqual({ id: googleOnlyId, passwordHash: null });
  });

  test('values exceeding existing VARCHAR limits are rejected (22001 / string truncation)', async () => {
    const id = crypto.randomUUID();

    // full_name VARCHAR(100): 101 characters
    const longName = 'A'.repeat(101);
    const validEmail = `trunc-${Date.now()}@example.test`;
    let longNameError = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "users" ("id", "full_name", "email", "password_hash", "created_at", "updated_at")
        VALUES (${id}::uuid, ${longName}, ${validEmail}, ${generateSyntheticPasswordHash()}, NOW(), NOW());
      `;
    } catch (err) {
      longNameError = err;
    }
    expect(longNameError).not.toBeNull();
    expect(longNameError.message).toMatch(/value too long for type character varying\(100\)|22001/i);

    // email VARCHAR(254): 255 characters
    const longEmail = `a${'b'.repeat(240)}@${'c'.repeat(12)}.test`; // 255 chars
    let longEmailError = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "users" ("id", "full_name", "email", "password_hash", "created_at", "updated_at")
        VALUES (${id}::uuid, 'Valid Name', ${longEmail}, ${generateSyntheticPasswordHash()}, NOW(), NOW());
      `;
    } catch (err) {
      longEmailError = err;
    }
    expect(longEmailError).not.toBeNull();
    expect(longEmailError.message).toMatch(/value too long for type character varying\(254\)|22001/i);
  });

  test('valid user records remain accepted', async () => {
    const user = await createUserFixture(prisma, {
      fullName: 'Engineer Jane Doe',
      email: `valid.jane.${Date.now()}@example.test`,
    });

    expect(user.id).toBeDefined();
    expect(user.fullName).toBe('Engineer Jane Doe');
    expect(user.email).toMatch(/valid\.jane\./);
  });
});
