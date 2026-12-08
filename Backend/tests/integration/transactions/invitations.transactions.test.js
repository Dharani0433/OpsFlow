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
} from '../helpers/fixtures.js';

describe('Invitation Acceptance Transaction Integration Tests (Milestone B3.8.6)', () => {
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
   * Helper pattern simulating atomic invitation acceptance:
   * 1. Conditionally updates invitation status to ACCEPTED:
   *    WHERE id = :invitationId AND organization_id = :orgId AND email = :userEmail
   *          AND status = 'PENDING' AND expires_at > :now
   *    SET status = 'ACCEPTED', accepted_at = :now
   * 2. Creates active membership in organization with assigned invitation role
   * 3. Rolls back atomically if any error occurs
   */
  async function executeInvitationAcceptanceTransaction(prismaClient, {
    invitationId,
    organizationId,
    user,
    acceptanceTime = new Date(),
    injectedErrorStep = null,
  }) {
    return await prismaClient.$transaction(async (tx) => {
      // 1. Fetch invitation to check role and email matching
      const invitation = await tx.invitation.findUnique({
        where: { id: invitationId },
      });

      if (!invitation) {
        throw new Error('Invitation not found');
      }

      if (invitation.email.toLowerCase() !== user.email.toLowerCase()) {
        throw new Error(`Email mismatch: invitation is for "${invitation.email}", user is "${user.email}"`);
      }

      // 2. Atomic conditional state transition to ACCEPTED
      const updateResult = await tx.invitation.updateMany({
        where: {
          id: invitationId,
          organizationId,
          status: 'PENDING',
          expiresAt: { gt: acceptanceTime },
        },
        data: {
          status: 'ACCEPTED',
          acceptedAt: acceptanceTime,
        },
      });

      if (updateResult.count !== 1) {
        throw new Error('Invitation cannot be accepted: invalid status, expired, or already accepted/revoked.');
      }

      if (injectedErrorStep === 'AFTER_INVITATION_UPDATE') {
        throw new Error('Injected Error: Simulated failure immediately after invitation status transition');
      }

      // 3. Create membership linking user to organization with invitation's role
      const membership = await tx.membership.create({
        data: {
          userId: user.id,
          organizationId,
          role: invitation.role,
          status: 'ACTIVE',
        },
      });

      if (injectedErrorStep === 'AFTER_MEMBERSHIP_CREATE') {
        throw new Error('Injected Error: Simulated failure after membership creation but before commit');
      }

      return { membership };
    });
  }

  test('successful atomic invitation acceptance creates membership and marks invitation ACCEPTED', async () => {
    const org = await createOrganizationFixture(prisma);
    const inviter = await createUserFixture(prisma);
    const inviterMembership = await createMembershipFixture(prisma, {
      userId: inviter.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const inviteeEmail = 'alice-invitee@example.test';
    const invitation = await createInvitationFixture(prisma, {
      organizationId: org.id,
      invitedByMembershipId: inviterMembership.id,
      email: inviteeEmail,
      role: 'DEVELOPER',
      status: 'PENDING',
    });

    const inviteeUser = await createUserFixture(prisma, { email: inviteeEmail });

    const result = await executeInvitationAcceptanceTransaction(prisma, {
      invitationId: invitation.id,
      organizationId: org.id,
      user: inviteeUser,
    });

    trackRecord('memberships', result.membership.id);

    // Verify membership created
    expect(result.membership.role).toBe('DEVELOPER');
    expect(result.membership.status).toBe('ACTIVE');
    expect(result.membership.organizationId).toBe(org.id);
    expect(result.membership.userId).toBe(inviteeUser.id);

    // Verify invitation updated to ACCEPTED with acceptedAt timestamp
    const updatedInv = await prisma.invitation.findUnique({ where: { id: invitation.id } });
    expect(updatedInv.status).toBe('ACCEPTED');
    expect(updatedInv.acceptedAt).not.toBeNull();
  });

  test('rollback: failure in membership creation rolls back invitation acceptance', async () => {
    const org = await createOrganizationFixture(prisma);
    const inviter = await createUserFixture(prisma);
    const inviterMembership = await createMembershipFixture(prisma, {
      userId: inviter.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const inviteeEmail = 'bob-mem-fail@example.test';
    const invitation = await createInvitationFixture(prisma, {
      organizationId: org.id,
      invitedByMembershipId: inviterMembership.id,
      email: inviteeEmail,
      role: 'TEAM_LEAD',
      status: 'PENDING',
    });

    const inviteeUser = await createUserFixture(prisma, { email: inviteeEmail });

    // Inject failure right after invitation update, simulating membership failure
    let error = null;
    try {
      await executeInvitationAcceptanceTransaction(prisma, {
        invitationId: invitation.id,
        organizationId: org.id,
        user: inviteeUser,
        injectedErrorStep: 'AFTER_INVITATION_UPDATE',
      });
    } catch (err) {
      error = err;
    }

    expect(error).not.toBeNull();
    expect(error.message).toBe('Injected Error: Simulated failure immediately after invitation status transition');

    // Invitation must remain in PENDING status in database
    const persistedInv = await prisma.invitation.findUnique({ where: { id: invitation.id } });
    expect(persistedInv.status).toBe('PENDING');
    expect(persistedInv.acceptedAt).toBeNull();

    // No membership should exist
    const membership = await prisma.membership.findFirst({
      where: { userId: inviteeUser.id, organizationId: org.id },
    });
    expect(membership).toBeNull();
  });

  test('rollback: failure after membership creation rolls back both operations', async () => {
    const org = await createOrganizationFixture(prisma);
    const inviter = await createUserFixture(prisma);
    const inviterMembership = await createMembershipFixture(prisma, {
      userId: inviter.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const inviteeEmail = 'charlie-post-fail@example.test';
    const invitation = await createInvitationFixture(prisma, {
      organizationId: org.id,
      invitedByMembershipId: inviterMembership.id,
      email: inviteeEmail,
      role: 'PROJECT_MANAGER',
      status: 'PENDING',
    });

    const inviteeUser = await createUserFixture(prisma, { email: inviteeEmail });

    let error = null;
    try {
      await executeInvitationAcceptanceTransaction(prisma, {
        invitationId: invitation.id,
        organizationId: org.id,
        user: inviteeUser,
        injectedErrorStep: 'AFTER_MEMBERSHIP_CREATE',
      });
    } catch (err) {
      error = err;
    }

    expect(error).not.toBeNull();
    expect(error.message).toBe('Injected Error: Simulated failure after membership creation but before commit');

    // Both invitation status update and membership creation rolled back
    const persistedInv = await prisma.invitation.findUnique({ where: { id: invitation.id } });
    expect(persistedInv.status).toBe('PENDING');
    expect(persistedInv.acceptedAt).toBeNull();

    const membership = await prisma.membership.findFirst({
      where: { userId: inviteeUser.id, organizationId: org.id },
    });
    expect(membership).toBeNull();
  });

  test('replay prevention: already accepted invitation cannot be accepted again', async () => {
    const org = await createOrganizationFixture(prisma);
    const inviter = await createUserFixture(prisma);
    const inviterMembership = await createMembershipFixture(prisma, {
      userId: inviter.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const inviteeEmail = 'david-replay@example.test';
    const invitation = await createInvitationFixture(prisma, {
      organizationId: org.id,
      invitedByMembershipId: inviterMembership.id,
      email: inviteeEmail,
      status: 'PENDING',
    });

    const inviteeUser = await createUserFixture(prisma, { email: inviteeEmail });

    // First acceptance succeeds
    const res1 = await executeInvitationAcceptanceTransaction(prisma, {
      invitationId: invitation.id,
      organizationId: org.id,
      user: inviteeUser,
    });
    trackRecord('memberships', res1.membership.id);

    // Second acceptance must fail
    await expect(
      executeInvitationAcceptanceTransaction(prisma, {
        invitationId: invitation.id,
        organizationId: org.id,
        user: inviteeUser,
      })
    ).rejects.toThrow('Invitation cannot be accepted: invalid status, expired, or already accepted/revoked.');
  });

  test('revoked invitation cannot be accepted', async () => {
    const org = await createOrganizationFixture(prisma);
    const inviter = await createUserFixture(prisma);
    const inviterMembership = await createMembershipFixture(prisma, {
      userId: inviter.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const inviteeEmail = 'eve-revoked@example.test';
    const invitation = await createInvitationFixture(prisma, {
      organizationId: org.id,
      invitedByMembershipId: inviterMembership.id,
      email: inviteeEmail,
      status: 'REVOKED',
    });

    const inviteeUser = await createUserFixture(prisma, { email: inviteeEmail });

    await expect(
      executeInvitationAcceptanceTransaction(prisma, {
        invitationId: invitation.id,
        organizationId: org.id,
        user: inviteeUser,
      })
    ).rejects.toThrow('Invitation cannot be accepted: invalid status, expired, or already accepted/revoked.');
  });

  test('expired invitation cannot be accepted', async () => {
    const org = await createOrganizationFixture(prisma);
    const inviter = await createUserFixture(prisma);
    const inviterMembership = await createMembershipFixture(prisma, {
      userId: inviter.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const inviteeEmail = 'frank-expired@example.test';
    const now = Date.now();
    const invitation = await createInvitationFixture(prisma, {
      organizationId: org.id,
      invitedByMembershipId: inviterMembership.id,
      email: inviteeEmail,
      expiresAt: new Date(now + 10000), // expires in 10s
    });

    const inviteeUser = await createUserFixture(prisma, { email: inviteeEmail });

    await expect(
      executeInvitationAcceptanceTransaction(prisma, {
        invitationId: invitation.id,
        organizationId: org.id,
        user: inviteeUser,
        acceptanceTime: new Date(now + 20000), // 20s later
      })
    ).rejects.toThrow('Invitation cannot be accepted: invalid status, expired, or already accepted/revoked.');
  });

  test('invitation at exact expiration boundary cannot be accepted (expiresAt must be strictly greater)', async () => {
    const org = await createOrganizationFixture(prisma);
    const inviter = await createUserFixture(prisma);
    const inviterMembership = await createMembershipFixture(prisma, {
      userId: inviter.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const inviteeEmail = 'boundary-invitee@example.test';
    const boundaryTime = new Date(Date.now() + 60000);
    const invitation = await createInvitationFixture(prisma, {
      organizationId: org.id,
      invitedByMembershipId: inviterMembership.id,
      email: inviteeEmail,
      expiresAt: boundaryTime,
    });

    const inviteeUser = await createUserFixture(prisma, { email: inviteeEmail });

    await expect(
      executeInvitationAcceptanceTransaction(prisma, {
        invitationId: invitation.id,
        organizationId: org.id,
        user: inviteeUser,
        acceptanceTime: boundaryTime,
      })
    ).rejects.toThrow('Invitation cannot be accepted: invalid status, expired, or already accepted/revoked.');
  });

  test('mismatched user email is rejected by the acceptance pattern', async () => {
    const org = await createOrganizationFixture(prisma);
    const inviter = await createUserFixture(prisma);
    const inviterMembership = await createMembershipFixture(prisma, {
      userId: inviter.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const invitation = await createInvitationFixture(prisma, {
      organizationId: org.id,
      invitedByMembershipId: inviterMembership.id,
      email: 'intended-invitee@example.test',
      status: 'PENDING',
    });

    const impersonatingUser = await createUserFixture(prisma, { email: 'different-user@example.test' });

    await expect(
      executeInvitationAcceptanceTransaction(prisma, {
        invitationId: invitation.id,
        organizationId: org.id,
        user: impersonatingUser,
      })
    ).rejects.toThrow(/Email mismatch/);
  });

  test('concurrent acceptance attempts result in exactly one successful acceptance and one membership', async () => {
    const org = await createOrganizationFixture(prisma);
    const inviter = await createUserFixture(prisma);
    const inviterMembership = await createMembershipFixture(prisma, {
      userId: inviter.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const email = 'concurrent-accept@example.test';
    const invitation = await createInvitationFixture(prisma, {
      organizationId: org.id,
      invitedByMembershipId: inviterMembership.id,
      email,
      status: 'PENDING',
    });

    const user = await createUserFixture(prisma, { email });

    const attempt1 = executeInvitationAcceptanceTransaction(prisma, {
      invitationId: invitation.id,
      organizationId: org.id,
      user,
    });

    const attempt2 = executeInvitationAcceptanceTransaction(prisma, {
      invitationId: invitation.id,
      organizationId: org.id,
      user,
    });

    const results = await Promise.allSettled([attempt1, attempt2]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);

    const winner = fulfilled[0].value;
    trackRecord('memberships', winner.membership.id);

    // Exactly 1 membership created
    const memberships = await prisma.membership.findMany({
      where: { userId: user.id, organizationId: org.id },
    });
    expect(memberships.length).toBe(1);

    // Invitation is marked ACCEPTED
    const updatedInv = await prisma.invitation.findUnique({ where: { id: invitation.id } });
    expect(updatedInv.status).toBe('ACCEPTED');
  });

  test('existing membership conflict does not leave inconsistent invitation state', async () => {
    const org = await createOrganizationFixture(prisma);
    const inviter = await createUserFixture(prisma);
    const inviterMembership = await createMembershipFixture(prisma, {
      userId: inviter.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const email = 'existing-member-conflict@example.test';
    const user = await createUserFixture(prisma, { email });

    // User ALREADY has a membership in this organization
    const existingMembership = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
      role: 'DEVELOPER',
    });

    const invitation = await createInvitationFixture(prisma, {
      organizationId: org.id,
      invitedByMembershipId: inviterMembership.id,
      email,
      role: 'TEAM_LEAD',
      status: 'PENDING',
    });

    // Acceptance must fail because uq_memberships_user_organization rejects duplicate membership
    let error = null;
    try {
      await executeInvitationAcceptanceTransaction(prisma, {
        invitationId: invitation.id,
        organizationId: org.id,
        user,
      });
    } catch (err) {
      error = err;
    }

    expect(error).not.toBeNull();
    expect(error.message || error.code).toMatch(/uq_memberships_user_organization|unique constraint|P2002|23505/i);

    // Invitation must remain PENDING because transaction rolled back
    const persistedInv = await prisma.invitation.findUnique({ where: { id: invitation.id } });
    expect(persistedInv.status).toBe('PENDING');
    expect(persistedInv.acceptedAt).toBeNull();
  });
});
