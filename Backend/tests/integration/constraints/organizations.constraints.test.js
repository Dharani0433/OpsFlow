import crypto from 'crypto';
import { setupTestDatabase, disconnectTestDatabase } from '../helpers/testDatabase.js';
import {
  cleanTrackedRecords,
  verifyNoUnexpectedPreExistingRecords,
  verifyAllTablesEmpty,
} from '../helpers/cleanup.js';
import { createOrganizationFixture } from '../helpers/fixtures.js';

describe('Organization Model Constraint & Integrity Integration Tests (Milestone B3.8.5)', () => {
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

  test('duplicate slug is rejected by uq_organizations_slug unique constraint (P2002 / 23505)', async () => {
    const slug = `acme-dup-${Date.now()}`;
    await createOrganizationFixture(prisma, { slug });

    await expect(
      createOrganizationFixture(prisma, { slug })
    ).rejects.toThrow();

    const id2 = crypto.randomUUID();
    let pgError = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "organizations" ("id", "name", "slug", "created_at", "updated_at")
        VALUES (${id2}::uuid, 'Second Org', ${slug}, NOW(), NOW());
      `;
    } catch (err) {
      pgError = err;
    }
    expect(pgError).not.toBeNull();
    expect(pgError.message || pgError.code).toMatch(/uq_organizations_slug|unique constraint|23505|P2002/i);
  });

  test('uppercase slug is rejected by chk_organizations_slug_lowercase and format CHECK constraints (23514)', async () => {
    const id = crypto.randomUUID();
    let error = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "organizations" ("id", "name", "slug", "created_at", "updated_at")
        VALUES (${id}::uuid, 'Upper Org', 'UPPER-SLUG', NOW(), NOW());
      `;
    } catch (err) {
      error = err;
    }
    expect(error).not.toBeNull();
    expect(error.message).toMatch(/chk_organizations_slug_lowercase|chk_organizations_slug_format|23514/i);
  });

  test('slugs containing spaces or unsupported characters are rejected (23514)', async () => {
    const invalidSlugs = ['slug with spaces', 'slug_with_underscore', 'slug!@#', 'slug.with.dots'];

    for (const badSlug of invalidSlugs) {
      const id = crypto.randomUUID();
      let error = null;
      try {
        await prisma.$executeRaw`
          INSERT INTO "organizations" ("id", "name", "slug", "created_at", "updated_at")
          VALUES (${id}::uuid, 'Bad Slug Org', ${badSlug}, NOW(), NOW());
        `;
      } catch (err) {
        error = err;
      }
      expect(error).not.toBeNull();
      expect(error.message).toMatch(/chk_organizations_slug_format|23514/i);
    }
  });

  test('slugs beginning or ending with a hyphen are rejected (23514)', async () => {
    const edgeCases = ['-leading-hyphen', 'trailing-hyphen-'];

    for (const badSlug of edgeCases) {
      const id = crypto.randomUUID();
      let error = null;
      try {
        await prisma.$executeRaw`
          INSERT INTO "organizations" ("id", "name", "slug", "created_at", "updated_at")
          VALUES (${id}::uuid, 'Edge Slug Org', ${badSlug}, NOW(), NOW());
        `;
      } catch (err) {
        error = err;
      }
      expect(error).not.toBeNull();
      expect(error.message).toMatch(/chk_organizations_slug_format|23514/i);
    }
  });

  test('slugs containing consecutive hyphens are rejected (23514)', async () => {
    const id = crypto.randomUUID();
    let error = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "organizations" ("id", "name", "slug", "created_at", "updated_at")
        VALUES (${id}::uuid, 'Consecutive Hyphens Org', 'consecutive--hyphens', NOW(), NOW());
      `;
    } catch (err) {
      error = err;
    }
    expect(error).not.toBeNull();
    expect(error.message).toMatch(/chk_organizations_slug_format|23514/i);
  });

  test('slugs outside the permitted length (2 to 100 characters) are rejected (23514 / 22001)', async () => {
    // Length 1 (less than 2)
    const id1 = crypto.randomUUID();
    let shortError = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "organizations" ("id", "name", "slug", "created_at", "updated_at")
        VALUES (${id1}::uuid, 'Short Slug Org', 'a', NOW(), NOW());
      `;
    } catch (err) {
      shortError = err;
    }
    expect(shortError).not.toBeNull();
    expect(shortError.message).toMatch(/chk_organizations_slug_format|23514/i);

    // Length 101 (exceeds 100)
    const id2 = crypto.randomUUID();
    const longSlug = 'a'.repeat(101);
    let longError = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "organizations" ("id", "name", "slug", "created_at", "updated_at")
        VALUES (${id2}::uuid, 'Long Slug Org', ${longSlug}, NOW(), NOW());
      `;
    } catch (err) {
      longError = err;
    }
    expect(longError).not.toBeNull();
    expect(longError.message).toMatch(/chk_organizations_slug_format|character varying\(100\)|23514|22001/i);
  });

  test('empty and whitespace-only organization names are rejected (23514)', async () => {
    const invalidNames = ['', '   ', '\t', '\n'];

    for (const badName of invalidNames) {
      const id = crypto.randomUUID();
      const slug = `valid-slug-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      let error = null;
      try {
        await prisma.$executeRaw`
          INSERT INTO "organizations" ("id", "name", "slug", "created_at", "updated_at")
          VALUES (${id}::uuid, ${badName}, ${slug}, NOW(), NOW());
        `;
      } catch (err) {
        error = err;
      }
      expect(error).not.toBeNull();
      expect(error.message).toMatch(/chk_organizations_name_nonempty|23514/i);
    }
  });

  test('valid organization names and slugs are accepted', async () => {
    const validSlug = `valid-enterprise-${Date.now()}`;
    const org = await createOrganizationFixture(prisma, {
      name: 'Valid Enterprise Solutions Ltd',
      slug: validSlug,
    });

    expect(org.id).toBeDefined();
    expect(org.name).toBe('Valid Enterprise Solutions Ltd');
    expect(org.slug).toBe(validSlug);
  });
});
