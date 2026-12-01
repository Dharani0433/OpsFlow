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

describe('Concurrent Invitation & Replacement Transaction Tests (Milestone B3.8.6)', () => {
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
   * Helper pattern for atomic replacement of an expired pending invitation:
   * 1. Conditionally revoke old expired invitation:
   *    WHERE organization_id = :orgId AND email = :email AND status = 'PENDING' AND expires_at <= :now
   *    SET status = 'REVOKED', revoked_at = :now
   * 2. Insert new PENDING invitation
   * 3. Rolls back atomically if any error occurs
   */
  async function replaceExpiredInvitationTransaction(prismaClient, {
    organizationId,
    invitedByMembershipId,
    email,
    newRole = 'DEVELOPER',
    newTokenHash = generateTokenHash(),
    replacementTime = new Date(),
    injectedError = false,
  }) {
    return await prismaClient.$transaction(async (tx) => {
      // 1. Conditionally revoke expired pending invitation
      const revokeResult = await tx.invitation.updateMany({
        where: {
          organizationId,
          email: email.toLowerCase(),
          status: 'PENDING',
          expiresAt: { lte: replacementTime },
        },
        data: {
          status: 'REVOKED',
          revokedAt: replacementTime,
        },
      });

      if (injectedError) {
        throw new Error('Injected Error: Simulated failure during replacement creation');
      }

      // 2. Create new PENDING replacement invitation
      const newInvitation = await tx.invitation.create({
        data: {
          organizationId,
          invitedByMembershipId,
          email: email.toLowerCase(),
          role: newRole,
          tokenHash: newTokenHash,
          status: 'PENDING',
          expiresAt: new Date(replacementTime.getTime() + 7 * 24 * 60 * 60 * 1000), // +7 days
        },
      });

      return { revokedCount: revokeResult.count, newInvitation };
    });
  }

  test('two concurrent pending invitations for same organization and email cannot both succeed', async () => {
    const org = await createOrganizationFixture(prisma);
    const inviter = await createUserFixture(prisma);
    const membership = await createMembershipFixture(prisma, {
      userId: inviter.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const email = 'concurrent-invite@example.test';

    const p1 = prisma.invitation.create({
      data: {
        organizationId: org.id,
        invitedByMembershipId: membership.id,
        email,
        role: 'DEVELOPER',
        tokenHash: generateTokenHash(),
        status: 'PENDING',
        expiresAt: new Date(Date.now() + 86400000),
      },
    });

    const p2 = prisma.invitation.create({
      data: {
        organizationId: org.id,
        invitedByMembershipId: membership.id,
        email,
        role: 'TEAM_LEAD',
        tokenHash: generateTokenHash(),
        status: 'PENDING',
        expiresAt: new Date(Date.now() + 86400000),
      },
    });

    const results = await Promise.allSettled([p1, p2]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);

    trackRecord('invitations', fulfilled[0].value.id);

    // Loser failed on partial unique index uq_invitations_pending
    const loserError = rejected[0].reason;
    expect(loserError.message || loserError.code).toMatch(/uq_invitations_pending|unique constraint|P2002|23505/i);

    // Verify exactly 1 pending invitation exists
    const pendingList = await prisma.invitation.findMany({
      where: { organizationId: org.id, email, status: 'PENDING' },
    });
    expect(pendingList.length).toBe(1);
  });

  test('same email can receive pending invitations from different organizations concurrently', async () => {
    const orgA = await createOrganizationFixture(prisma);
    const orgB = await createOrganizationFixture(prisma);

    const userA = await createUserFixture(prisma);
    const userB = await createUserFixture(prisma);

    const memA = await createMembershipFixture(prisma, { userId: userA.id, organizationId: orgA.id, role: 'OWNER' });
    const memB = await createMembershipFixture(prisma, { userId: userB.id, organizationId: orgB.id, role: 'OWNER' });

    const sharedEmail = 'shared-invitee-orgs@example.test';

    const [invA, invB] = await Promise.all([
      createInvitationFixture(prisma, {
        organizationId: orgA.id,
        invitedByMembershipId: memA.id,
        email: sharedEmail,
        status: 'PENDING',
      }),
      createInvitationFixture(prisma, {
        organizationId: orgB.id,
        invitedByMembershipId: memB.id,
        email: sharedEmail,
        status: 'PENDING',
      }),
    ]);

    expect(invA.id).toBeDefined();
    expect(invB.id).toBeDefined();
    expect(invA.organizationId).toBe(orgA.id);
    expect(invB.organizationId).toBe(orgB.id);
  });

  test('expired invitation still marked PENDING blocks replacement because of uq_invitations_pending', async () => {
    const org = await createOrganizationFixture(prisma);
    const inviter = await createUserFixture(prisma);
    const membership = await createMembershipFixture(prisma, {
      userId: inviter.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const email = 'expired-blocking@example.test';
    const now = Date.now();

    // Insert invitation that expired 1 day ago but still marked PENDING
    const oldId = crypto.randomUUID();
    await prisma.$executeRaw`
      INSERT INTO "invitations" ("id", "organization_id", "invited_by_membership_id", "email", "role", "token_hash", "status", "expires_at", "created_at", "updated_at")
      VALUES (${oldId}::uuid, ${org.id}::uuid, ${membership.id}::uuid, ${email}, 'DEVELOPER'::"membership_role", ${generateTokenHash()}, 'PENDING'::"invitation_status", NOW() - interval '1 day', NOW() - interval '2 days', NOW());
    `;
    trackRecord('invitations', oldId);

    // Direct attempt to create new PENDING invitation fails due to partial unique index
    let error = null;
    try {
      await prisma.invitation.create({
        data: {
          organizationId: org.id,
          invitedByMembershipId: membership.id,
          email,
          role: 'DEVELOPER',
          tokenHash: generateTokenHash(),
          status: 'PENDING',
          expiresAt: new Date(now + 86400000),
        },
      });
    } catch (err) {
      error = err;
    }

    expect(error).not.toBeNull();
    expect(error.message || error.code).toMatch(/uq_invitations_pending|unique constraint|P2002|23505/i);
  });

  test('atomic replacement: expired invitation revocation and replacement creation succeed in one transaction', async () => {
    const org = await createOrganizationFixture(prisma);
    const inviter = await createUserFixture(prisma);
    const membership = await createMembershipFixture(prisma, {
      userId: inviter.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const email = 'atomic-replacement@example.test';

    // Insert expired pending invitation
    const oldId = crypto.randomUUID();
    await prisma.$executeRaw`
      INSERT INTO "invitations" ("id", "organization_id", "invited_by_membership_id", "email", "role", "token_hash", "status", "expires_at", "created_at", "updated_at")
      VALUES (${oldId}::uuid, ${org.id}::uuid, ${membership.id}::uuid, ${email}, 'DEVELOPER'::"membership_role", ${generateTokenHash()}, 'PENDING'::"invitation_status", NOW() - interval '1 day', NOW() - interval '2 days', NOW());
    `;
    trackRecord('invitations', oldId);

    // Execute atomic replacement
    const result = await replaceExpiredInvitationTransaction(prisma, {
      organizationId: org.id,
      invitedByMembershipId: membership.id,
      email,
      newRole: 'TEAM_LEAD',
    });

    trackRecord('invitations', result.newInvitation.id);

    expect(result.revokedCount).toBe(1);
    expect(result.newInvitation.role).toBe('TEAM_LEAD');
    expect(result.newInvitation.status).toBe('PENDING');

    // Verify old invitation was transitioned to REVOKED
    const oldInv = await prisma.invitation.findUnique({ where: { id: oldId } });
    expect(oldInv.status).toBe('REVOKED');
    expect(oldInv.revokedAt).not.toBeNull();

    // Verify only 1 PENDING invitation exists
    const pendingList = await prisma.invitation.findMany({
      where: { organizationId: org.id, email, status: 'PENDING' },
    });
    expect(pendingList.length).toBe(1);
    expect(pendingList[0].id).toBe(result.newInvitation.id);
  });

  test('rollback: failure during replacement creation rolls back old invitation revocation', async () => {
    const org = await createOrganizationFixture(prisma);
    const inviter = await createUserFixture(prisma);
    const membership = await createMembershipFixture(prisma, {
      userId: inviter.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const email = 'rollback-replacement@example.test';

    const oldId = crypto.randomUUID();
    await prisma.$executeRaw`
      INSERT INTO "invitations" ("id", "organization_id", "invited_by_membership_id", "email", "role", "token_hash", "status", "expires_at", "created_at", "updated_at")
      VALUES (${oldId}::uuid, ${org.id}::uuid, ${membership.id}::uuid, ${email}, 'DEVELOPER'::"membership_role", ${generateTokenHash()}, 'PENDING'::"invitation_status", NOW() - interval '1 day', NOW() - interval '2 days', NOW());
    `;
    trackRecord('invitations', oldId);

    let error = null;
    try {
      await replaceExpiredInvitationTransaction(prisma, {
        organizationId: org.id,
        invitedByMembershipId: membership.id,
        email,
        injectedError: true, // Fail after revocation
      });
    } catch (err) {
      error = err;
    }

    expect(error).not.toBeNull();
    expect(error.message).toBe('Injected Error: Simulated failure during replacement creation');

    // Old invitation must remain in PENDING state because transaction rolled back
    const oldInv = await prisma.invitation.findUnique({ where: { id: oldId } });
    expect(oldInv.status).toBe('PENDING');
    expect(oldInv.revokedAt).toBeNull();
  });

  test('non-expired pending invitation is NOT revoked by the expired-invitation replacement pattern', async () => {
    const org = await createOrganizationFixture(prisma);
    const inviter = await createUserFixture(prisma);
    const membership = await createMembershipFixture(prisma, {
      userId: inviter.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const email = 'active-pending-safe@example.test';

    // Invitation with expiration 3 days in the future (unexpired)
    const activeInv = await createInvitationFixture(prisma, {
      organizationId: org.id,
      invitedByMembershipId: membership.id,
      email,
      expiresAt: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
      status: 'PENDING',
    });

    // Attempting replacement pattern with current timestamp must fail to revoke active invitation,
    // and subsequent insert will fail with unique constraint violation uq_invitations_pending
    let error = null;
    try {
      await replaceExpiredInvitationTransaction(prisma, {
        organizationId: org.id,
        invitedByMembershipId: membership.id,
        email,
        replacementTime: new Date(),
      });
    } catch (err) {
      error = err;
    }

    expect(error).not.toBeNull();
    expect(error.message || error.code).toMatch(/uq_invitations_pending|unique constraint|P2002|23505/i);

    // Active invitation was NOT revoked
    const persisted = await prisma.invitation.findUnique({ where: { id: activeInv.id } });
    expect(persisted.status).toBe('PENDING');
    expect(persisted.revokedAt).toBeNull();
  });

  test('concurrent replacement attempts leave at most one pending invitation', async () => {
    const org = await createOrganizationFixture(prisma);
    const inviter = await createUserFixture(prisma);
    const membership = await createMembershipFixture(prisma, {
      userId: inviter.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const email = 'concurrent-replacement@example.test';

    // Insert expired invitation
    const oldId = crypto.randomUUID();
    await prisma.$executeRaw`
      INSERT INTO "invitations" ("id", "organization_id", "invited_by_membership_id", "email", "role", "token_hash", "status", "expires_at", "created_at", "updated_at")
      VALUES (${oldId}::uuid, ${org.id}::uuid, ${membership.id}::uuid, ${email}, 'DEVELOPER'::"membership_role", ${generateTokenHash()}, 'PENDING'::"invitation_status", NOW() - interval '1 day', NOW() - interval '2 days', NOW());
    `;
    trackRecord('invitations', oldId);

    const replacementTime = new Date();

    const t1 = replaceExpiredInvitationTransaction(prisma, {
      organizationId: org.id,
      invitedByMembershipId: membership.id,
      email,
      replacementTime,
    });

    const t2 = replaceExpiredInvitationTransaction(prisma, {
      organizationId: org.id,
      invitedByMembershipId: membership.id,
      email,
      replacementTime,
    });

    const results = await Promise.allSettled([t1, t2]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');

    // At most 1 replacement can succeed (the second will conflict on uq_invitations_pending)
    expect(fulfilled.length).toBe(1);
    trackRecord('invitations', fulfilled[0].value.newInvitation.id);

    const pendingList = await prisma.invitation.findMany({
      where: { organizationId: org.id, email, status: 'PENDING' },
    });
    expect(pendingList.length).toBe(1);
  });
});
