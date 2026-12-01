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
  createInvitationFixture,
  generateTokenHash,
} from '../helpers/fixtures.js';

describe('Multi-Tenant Invitation Isolation Tests (Milestone B3.8.6)', () => {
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

  test('composite foreign key rejects cross-organization inviter membership assignment', async () => {
    const orgA = await createOrganizationFixture(prisma, { name: 'Org Alpha', slug: 'org-alpha' });
    const orgB = await createOrganizationFixture(prisma, { name: 'Org Beta', slug: 'org-beta' });

    const userInA = await createUserFixture(prisma);
    const membershipA = await createMembershipFixture(prisma, {
      userId: userInA.id,
      organizationId: orgA.id,
      role: 'OWNER',
    });

    // Attempt to forge an invitation in orgB using membership from orgA
    let error = null;
    try {
      await prisma.invitation.create({
        data: {
          organizationId: orgB.id,
          invitedByMembershipId: membershipA.id, // Belongs to orgA, not orgB!
          email: 'forged-invite@example.test',
          role: 'DEVELOPER',
          tokenHash: generateTokenHash(),
          expiresAt: new Date(Date.now() + 86400000),
        },
      });
    } catch (err) {
      error = err;
    }

    expect(error).not.toBeNull();
    expect(error.code || error.message).toMatch(
      /invitations_invited_by_membership_id_organization_id_fkey|foreign key|P2003|23503/i
    );
  });

  test('organization-scoped invitation queries exclude other organizations invitations', async () => {
    const orgA = await createOrganizationFixture(prisma);
    const orgB = await createOrganizationFixture(prisma);

    const userA = await createUserFixture(prisma);
    const userB = await createUserFixture(prisma);

    const memA = await createMembershipFixture(prisma, { userId: userA.id, organizationId: orgA.id, role: 'OWNER' });
    const memB = await createMembershipFixture(prisma, { userId: userB.id, organizationId: orgB.id, role: 'OWNER' });

    const invA1 = await createInvitationFixture(prisma, {
      organizationId: orgA.id,
      invitedByMembershipId: memA.id,
      email: 'a1@example.test',
      role: 'DEVELOPER',
    });
    const invA2 = await createInvitationFixture(prisma, {
      organizationId: orgA.id,
      invitedByMembershipId: memA.id,
      email: 'a2@example.test',
      role: 'TEAM_LEAD',
    });

    const invB1 = await createInvitationFixture(prisma, {
      organizationId: orgB.id,
      invitedByMembershipId: memB.id,
      email: 'b1@example.test',
      role: 'DEVELOPER',
    });

    // Scoped query for Org A
    const orgAInvitations = await prisma.invitation.findMany({
      where: { organizationId: orgA.id },
    });

    expect(orgAInvitations.length).toBe(2);
    const idsA = orgAInvitations.map((i) => i.id);
    expect(idsA).toContain(invA1.id);
    expect(idsA).toContain(invA2.id);
    expect(idsA).not.toContain(invB1.id);

    // Scoped query for Org B
    const orgBInvitations = await prisma.invitation.findMany({
      where: { organizationId: orgB.id },
    });

    expect(orgBInvitations.length).toBe(1);
    expect(orgBInvitations[0].id).toBe(invB1.id);
  });

  test('multi-tenant independence: distinct organizations can issue pending invitations to the same email', async () => {
    const orgA = await createOrganizationFixture(prisma);
    const orgB = await createOrganizationFixture(prisma);

    const userA = await createUserFixture(prisma);
    const userB = await createUserFixture(prisma);

    const memA = await createMembershipFixture(prisma, { userId: userA.id, organizationId: orgA.id, role: 'OWNER' });
    const memB = await createMembershipFixture(prisma, { userId: userB.id, organizationId: orgB.id, role: 'OWNER' });

    const commonEmail = 'prospective-hire@example.test';

    const invA = await createInvitationFixture(prisma, {
      organizationId: orgA.id,
      invitedByMembershipId: memA.id,
      email: commonEmail,
      role: 'DEVELOPER',
      status: 'PENDING',
    });

    const invB = await createInvitationFixture(prisma, {
      organizationId: orgB.id,
      invitedByMembershipId: memB.id,
      email: commonEmail,
      role: 'TEAM_LEAD',
      status: 'PENDING',
    });

    expect(invA.id).toBeDefined();
    expect(invB.id).toBeDefined();
    expect(invA.id).not.toBe(invB.id);

    // Organization-scoped lookup for common email returns only that tenant's invitation
    const orgAInvite = await prisma.invitation.findFirst({
      where: { organizationId: orgA.id, email: commonEmail, status: 'PENDING' },
    });
    const orgBInvite = await prisma.invitation.findFirst({
      where: { organizationId: orgB.id, email: commonEmail, status: 'PENDING' },
    });

    expect(orgAInvite.id).toBe(invA.id);
    expect(orgAInvite.role).toBe('DEVELOPER');
    expect(orgBInvite.id).toBe(invB.id);
    expect(orgBInvite.role).toBe('TEAM_LEAD');
  });
});
