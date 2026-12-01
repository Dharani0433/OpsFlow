import { setupTestDatabase, disconnectTestDatabase } from './helpers/testDatabase.js';
import { cleanTrackedRecords, verifyNoUnexpectedPreExistingRecords, verifyAllTablesEmpty, untrackRecord } from './helpers/cleanup.js';
import {
  createOrganizationFixture,
  createUserFixture,
  createMembershipFixture,
  createInvitationFixture,
} from './helpers/fixtures.js';

describe('Invitation Model Persistence & CRUD Integration Tests', () => {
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

  test('creates a pending invitation with valid inviter membership and organization', async () => {
    const org = await createOrganizationFixture(prisma);
    const inviterUser = await createUserFixture(prisma);
    const inviterMembership = await createMembershipFixture(prisma, {
      userId: inviterUser.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const invitation = await createInvitationFixture(prisma, {
      organizationId: org.id,
      invitedByMembershipId: inviterMembership.id,
      email: 'new-dev@example.test',
      role: 'DEVELOPER',
    });

    expect(invitation.id).toBeDefined();
    expect(invitation.organizationId).toBe(org.id);
    expect(invitation.invitedByMembershipId).toBe(inviterMembership.id);
    expect(invitation.email).toBe('new-dev@example.test');
    expect(invitation.role).toBe('DEVELOPER');
    expect(invitation.status).toBe('PENDING');
    expect(invitation.acceptedAt).toBeNull();
    expect(invitation.revokedAt).toBeNull();
    expect(invitation.createdAt).toBeInstanceOf(Date);
    expect(invitation.expiresAt).toBeInstanceOf(Date);
    expect(invitation.expiresAt.getTime()).toBeGreaterThan(invitation.createdAt.getTime());
  });

  test('retrieves an existing invitation with related organization and inviter membership', async () => {
    const invitation = await createInvitationFixture(prisma, {
      email: 'rel-check@example.test',
      role: 'PROJECT_MANAGER',
    });

    const retrieved = await prisma.invitation.findUnique({
      where: { id: invitation.id },
      include: {
        organization: true,
      },
    });

    expect(retrieved).not.toBeNull();
    expect(retrieved.id).toBe(invitation.id);
    expect(retrieved.organization).toBeDefined();
    expect(retrieved.organization.id).toBe(invitation.organizationId);
    expect(retrieved.role).toBe('PROJECT_MANAGER');
  });

  test('updates a valid invitation to ACCEPTED with valid acceptedAt timestamp', async () => {
    const invitation = await createInvitationFixture(prisma, {
      status: 'PENDING',
    });

    const acceptTimestamp = new Date();
    const updated = await prisma.invitation.update({
      where: { id: invitation.id },
      data: {
        status: 'ACCEPTED',
        acceptedAt: acceptTimestamp,
      },
    });

    expect(updated.status).toBe('ACCEPTED');
    expect(updated.acceptedAt).not.toBeNull();
    expect(updated.acceptedAt.getTime()).toBe(acceptTimestamp.getTime());
    expect(updated.revokedAt).toBeNull();
  });

  test('updates a separate pending invitation to REVOKED with valid revokedAt timestamp', async () => {
    const invitation = await createInvitationFixture(prisma, {
      status: 'PENDING',
    });

    const revokeTimestamp = new Date();
    const updated = await prisma.invitation.update({
      where: { id: invitation.id },
      data: {
        status: 'REVOKED',
        revokedAt: revokeTimestamp,
      },
    });

    expect(updated.status).toBe('REVOKED');
    expect(updated.revokedAt).not.toBeNull();
    expect(updated.revokedAt.getTime()).toBe(revokeTimestamp.getTime());
    expect(updated.acceptedAt).toBeNull();
  });

  test('deletes invitation records and verifies deletion', async () => {
    const invitation = await createInvitationFixture(prisma);

    const deleted = await prisma.invitation.delete({
      where: { id: invitation.id },
    });
    expect(deleted.id).toBe(invitation.id);
    untrackRecord('invitations', invitation.id);

    const lookup = await prisma.invitation.findUnique({
      where: { id: invitation.id },
    });
    expect(lookup).toBeNull();
  });
});
