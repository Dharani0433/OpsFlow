import crypto from 'crypto';
import { setupTestDatabase, disconnectTestDatabase } from '../helpers/testDatabase.js';
import {
  cleanTrackedRecords,
  verifyNoUnexpectedPreExistingRecords,
  verifyAllTablesEmpty,
} from '../helpers/cleanup.js';
import {
  createUserFixture,
  createOrganizationFixture,
  createMembershipFixture,
} from '../helpers/fixtures.js';

describe('Membership Model Constraint & Integrity Integration Tests (Milestone B3.8.5)', () => {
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

  test('duplicate userId and organizationId combination is rejected by uq_memberships_user_organization (P2002 / 23505)', async () => {
    const user = await createUserFixture(prisma);
    const org = await createOrganizationFixture(prisma);

    await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
      role: 'DEVELOPER',
    });

    await expect(
      createMembershipFixture(prisma, {
        userId: user.id,
        organizationId: org.id,
        role: 'TEAM_LEAD',
      })
    ).rejects.toThrow();

    // Verify rejection via raw query captures PostgreSQL 23505 unique violation
    const id2 = crypto.randomUUID();
    let pgError = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "memberships" ("id", "user_id", "organization_id", "role", "status", "joined_at", "updated_at")
        VALUES (${id2}::uuid, ${user.id}::uuid, ${org.id}::uuid, 'DEVELOPER'::"membership_role", 'ACTIVE'::"membership_status", NOW(), NOW());
      `;
    } catch (err) {
      pgError = err;
    }
    expect(pgError).not.toBeNull();
    expect(pgError.message || pgError.code).toMatch(/uq_memberships_user_organization|unique constraint|23505|P2002/i);
  });

  test('nonexistent userId is rejected by foreign key memberships_user_id_fkey (P2003 / 23503)', async () => {
    const org = await createOrganizationFixture(prisma);
    const nonExistentUserId = crypto.randomUUID();

    let error = null;
    try {
      await prisma.membership.create({
        data: {
          userId: nonExistentUserId,
          organizationId: org.id,
          role: 'DEVELOPER',
        },
      });
    } catch (err) {
      error = err;
    }
    expect(error).not.toBeNull();
    expect(error.code || error.message).toMatch(/P2003|memberships_user_id_fkey|23503|foreign key/i);
  });

  test('nonexistent organizationId is rejected by foreign key memberships_organization_id_fkey (P2003 / 23503)', async () => {
    const user = await createUserFixture(prisma);
    const nonExistentOrgId = crypto.randomUUID();

    let error = null;
    try {
      await prisma.membership.create({
        data: {
          userId: user.id,
          organizationId: nonExistentOrgId,
          role: 'DEVELOPER',
        },
      });
    } catch (err) {
      error = err;
    }
    expect(error).not.toBeNull();
    expect(error.code || error.message).toMatch(/P2003|memberships_organization_id_fkey|23503|foreign key/i);
  });

  test('invalid membership role is rejected by membership_role enum (22P02)', async () => {
    const user = await createUserFixture(prisma);
    const org = await createOrganizationFixture(prisma);
    const id = crypto.randomUUID();

    let error = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "memberships" ("id", "user_id", "organization_id", "role", "status", "joined_at", "updated_at")
        VALUES (${id}::uuid, ${user.id}::uuid, ${org.id}::uuid, 'SUPERUSER'::"membership_role", 'ACTIVE'::"membership_status", NOW(), NOW());
      `;
    } catch (err) {
      error = err;
    }
    expect(error).not.toBeNull();
    expect(error.message).toMatch(/invalid input value for enum membership_role|22P02/i);
  });

  test('invalid membership status is rejected by membership_status enum (22P02)', async () => {
    const user = await createUserFixture(prisma);
    const org = await createOrganizationFixture(prisma);
    const id = crypto.randomUUID();

    let error = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "memberships" ("id", "user_id", "organization_id", "role", "status", "joined_at", "updated_at")
        VALUES (${id}::uuid, ${user.id}::uuid, ${org.id}::uuid, 'DEVELOPER'::"membership_role", 'ARCHIVED'::"membership_status", NOW(), NOW());
      `;
    } catch (err) {
      error = err;
    }
    expect(error).not.toBeNull();
    expect(error.message).toMatch(/invalid input value for enum membership_status|22P02/i);
  });

  test('required membership fields reject NULL (23502)', async () => {
    const user = await createUserFixture(prisma);
    const org = await createOrganizationFixture(prisma);
    const id = crypto.randomUUID();

    // NULL user_id
    let nullUserError = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "memberships" ("id", "user_id", "organization_id", "role", "status", "joined_at", "updated_at")
        VALUES (${id}::uuid, NULL, ${org.id}::uuid, 'DEVELOPER'::"membership_role", 'ACTIVE'::"membership_status", NOW(), NOW());
      `;
    } catch (err) {
      nullUserError = err;
    }
    expect(nullUserError).not.toBeNull();
    expect(nullUserError.message).toMatch(/null value in column "user_id"|23502/i);

    // NULL organization_id
    let nullOrgError = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "memberships" ("id", "user_id", "organization_id", "role", "status", "joined_at", "updated_at")
        VALUES (${id}::uuid, ${user.id}::uuid, NULL, 'DEVELOPER'::"membership_role", 'ACTIVE'::"membership_status", NOW(), NOW());
      `;
    } catch (err) {
      nullOrgError = err;
    }
    expect(nullOrgError).not.toBeNull();
    expect(nullOrgError.message).toMatch(/null value in column "organization_id"|23502/i);

    // NULL role
    let nullRoleError = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "memberships" ("id", "user_id", "organization_id", "role", "status", "joined_at", "updated_at")
        VALUES (${id}::uuid, ${user.id}::uuid, ${org.id}::uuid, NULL, 'ACTIVE'::"membership_status", NOW(), NOW());
      `;
    } catch (err) {
      nullRoleError = err;
    }
    expect(nullRoleError).not.toBeNull();
    expect(nullRoleError.message).toMatch(/null value in column "role"|23502/i);
  });

  test('a user can have memberships in multiple organizations', async () => {
    const user = await createUserFixture(prisma);
    const orgA = await createOrganizationFixture(prisma);
    const orgB = await createOrganizationFixture(prisma);

    const m1 = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: orgA.id,
      role: 'DEVELOPER',
    });

    const m2 = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: orgB.id,
      role: 'OWNER',
    });

    expect(m1.id).toBeDefined();
    expect(m2.id).toBeDefined();
    expect(m1.organizationId).toBe(orgA.id);
    expect(m2.organizationId).toBe(orgB.id);

    const userMemberships = await prisma.membership.findMany({
      where: { userId: user.id },
    });
    expect(userMemberships).toHaveLength(2);
  });

  test('membership-specific roles can differ between organizations', async () => {
    const user = await createUserFixture(prisma);
    const orgA = await createOrganizationFixture(prisma);
    const orgB = await createOrganizationFixture(prisma);

    const devMembership = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: orgA.id,
      role: 'DEVELOPER',
    });

    const pmMembership = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: orgB.id,
      role: 'PROJECT_MANAGER',
    });

    expect(devMembership.role).toBe('DEVELOPER');
    expect(pmMembership.role).toBe('PROJECT_MANAGER');
  });

  test('restricted deletion: deleting a user with existing memberships is rejected by memberships_user_id_fkey (ON DELETE RESTRICT)', async () => {
    const user = await createUserFixture(prisma);
    const org = await createOrganizationFixture(prisma);
    await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
    });

    let deleteUserError = null;
    try {
      await prisma.user.delete({ where: { id: user.id } });
    } catch (err) {
      deleteUserError = err;
    }
    expect(deleteUserError).not.toBeNull();
    expect(deleteUserError.code || deleteUserError.message).toMatch(/P2003|memberships_user_id_fkey|23503|foreign key/i);
  });

  test('restricted deletion: deleting an organization with existing memberships is rejected by memberships_organization_id_fkey (ON DELETE RESTRICT)', async () => {
    const user = await createUserFixture(prisma);
    const org = await createOrganizationFixture(prisma);
    await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
    });

    let deleteOrgError = null;
    try {
      await prisma.organization.delete({ where: { id: org.id } });
    } catch (err) {
      deleteOrgError = err;
    }
    expect(deleteOrgError).not.toBeNull();
    expect(deleteOrgError.code || deleteOrgError.message).toMatch(/P2003|memberships_organization_id_fkey|23503|foreign key/i);
  });
});
