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
  createOrganizationFixture,
  generateSyntheticPasswordHash,
} from '../helpers/fixtures.js';

describe('Registration Transaction Integration Tests (Milestone B3.8.6)', () => {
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
   * Helper pattern simulating atomic tenant registration:
   * 1. Creates User
   * 2. Creates Organization
   * 3. Creates Membership with role OWNER and status ACTIVE
   */
  async function executeRegistrationTransaction(prismaClient, { email, fullName, orgName, orgSlug, injectedErrorStep = null }) {
    return await prismaClient.$transaction(async (tx) => {
      // 1. Create User
      const user = await tx.user.create({
        data: {
          fullName,
          email: email.toLowerCase(),
          passwordHash: generateSyntheticPasswordHash(),
        },
      });

      if (injectedErrorStep === 'AFTER_USER') {
        throw new Error('Injected Error: Simulated failure immediately after User creation');
      }

      // 2. Create Organization
      const org = await tx.organization.create({
        data: {
          name: orgName,
          slug: orgSlug.toLowerCase(),
        },
      });

      if (injectedErrorStep === 'AFTER_ORG') {
        throw new Error('Injected Error: Simulated failure immediately after Organization creation');
      }

      // 3. Create OWNER Membership
      const membership = await tx.membership.create({
        data: {
          userId: user.id,
          organizationId: org.id,
          role: 'OWNER',
          status: 'ACTIVE',
        },
      });

      if (injectedErrorStep === 'AFTER_MEMBERSHIP') {
        throw new Error('Injected Error: Simulated failure after Membership creation but before commit');
      }

      return { user, org, membership };
    });
  }

  test('successful atomic registration commits User, Organization, and OWNER Membership', async () => {
    const suffix = crypto.randomBytes(4).toString('hex').toLowerCase();
    const email = `owner-${suffix}@example.test`;
    const orgSlug = `acme-${suffix}`;
    const orgName = `Acme Corp ${suffix}`;
    const fullName = `Alice Owner ${suffix}`;

    const result = await executeRegistrationTransaction(prisma, {
      email,
      fullName,
      orgName,
      orgSlug,
    });

    trackRecord('memberships', result.membership.id);
    trackRecord('organizations', result.org.id);
    trackRecord('users', result.user.id);

    // Verify all 3 records committed
    const persistedUser = await prisma.user.findUnique({ where: { id: result.user.id } });
    const persistedOrg = await prisma.organization.findUnique({ where: { id: result.org.id } });
    const persistedMembership = await prisma.membership.findUnique({ where: { id: result.membership.id } });

    expect(persistedUser).not.toBeNull();
    expect(persistedOrg).not.toBeNull();
    expect(persistedMembership).not.toBeNull();

    expect(persistedMembership.userId).toBe(result.user.id);
    expect(persistedMembership.organizationId).toBe(result.org.id);
    expect(persistedMembership.role).toBe('OWNER');
    expect(persistedMembership.status).toBe('ACTIVE');
  });

  test('rollback: organization creation failure due to duplicate slug rolls back user creation', async () => {
    const existingOrg = await createOrganizationFixture(prisma, { slug: 'duplicate-slug-org' });

    const suffix = crypto.randomBytes(4).toString('hex').toLowerCase();
    const candidateEmail = `rollback-user-${suffix}@example.test`;

    let error = null;
    try {
      await executeRegistrationTransaction(prisma, {
        email: candidateEmail,
        fullName: 'Rollback Candidate',
        orgName: 'Conflicting Org',
        orgSlug: existingOrg.slug, // Collision with existing org slug!
      });
    } catch (err) {
      error = err;
    }

    expect(error).not.toBeNull();
    expect(error.message || error.code).toMatch(/uq_organizations_slug|unique constraint|P2002|23505/i);

    // Assert User was rolled back and never persisted
    const orphanedUser = await prisma.user.findUnique({ where: { email: candidateEmail } });
    expect(orphanedUser).toBeNull();

    // Assert existing unrelated org is preserved
    const preservedOrg = await prisma.organization.findUnique({ where: { id: existingOrg.id } });
    expect(preservedOrg).not.toBeNull();
  });

  test('rollback: membership creation failure rolls back both user and organization', async () => {
    const suffix = crypto.randomBytes(4).toString('hex').toLowerCase();
    const candidateEmail = `mem-fail-${suffix}@example.test`;
    const candidateSlug = `mem-fail-org-${suffix}`;

    let error = null;
    try {
      await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            fullName: 'Mem Fail User',
            email: candidateEmail,
            passwordHash: generateSyntheticPasswordHash(),
          },
        });

        const org = await tx.organization.create({
          data: {
            name: 'Mem Fail Org',
            slug: candidateSlug,
          },
        });

        // Attempt invalid membership with non-existent foreign key
        const bogusUserId = crypto.randomUUID();
        await tx.membership.create({
          data: {
            userId: bogusUserId,
            organizationId: org.id,
            role: 'OWNER',
          },
        });
      });
    } catch (err) {
      error = err;
    }

    expect(error).not.toBeNull();
    expect(error.message || error.code).toMatch(/memberships_user_id_fkey|foreign key|P2003|23503/i);

    // Verify neither user nor org persisted
    const orphanedUser = await prisma.user.findUnique({ where: { email: candidateEmail } });
    const orphanedOrg = await prisma.organization.findUnique({ where: { slug: candidateSlug } });
    expect(orphanedUser).toBeNull();
    expect(orphanedOrg).toBeNull();
  });

  test('rollback: intentional exception after user creation leaves no orphaned user', async () => {
    const suffix = crypto.randomBytes(4).toString('hex').toLowerCase();
    const candidateEmail = `user-exc-${suffix}@example.test`;

    await expect(
      executeRegistrationTransaction(prisma, {
        email: candidateEmail,
        fullName: 'Exc User',
        orgName: 'Exc Org',
        orgSlug: `exc-slug-${suffix}`,
        injectedErrorStep: 'AFTER_USER',
      })
    ).rejects.toThrow('Injected Error: Simulated failure immediately after User creation');

    const orphanedUser = await prisma.user.findUnique({ where: { email: candidateEmail } });
    expect(orphanedUser).toBeNull();
  });

  test('rollback: intentional exception after organization creation leaves no orphaned records', async () => {
    const suffix = crypto.randomBytes(4).toString('hex').toLowerCase();
    const candidateEmail = `org-exc-${suffix}@example.test`;
    const candidateSlug = `org-exc-${suffix}`;

    await expect(
      executeRegistrationTransaction(prisma, {
        email: candidateEmail,
        fullName: 'Exc Org User',
        orgName: 'Exc Org',
        orgSlug: candidateSlug,
        injectedErrorStep: 'AFTER_ORG',
      })
    ).rejects.toThrow('Injected Error: Simulated failure immediately after Organization creation');

    const orphanedUser = await prisma.user.findUnique({ where: { email: candidateEmail } });
    const orphanedOrg = await prisma.organization.findUnique({ where: { slug: candidateSlug } });
    expect(orphanedUser).toBeNull();
    expect(orphanedOrg).toBeNull();
  });

  test('rollback: intentional exception after membership creation leaves no orphaned records', async () => {
    const suffix = crypto.randomBytes(4).toString('hex').toLowerCase();
    const candidateEmail = `mem-exc-${suffix}@example.test`;
    const candidateSlug = `mem-exc-${suffix}`;

    await expect(
      executeRegistrationTransaction(prisma, {
        email: candidateEmail,
        fullName: 'Exc Mem User',
        orgName: 'Exc Mem Org',
        orgSlug: candidateSlug,
        injectedErrorStep: 'AFTER_MEMBERSHIP',
      })
    ).rejects.toThrow('Injected Error: Simulated failure after Membership creation but before commit');

    const orphanedUser = await prisma.user.findUnique({ where: { email: candidateEmail } });
    const orphanedOrg = await prisma.organization.findUnique({ where: { slug: candidateSlug } });
    expect(orphanedUser).toBeNull();
    expect(orphanedOrg).toBeNull();
  });

  test('concurrent registration: same email and distinct organization slugs permits exactly one success', async () => {
    const suffix = crypto.randomBytes(4).toString('hex').toLowerCase();
    const sharedEmail = `concurrent-email-${suffix}@example.test`;

    const tx1 = executeRegistrationTransaction(prisma, {
      email: sharedEmail,
      fullName: 'User A',
      orgName: 'Org A',
      orgSlug: `org-a-${suffix}`,
    });

    const tx2 = executeRegistrationTransaction(prisma, {
      email: sharedEmail,
      fullName: 'User B',
      orgName: 'Org B',
      orgSlug: `org-b-${suffix}`,
    });

    const results = await Promise.allSettled([tx1, tx2]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);

    // Track winning transaction records
    const winner = fulfilled[0].value;
    trackRecord('memberships', winner.membership.id);
    trackRecord('organizations', winner.org.id);
    trackRecord('users', winner.user.id);

    // Rejected transaction must have failed on uq_users_email unique violation
    const loserError = rejected[0].reason;
    expect(loserError.message || loserError.code).toMatch(/uq_users_email|unique constraint|P2002|23505/i);

    // Verify exactly 1 user exists with that email
    const usersWithEmail = await prisma.user.findMany({ where: { email: sharedEmail } });
    expect(usersWithEmail.length).toBe(1);

    // Verify loser's organization was completely rolled back and never created
    const loserSlug = winner.org.slug === `org-a-${suffix}` ? `org-b-${suffix}` : `org-a-${suffix}`;
    const orphanedOrg = await prisma.organization.findUnique({ where: { slug: loserSlug } });
    expect(orphanedOrg).toBeNull();
  });

  test('concurrent registration: distinct emails and same organization slug permits exactly one success', async () => {
    const suffix = crypto.randomBytes(4).toString('hex').toLowerCase();
    const sharedSlug = `shared-slug-${suffix}`;

    const tx1 = executeRegistrationTransaction(prisma, {
      email: `user-1-${suffix}@example.test`,
      fullName: 'User One',
      orgName: 'Shared Org',
      orgSlug: sharedSlug,
    });

    const tx2 = executeRegistrationTransaction(prisma, {
      email: `user-2-${suffix}@example.test`,
      fullName: 'User Two',
      orgName: 'Shared Org',
      orgSlug: sharedSlug,
    });

    const results = await Promise.allSettled([tx1, tx2]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);

    // Track winning transaction records
    const winner = fulfilled[0].value;
    trackRecord('memberships', winner.membership.id);
    trackRecord('organizations', winner.org.id);
    trackRecord('users', winner.user.id);

    // Rejected transaction must have failed on uq_organizations_slug unique violation
    const loserError = rejected[0].reason;
    expect(loserError.message || loserError.code).toMatch(/uq_organizations_slug|unique constraint|P2002|23505/i);

    // Verify exactly 1 org exists with that slug
    const orgsWithSlug = await prisma.organization.findMany({ where: { slug: sharedSlug } });
    expect(orgsWithSlug.length).toBe(1);

    // Verify loser's user was rolled back
    const loserEmail = winner.user.email === `user-1-${suffix}@example.test`
      ? `user-2-${suffix}@example.test`
      : `user-1-${suffix}@example.test`;
    const orphanedUser = await prisma.user.findUnique({ where: { email: loserEmail } });
    expect(orphanedUser).toBeNull();
  });
});
