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
  createMembershipFixture,
} from '../helpers/fixtures.js';

describe('Organization-Scoped Queries & Tenant Isolation Tests (Milestone B3.8.6)', () => {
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

  test('organization-scoped membership queries return only records belonging to the selected organization', async () => {
    const orgAlpha = await createOrganizationFixture(prisma, { name: 'Alpha Org', slug: 'alpha-org' });
    const orgBeta = await createOrganizationFixture(prisma, { name: 'Beta Org', slug: 'beta-org' });

    const user1 = await createUserFixture(prisma);
    const user2 = await createUserFixture(prisma);
    const user3 = await createUserFixture(prisma);

    // Alpha members: user1, user2
    const memA1 = await createMembershipFixture(prisma, { userId: user1.id, organizationId: orgAlpha.id, role: 'OWNER' });
    const memA2 = await createMembershipFixture(prisma, { userId: user2.id, organizationId: orgAlpha.id, role: 'DEVELOPER' });

    // Beta members: user2, user3
    const memB1 = await createMembershipFixture(prisma, { userId: user2.id, organizationId: orgBeta.id, role: 'TEAM_LEAD' });
    const memB2 = await createMembershipFixture(prisma, { userId: user3.id, organizationId: orgBeta.id, role: 'DEVELOPER' });

    // Organization-scoped query for Alpha
    const alphaMemberships = await prisma.membership.findMany({
      where: { organizationId: orgAlpha.id },
    });

    expect(alphaMemberships.length).toBe(2);
    const alphaIds = alphaMemberships.map((m) => m.id);
    expect(alphaIds).toContain(memA1.id);
    expect(alphaIds).toContain(memA2.id);
    expect(alphaIds).not.toContain(memB1.id);
    expect(alphaIds).not.toContain(memB2.id);

    // Organization-scoped query for Beta
    const betaMemberships = await prisma.membership.findMany({
      where: { organizationId: orgBeta.id },
    });

    expect(betaMemberships.length).toBe(2);
    const betaIds = betaMemberships.map((m) => m.id);
    expect(betaIds).toContain(memB1.id);
    expect(betaIds).toContain(memB2.id);
    expect(betaIds).not.toContain(memA1.id);
  });

  test('queries requiring ACTIVE membership strictly exclude suspended memberships', async () => {
    const org = await createOrganizationFixture(prisma);

    const activeUser = await createUserFixture(prisma);
    const suspendedUser = await createUserFixture(prisma);

    const activeMem = await createMembershipFixture(prisma, {
      userId: activeUser.id,
      organizationId: org.id,
      role: 'DEVELOPER',
      status: 'ACTIVE',
    });

    const suspendedMem = await createMembershipFixture(prisma, {
      userId: suspendedUser.id,
      organizationId: org.id,
      role: 'DEVELOPER',
      status: 'SUSPENDED',
    });

    // Query scoped to organization and ACTIVE status only
    const activeMembers = await prisma.membership.findMany({
      where: {
        organizationId: org.id,
        status: 'ACTIVE',
      },
    });

    expect(activeMembers.length).toBe(1);
    expect(activeMembers[0].id).toBe(activeMem.id);
    expect(activeMembers[0].userId).toBe(activeUser.id);

    // Query specifically for the suspended user with ACTIVE requirement returns null
    const verifiedActive = await prisma.membership.findFirst({
      where: {
        organizationId: org.id,
        userId: suspendedUser.id,
        status: 'ACTIVE',
      },
    });
    expect(verifiedActive).toBeNull();
  });

  test('membership lookup requires composite [userId, organizationId] filtering', async () => {
    const orgA = await createOrganizationFixture(prisma);
    const orgB = await createOrganizationFixture(prisma);

    const user = await createUserFixture(prisma);

    // User is in Org A, but NOT in Org B
    const membershipA = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: orgA.id,
      role: 'PROJECT_MANAGER',
    });

    // Scoped lookup for user in Org A succeeds
    const lookupA = await prisma.membership.findUnique({
      where: {
        userId_organizationId: {
          userId: user.id,
          organizationId: orgA.id,
        },
      },
    });
    expect(lookupA).not.toBeNull();
    expect(lookupA.id).toBe(membershipA.id);

    // Scoped lookup for user in Org B returns null
    const lookupB = await prisma.membership.findUnique({
      where: {
        userId_organizationId: {
          userId: user.id,
          organizationId: orgB.id,
        },
      },
    });
    expect(lookupB).toBeNull();
  });

  test('membership ID from another organization cannot satisfy an organization-scoped lookup', async () => {
    const orgA = await createOrganizationFixture(prisma);
    const orgB = await createOrganizationFixture(prisma);

    const userA = await createUserFixture(prisma);
    const membershipA = await createMembershipFixture(prisma, {
      userId: userA.id,
      organizationId: orgA.id,
      role: 'DEVELOPER',
    });

    // Attempting to query membershipA using where: { id: membershipA.id, organizationId: orgB.id }
    const crossOrgLookup = await prisma.membership.findFirst({
      where: {
        id: membershipA.id,
        organizationId: orgB.id, // Scoped to orgB!
      },
    });

    expect(crossOrgLookup).toBeNull();
  });

  test('CONTROLLED DEMONSTRATION: unrestricted query accesses multi-tenant data, demonstrating why application-level query scoping is essential', async () => {
    // 3 distinct tenant organizations
    const tenant1 = await createOrganizationFixture(prisma, { name: 'Acme Health', slug: 'acme-health' });
    const tenant2 = await createOrganizationFixture(prisma, { name: 'Beta Finance', slug: 'beta-finance' });
    const tenant3 = await createOrganizationFixture(prisma, { name: 'Gamma Logistics', slug: 'gamma-logistics' });

    const u1 = await createUserFixture(prisma);
    const u2 = await createUserFixture(prisma);
    const u3 = await createUserFixture(prisma);

    await createMembershipFixture(prisma, { userId: u1.id, organizationId: tenant1.id, role: 'OWNER' });
    await createMembershipFixture(prisma, { userId: u2.id, organizationId: tenant2.id, role: 'OWNER' });
    await createMembershipFixture(prisma, { userId: u3.id, organizationId: tenant3.id, role: 'OWNER' });

    // 1. UNRESTRICTED QUERY (No WHERE organizationId filter):
    // In PostgreSQL without Row-Level Security (RLS), an unrestricted query returns rows across all tenants!
    const allMembershipsUnrestricted = await prisma.membership.findMany();
    expect(allMembershipsUnrestricted.length).toBe(3);

    const tenantIdsPresent = allMembershipsUnrestricted.map((m) => m.organizationId);
    expect(tenantIdsPresent).toContain(tenant1.id);
    expect(tenantIdsPresent).toContain(tenant2.id);
    expect(tenantIdsPresent).toContain(tenant3.id);

    // 2. PROPERLY SCOPED QUERY (With WHERE organizationId filter):
    // Application-level scoping restricts results strictly to the authenticated tenant context
    const tenant1Only = await prisma.membership.findMany({
      where: { organizationId: tenant1.id },
    });
    expect(tenant1Only.length).toBe(1);
    expect(tenant1Only[0].organizationId).toBe(tenant1.id);

    // This confirms:
    // 1. PostgreSQL does not enforce Row-Level Security (RLS) automatically.
    // 2. Application services MUST include explicit WHERE organizationId filters on all tenant queries.
  });
});
