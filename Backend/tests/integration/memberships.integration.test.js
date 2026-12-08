import { setupTestDatabase, disconnectTestDatabase } from './helpers/testDatabase.js';
import { cleanTrackedRecords, verifyNoUnexpectedPreExistingRecords, verifyAllTablesEmpty, untrackRecord } from './helpers/cleanup.js';
import { createUserFixture, createOrganizationFixture, createMembershipFixture } from './helpers/fixtures.js';

describe('Membership Model Persistence & CRUD Integration Tests', () => {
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

  test('creates a valid membership linking user and organization', async () => {
    const user = await createUserFixture(prisma);
    const org = await createOrganizationFixture(prisma);

    const membership = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
      role: 'DEVELOPER',
      status: 'ACTIVE',
    });

    expect(membership.id).toBeDefined();
    expect(membership.userId).toBe(user.id);
    expect(membership.organizationId).toBe(org.id);
    expect(membership.role).toBe('DEVELOPER');
    expect(membership.status).toBe('ACTIVE');
    expect(membership.joinedAt).toBeInstanceOf(Date);
    expect(membership.updatedAt).toBeInstanceOf(Date);
  });

  test('retrieves membership with related user and organization relations', async () => {
    const user = await createUserFixture(prisma, { fullName: 'Member Relation User' });
    const org = await createOrganizationFixture(prisma, { name: 'Member Relation Org' });

    const membership = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
      role: 'PROJECT_MANAGER',
      status: 'ACTIVE',
    });

    const retrieved = await prisma.membership.findUnique({
      where: { id: membership.id },
      include: {
        user: true,
        organization: true,
      },
    });

    expect(retrieved).not.toBeNull();
    expect(retrieved.id).toBe(membership.id);
    expect(retrieved.role).toBe('PROJECT_MANAGER');
    expect(retrieved.user).toBeDefined();
    expect(retrieved.user.id).toBe(user.id);
    expect(retrieved.user.fullName).toBe('Member Relation User');
    expect(retrieved.organization).toBeDefined();
    expect(retrieved.organization.id).toBe(org.id);
    expect(retrieved.organization.name).toBe('Member Relation Org');
  });

  test('updates membership role and status using valid enum values', async () => {
    const membership = await createMembershipFixture(prisma, {
      role: 'DEVELOPER',
      status: 'ACTIVE',
    });

    await new Promise((resolve) => setTimeout(resolve, 50));

    const updated = await prisma.membership.update({
      where: { id: membership.id },
      data: {
        role: 'TEAM_LEAD',
        status: 'SUSPENDED',
      },
    });

    expect(updated.role).toBe('TEAM_LEAD');
    expect(updated.status).toBe('SUSPENDED');
    expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(membership.updatedAt.getTime());
  });

  test('deletes membership and verifies associated user and organization remain intact', async () => {
    const user = await createUserFixture(prisma);
    const org = await createOrganizationFixture(prisma);

    const membership = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
      role: 'DEVELOPER',
    });

    const deleted = await prisma.membership.delete({
      where: { id: membership.id },
    });
    expect(deleted.id).toBe(membership.id);
    untrackRecord('memberships', membership.id);

    // Verify membership record is gone
    const lookupMembership = await prisma.membership.findUnique({
      where: { id: membership.id },
    });
    expect(lookupMembership).toBeNull();

    // Verify parent user and organization still exist intact
    const parentUser = await prisma.user.findUnique({ where: { id: user.id } });
    expect(parentUser).not.toBeNull();
    expect(parentUser.id).toBe(user.id);

    const parentOrg = await prisma.organization.findUnique({ where: { id: org.id } });
    expect(parentOrg).not.toBeNull();
    expect(parentOrg.id).toBe(org.id);
  });
});
