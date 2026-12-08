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

describe('Multi-Tenant Membership Integration Tests (Milestone B3.8.6)', () => {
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

  test('multi-tenant setup: user is OWNER in Org A, DEVELOPER in Org B, and not a member of Org C', async () => {
    // 3 distinct organizations
    const orgA = await createOrganizationFixture(prisma, { name: 'Tenant Alpha', slug: 'tenant-alpha' });
    const orgB = await createOrganizationFixture(prisma, { name: 'Tenant Beta', slug: 'tenant-beta' });
    const orgC = await createOrganizationFixture(prisma, { name: 'Tenant Gamma', slug: 'tenant-gamma' });

    // Multi-tenant user
    const user = await createUserFixture(prisma, { email: 'multitenant-user@example.test' });

    // Membership in Org A: OWNER
    const memA = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: orgA.id,
      role: 'OWNER',
      status: 'ACTIVE',
    });

    // Membership in Org B: DEVELOPER
    const memB = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: orgB.id,
      role: 'DEVELOPER',
      status: 'ACTIVE',
    });

    // 1. Same user belongs to multiple organizations
    const userMemberships = await prisma.membership.findMany({
      where: { userId: user.id },
      include: { organization: true },
    });
    expect(userMemberships.length).toBe(2);

    // 2. Roles are membership-specific
    const foundMemA = userMemberships.find((m) => m.organizationId === orgA.id);
    const foundMemB = userMemberships.find((m) => m.organizationId === orgB.id);
    const foundMemC = userMemberships.find((m) => m.organizationId === orgC.id);

    expect(foundMemA.role).toBe('OWNER');
    expect(foundMemB.role).toBe('DEVELOPER');
    expect(foundMemC).toBeUndefined(); // Not a member of Org C

    // 3. Status is organization-specific: suspend in Org A
    await prisma.membership.update({
      where: { id: memA.id },
      data: { status: 'SUSPENDED' },
    });

    const refreshedMemA = await prisma.membership.findUnique({ where: { id: memA.id } });
    const refreshedMemB = await prisma.membership.findUnique({ where: { id: memB.id } });

    expect(refreshedMemA.status).toBe('SUSPENDED');
    expect(refreshedMemB.status).toBe('ACTIVE'); // Org B remains ACTIVE
  });

  test('foreign key deletion restriction applies to all dependent memberships, regardless of status (ACTIVE or SUSPENDED)', async () => {
    const org = await createOrganizationFixture(prisma);
    const userActive = await createUserFixture(prisma);
    const userSuspended = await createUserFixture(prisma);

    // Active membership
    const activeMem = await createMembershipFixture(prisma, {
      userId: userActive.id,
      organizationId: org.id,
      role: 'DEVELOPER',
      status: 'ACTIVE',
    });

    // Suspended membership
    const suspendedMem = await createMembershipFixture(prisma, {
      userId: userSuspended.id,
      organizationId: org.id,
      role: 'DEVELOPER',
      status: 'SUSPENDED',
    });

    // Deleting user with ACTIVE membership is restricted
    let activeUserError = null;
    try {
      await prisma.user.delete({ where: { id: userActive.id } });
    } catch (err) {
      activeUserError = err;
    }
    expect(activeUserError).not.toBeNull();
    expect(activeUserError.code || activeUserError.message).toMatch(/P2003|memberships_user_id_fkey|23503/i);

    // Deleting user with SUSPENDED membership is ALSO restricted
    let suspendedUserError = null;
    try {
      await prisma.user.delete({ where: { id: userSuspended.id } });
    } catch (err) {
      suspendedUserError = err;
    }
    expect(suspendedUserError).not.toBeNull();
    expect(suspendedUserError.code || suspendedUserError.message).toMatch(/P2003|memberships_user_id_fkey|23503/i);

    // Deleting organization with active/suspended memberships is restricted
    let orgError = null;
    try {
      await prisma.organization.delete({ where: { id: org.id } });
    } catch (err) {
      orgError = err;
    }
    expect(orgError).not.toBeNull();
    expect(orgError.code || orgError.message).toMatch(/P2003|memberships_organization_id_fkey|23503/i);
  });
});
