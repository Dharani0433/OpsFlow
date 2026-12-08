import crypto from 'crypto';
import { setupTestDatabase, disconnectTestDatabase } from '../helpers/testDatabase.js';
import {
  cleanTrackedRecords,
  verifyNoUnexpectedPreExistingRecords,
  verifyAllTablesEmpty,
  trackRecord,
  untrackRecord,
} from '../helpers/cleanup.js';
import {
  createUserFixture,
  createOrganizationFixture,
  createMembershipFixture,
  createInvitationFixture,
  generateTokenHash,
} from '../helpers/fixtures.js';

describe('Invitation Model Constraint & Integrity Integration Tests (Milestone B3.8.5)', () => {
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

  test('nonexistent organizationId is rejected by invitations_organization_id_fkey (P2003 / 23503)', async () => {
    const user = await createUserFixture(prisma);
    const org = await createOrganizationFixture(prisma);
    const inviterMembership = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const nonExistentOrgId = crypto.randomUUID();
    const tokenHash = generateTokenHash();

    let error = null;
    try {
      await prisma.invitation.create({
        data: {
          organizationId: nonExistentOrgId,
          invitedByMembershipId: inviterMembership.id,
          email: 'invitee-org-fk@example.test',
          role: 'DEVELOPER',
          tokenHash,
          expiresAt: new Date(Date.now() + 86400000),
        },
      });
    } catch (err) {
      error = err;
    }
    expect(error).not.toBeNull();
    expect(error.code || error.message).toMatch(/P2003|invitations_organization_id_fkey|23503|foreign key/i);
  });

  test('nonexistent inviter membership is rejected by composite foreign key (P2003 / 23503)', async () => {
    const org = await createOrganizationFixture(prisma);
    const nonExistentMembershipId = crypto.randomUUID();
    const tokenHash = generateTokenHash();

    let error = null;
    try {
      await prisma.invitation.create({
        data: {
          organizationId: org.id,
          invitedByMembershipId: nonExistentMembershipId,
          email: 'invitee-inviter-fk@example.test',
          role: 'DEVELOPER',
          tokenHash,
          expiresAt: new Date(Date.now() + 86400000),
        },
      });
    } catch (err) {
      error = err;
    }
    expect(error).not.toBeNull();
    expect(error.code || error.message).toMatch(/P2003|invitations_invited_by_membership_id_organization_id_fkey|23503|foreign key/i);
  });

  test('inviter membership belonging to a DIFFERENT organization is rejected by composite foreign key (P2003 / 23503)', async () => {
    const orgA = await createOrganizationFixture(prisma);
    const orgB = await createOrganizationFixture(prisma);
    const user = await createUserFixture(prisma);

    // Membership in orgA
    const membershipInOrgA = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: orgA.id,
      role: 'OWNER',
    });

    const tokenHash = generateTokenHash();

    // Attempt to invite into orgB using membershipInOrgA
    let error = null;
    try {
      await prisma.invitation.create({
        data: {
          organizationId: orgB.id,
          invitedByMembershipId: membershipInOrgA.id,
          email: 'cross-org-invite@example.test',
          role: 'DEVELOPER',
          tokenHash,
          expiresAt: new Date(Date.now() + 86400000),
        },
      });
    } catch (err) {
      error = err;
    }
    expect(error).not.toBeNull();
    expect(error.code || error.message).toMatch(/P2003|invitations_invited_by_membership_id_organization_id_fkey|23503|foreign key/i);
  });

  test('duplicate tokenHash is rejected by uq_invitations_token_hash unique constraint (P2002 / 23505)', async () => {
    const org = await createOrganizationFixture(prisma);
    const user = await createUserFixture(prisma);
    const membership = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const tokenHash = generateTokenHash();

    await createInvitationFixture(prisma, {
      organizationId: org.id,
      invitedByMembershipId: membership.id,
      email: 'invitee1@example.test',
      tokenHash,
    });

    // Attempt second invitation with same tokenHash
    let error = null;
    try {
      await prisma.invitation.create({
        data: {
          organizationId: org.id,
          invitedByMembershipId: membership.id,
          email: 'invitee2@example.test',
          role: 'PROJECT_MANAGER',
          tokenHash,
          expiresAt: new Date(Date.now() + 86400000),
        },
      });
    } catch (err) {
      error = err;
    }
    expect(error).not.toBeNull();
    expect(error.code || error.message).toMatch(/P2002|uq_invitations_token_hash|23505|unique constraint/i);
  });

  test('invalid tokenHash format is rejected by chk_invitations_token_hash_format (23514)', async () => {
    const org = await createOrganizationFixture(prisma);
    const user = await createUserFixture(prisma);
    const membership = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const invalidHashes = [
      'a'.repeat(63), // too short
      'a'.repeat(65), // too long
      'g'.repeat(64), // non-hex
      'A'.repeat(64), // uppercase
      '1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdeG', // invalid char
    ];

    for (const tokenHash of invalidHashes) {
      const id = crypto.randomUUID();
      let error = null;
      try {
        await prisma.$executeRaw`
          INSERT INTO "invitations" ("id", "organization_id", "invited_by_membership_id", "email", "role", "token_hash", "status", "expires_at", "created_at", "updated_at")
          VALUES (${id}::uuid, ${org.id}::uuid, ${membership.id}::uuid, 'invalid-hash@example.test', 'DEVELOPER'::"membership_role", ${tokenHash}, 'PENDING'::"invitation_status", NOW() + interval '1 day', NOW(), NOW());
        `;
      } catch (err) {
        error = err;
      }
      expect(error).not.toBeNull();
      expect(error.message || error.code).toMatch(/chk_invitations_token_hash_format|23514|check constraint/i);
    }
  });

  test('uppercase invitation email is rejected by chk_invitations_email_lowercase (23514)', async () => {
    const org = await createOrganizationFixture(prisma);
    const user = await createUserFixture(prisma);
    const membership = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const tokenHash = generateTokenHash();
    const id = crypto.randomUUID();

    let error = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "invitations" ("id", "organization_id", "invited_by_membership_id", "email", "role", "token_hash", "status", "expires_at", "created_at", "updated_at")
        VALUES (${id}::uuid, ${org.id}::uuid, ${membership.id}::uuid, 'UPPERCASE@example.test', 'DEVELOPER'::"membership_role", ${tokenHash}, 'PENDING'::"invitation_status", NOW() + interval '1 day', NOW(), NOW());
      `;
    } catch (err) {
      error = err;
    }
    expect(error).not.toBeNull();
    expect(error.message || error.code).toMatch(/chk_invitations_email_lowercase|23514|check constraint/i);
  });

  test('OWNER role invitation is rejected by chk_invitations_no_owner (23514)', async () => {
    const org = await createOrganizationFixture(prisma);
    const user = await createUserFixture(prisma);
    const membership = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const tokenHash = generateTokenHash();
    const id = crypto.randomUUID();

    let error = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "invitations" ("id", "organization_id", "invited_by_membership_id", "email", "role", "token_hash", "status", "expires_at", "created_at", "updated_at")
        VALUES (${id}::uuid, ${org.id}::uuid, ${membership.id}::uuid, 'owner-invite@example.test', 'OWNER'::"membership_role", ${tokenHash}, 'PENDING'::"invitation_status", NOW() + interval '1 day', NOW(), NOW());
      `;
    } catch (err) {
      error = err;
    }
    expect(error).not.toBeNull();
    expect(error.message || error.code).toMatch(/chk_invitations_no_owner|23514|check constraint/i);
  });

  test('duplicate PENDING invitations for same organization and email are rejected by uq_invitations_pending (P2002 / 23505)', async () => {
    const org = await createOrganizationFixture(prisma);
    const user = await createUserFixture(prisma);
    const membership = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const email = 'duplicate-pending@example.test';

    await createInvitationFixture(prisma, {
      organizationId: org.id,
      invitedByMembershipId: membership.id,
      email,
      status: 'PENDING',
    });

    // Attempt second PENDING invitation for same org and email
    let error = null;
    try {
      await prisma.invitation.create({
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
    } catch (err) {
      error = err;
    }
    expect(error).not.toBeNull();
    expect(error.code || error.message).toMatch(/P2002|uq_invitations_pending|23505|unique constraint/i);
  });

  test('same email CAN receive pending invitations from DIFFERENT organizations', async () => {
    const orgA = await createOrganizationFixture(prisma);
    const orgB = await createOrganizationFixture(prisma);
    const user = await createUserFixture(prisma);

    const memA = await createMembershipFixture(prisma, { userId: user.id, organizationId: orgA.id, role: 'OWNER' });
    const memB = await createMembershipFixture(prisma, { userId: user.id, organizationId: orgB.id, role: 'OWNER' });

    const sharedEmail = 'shared-invitee@example.test';

    const invA = await createInvitationFixture(prisma, {
      organizationId: orgA.id,
      invitedByMembershipId: memA.id,
      email: sharedEmail,
      status: 'PENDING',
    });

    const invB = await createInvitationFixture(prisma, {
      organizationId: orgB.id,
      invitedByMembershipId: memB.id,
      email: sharedEmail,
      status: 'PENDING',
    });

    expect(invA.id).toBeDefined();
    expect(invB.id).toBeDefined();
    expect(invA.id).not.toBe(invB.id);
  });

  test('historical ACCEPTED or REVOKED invitations do not block a new PENDING invitation for same organization and email', async () => {
    const org = await createOrganizationFixture(prisma);
    const user = await createUserFixture(prisma);
    const membership = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const email = 'reinvited@example.test';

    // 1. Create and accept an invitation
    const now = Date.now();
    const acceptedInv = await prisma.invitation.create({
      data: {
        organizationId: org.id,
        invitedByMembershipId: membership.id,
        email,
        role: 'DEVELOPER',
        tokenHash: generateTokenHash(),
        status: 'ACCEPTED',
        createdAt: new Date(now - 100000),
        expiresAt: new Date(now + 100000),
        acceptedAt: new Date(now - 50000),
      },
    });
    trackRecord('invitations', acceptedInv.id);

    // 2. Create and revoke an invitation
    const revokedInv = await prisma.invitation.create({
      data: {
        organizationId: org.id,
        invitedByMembershipId: membership.id,
        email,
        role: 'DEVELOPER',
        tokenHash: generateTokenHash(),
        status: 'REVOKED',
        createdAt: new Date(now - 40000),
        expiresAt: new Date(now + 100000),
        revokedAt: new Date(now - 20000),
      },
    });
    trackRecord('invitations', revokedInv.id);

    // 3. New PENDING invitation for the same org and email must succeed
    const pendingInv = await createInvitationFixture(prisma, {
      organizationId: org.id,
      invitedByMembershipId: membership.id,
      email,
      status: 'PENDING',
    });

    expect(pendingInv.id).toBeDefined();
    expect(pendingInv.status).toBe('PENDING');
  });

  test('PENDING invitations with acceptedAt or revokedAt populated are rejected by chk_invitations_status_timestamps (23514)', async () => {
    const org = await createOrganizationFixture(prisma);
    const user = await createUserFixture(prisma);
    const membership = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const id1 = crypto.randomUUID();
    let error1 = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "invitations" ("id", "organization_id", "invited_by_membership_id", "email", "role", "token_hash", "status", "expires_at", "accepted_at", "created_at", "updated_at")
        VALUES (${id1}::uuid, ${org.id}::uuid, ${membership.id}::uuid, 'pending-with-accepted@example.test', 'DEVELOPER'::"membership_role", ${generateTokenHash()}, 'PENDING'::"invitation_status", NOW() + interval '1 day', NOW(), NOW(), NOW());
      `;
    } catch (err) {
      error1 = err;
    }
    expect(error1).not.toBeNull();
    expect(error1.message || error1.code).toMatch(/chk_invitations_status_timestamps|23514|check constraint/i);

    const id2 = crypto.randomUUID();
    let error2 = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "invitations" ("id", "organization_id", "invited_by_membership_id", "email", "role", "token_hash", "status", "expires_at", "revoked_at", "created_at", "updated_at")
        VALUES (${id2}::uuid, ${org.id}::uuid, ${membership.id}::uuid, 'pending-with-revoked@example.test', 'DEVELOPER'::"membership_role", ${generateTokenHash()}, 'PENDING'::"invitation_status", NOW() + interval '1 day', NOW(), NOW(), NOW());
      `;
    } catch (err) {
      error2 = err;
    }
    expect(error2).not.toBeNull();
    expect(error2.message || error2.code).toMatch(/chk_invitations_status_timestamps|23514|check constraint/i);
  });

  test('ACCEPTED invitations without acceptedAt or with revokedAt populated are rejected by chk_invitations_status_timestamps (23514)', async () => {
    const org = await createOrganizationFixture(prisma);
    const user = await createUserFixture(prisma);
    const membership = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    // ACCEPTED without acceptedAt
    const id1 = crypto.randomUUID();
    let error1 = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "invitations" ("id", "organization_id", "invited_by_membership_id", "email", "role", "token_hash", "status", "expires_at", "created_at", "updated_at")
        VALUES (${id1}::uuid, ${org.id}::uuid, ${membership.id}::uuid, 'accepted-no-timestamp@example.test', 'DEVELOPER'::"membership_role", ${generateTokenHash()}, 'ACCEPTED'::"invitation_status", NOW() + interval '1 day', NOW(), NOW());
      `;
    } catch (err) {
      error1 = err;
    }
    expect(error1).not.toBeNull();
    expect(error1.message || error1.code).toMatch(/chk_invitations_status_timestamps|23514|check constraint/i);

    // ACCEPTED with revokedAt populated
    const id2 = crypto.randomUUID();
    let error2 = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "invitations" ("id", "organization_id", "invited_by_membership_id", "email", "role", "token_hash", "status", "expires_at", "accepted_at", "revoked_at", "created_at", "updated_at")
        VALUES (${id2}::uuid, ${org.id}::uuid, ${membership.id}::uuid, 'accepted-with-revoked@example.test', 'DEVELOPER'::"membership_role", ${generateTokenHash()}, 'ACCEPTED'::"invitation_status", NOW() + interval '1 day', NOW(), NOW(), NOW(), NOW());
      `;
    } catch (err) {
      error2 = err;
    }
    expect(error2).not.toBeNull();
    expect(error2.message || error2.code).toMatch(/chk_invitations_status_timestamps|23514|check constraint/i);
  });

  test('REVOKED invitations without revokedAt or with acceptedAt populated are rejected by chk_invitations_status_timestamps (23514)', async () => {
    const org = await createOrganizationFixture(prisma);
    const user = await createUserFixture(prisma);
    const membership = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    // REVOKED without revokedAt
    const id1 = crypto.randomUUID();
    let error1 = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "invitations" ("id", "organization_id", "invited_by_membership_id", "email", "role", "token_hash", "status", "expires_at", "created_at", "updated_at")
        VALUES (${id1}::uuid, ${org.id}::uuid, ${membership.id}::uuid, 'revoked-no-timestamp@example.test', 'DEVELOPER'::"membership_role", ${generateTokenHash()}, 'REVOKED'::"invitation_status", NOW() + interval '1 day', NOW(), NOW());
      `;
    } catch (err) {
      error1 = err;
    }
    expect(error1).not.toBeNull();
    expect(error1.message || error1.code).toMatch(/chk_invitations_status_timestamps|23514|check constraint/i);

    // REVOKED with acceptedAt populated
    const id2 = crypto.randomUUID();
    let error2 = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "invitations" ("id", "organization_id", "invited_by_membership_id", "email", "role", "token_hash", "status", "expires_at", "accepted_at", "revoked_at", "created_at", "updated_at")
        VALUES (${id2}::uuid, ${org.id}::uuid, ${membership.id}::uuid, 'revoked-with-accepted@example.test', 'DEVELOPER'::"membership_role", ${generateTokenHash()}, 'REVOKED'::"invitation_status", NOW() + interval '1 day', NOW(), NOW(), NOW(), NOW());
      `;
    } catch (err) {
      error2 = err;
    }
    expect(error2).not.toBeNull();
    expect(error2.message || error2.code).toMatch(/chk_invitations_status_timestamps|23514|check constraint/i);
  });

  test('acceptedAt chronology invariants: acceptedAt < createdAt or acceptedAt >= expiresAt are rejected (23514)', async () => {
    const org = await createOrganizationFixture(prisma);
    const user = await createUserFixture(prisma);
    const membership = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    // acceptedAt < createdAt
    const id1 = crypto.randomUUID();
    let error1 = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "invitations" ("id", "organization_id", "invited_by_membership_id", "email", "role", "token_hash", "status", "expires_at", "accepted_at", "created_at", "updated_at")
        VALUES (${id1}::uuid, ${org.id}::uuid, ${membership.id}::uuid, 'accepted-before-created@example.test', 'DEVELOPER'::"membership_role", ${generateTokenHash()}, 'ACCEPTED'::"invitation_status", NOW() + interval '1 day', NOW() - interval '1 hour', NOW(), NOW());
      `;
    } catch (err) {
      error1 = err;
    }
    expect(error1).not.toBeNull();
    expect(error1.message || error1.code).toMatch(/chk_invitations_status_timestamps|23514|check constraint/i);

    // acceptedAt >= expiresAt
    const id2 = crypto.randomUUID();
    let error2 = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "invitations" ("id", "organization_id", "invited_by_membership_id", "email", "role", "token_hash", "status", "expires_at", "accepted_at", "created_at", "updated_at")
        VALUES (${id2}::uuid, ${org.id}::uuid, ${membership.id}::uuid, 'accepted-after-expired@example.test', 'DEVELOPER'::"membership_role", ${generateTokenHash()}, 'ACCEPTED'::"invitation_status", NOW() + interval '1 hour', NOW() + interval '2 hours', NOW(), NOW());
      `;
    } catch (err) {
      error2 = err;
    }
    expect(error2).not.toBeNull();
    expect(error2.message || error2.code).toMatch(/chk_invitations_status_timestamps|23514|check constraint/i);
  });

  test('revokedAt chronology invariant: revokedAt < createdAt is rejected (23514)', async () => {
    const org = await createOrganizationFixture(prisma);
    const user = await createUserFixture(prisma);
    const membership = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const id = crypto.randomUUID();
    let error = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "invitations" ("id", "organization_id", "invited_by_membership_id", "email", "role", "token_hash", "status", "expires_at", "revoked_at", "created_at", "updated_at")
        VALUES (${id}::uuid, ${org.id}::uuid, ${membership.id}::uuid, 'revoked-before-created@example.test', 'DEVELOPER'::"membership_role", ${generateTokenHash()}, 'REVOKED'::"invitation_status", NOW() + interval '1 day', NOW() - interval '1 hour', NOW(), NOW());
      `;
    } catch (err) {
      error = err;
    }
    expect(error).not.toBeNull();
    expect(error.message || error.code).toMatch(/chk_invitations_status_timestamps|23514|check constraint/i);
  });

  test('expiresAt earlier than or equal to createdAt is rejected by chk_invitations_expiration (23514)', async () => {
    const org = await createOrganizationFixture(prisma);
    const user = await createUserFixture(prisma);
    const membership = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const id = crypto.randomUUID();
    let error = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "invitations" ("id", "organization_id", "invited_by_membership_id", "email", "role", "token_hash", "status", "expires_at", "created_at", "updated_at")
        VALUES (${id}::uuid, ${org.id}::uuid, ${membership.id}::uuid, 'expires-before-created@example.test', 'DEVELOPER'::"membership_role", ${generateTokenHash()}, 'PENDING'::"invitation_status", NOW() - interval '1 day', NOW(), NOW());
      `;
    } catch (err) {
      error = err;
    }
    expect(error).not.toBeNull();
    expect(error.message || error.code).toMatch(/chk_invitations_expiration|23514|check constraint/i);
  });

  test('valid invitation status and timestamp combinations are accepted', async () => {
    const org = await createOrganizationFixture(prisma);
    const user = await createUserFixture(prisma);
    const membership = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const now = Date.now();

    // 1. Valid PENDING
    const pendingInv = await prisma.invitation.create({
      data: {
        organizationId: org.id,
        invitedByMembershipId: membership.id,
        email: 'valid-pending@example.test',
        role: 'DEVELOPER',
        tokenHash: generateTokenHash(),
        status: 'PENDING',
        expiresAt: new Date(now + 86400000),
      },
    });
    trackRecord('invitations', pendingInv.id);
    expect(pendingInv.status).toBe('PENDING');
    expect(pendingInv.acceptedAt).toBeNull();
    expect(pendingInv.revokedAt).toBeNull();

    // 2. Valid ACCEPTED (acceptedAt >= createdAt and acceptedAt < expiresAt)
    const acceptedInv = await prisma.invitation.create({
      data: {
        organizationId: org.id,
        invitedByMembershipId: membership.id,
        email: 'valid-accepted@example.test',
        role: 'TEAM_LEAD',
        tokenHash: generateTokenHash(),
        status: 'ACCEPTED',
        createdAt: new Date(now - 10000),
        expiresAt: new Date(now + 86400000),
        acceptedAt: new Date(now - 5000),
      },
    });
    trackRecord('invitations', acceptedInv.id);
    expect(acceptedInv.status).toBe('ACCEPTED');
    expect(acceptedInv.acceptedAt).not.toBeNull();
    expect(acceptedInv.revokedAt).toBeNull();

    // 3. Valid REVOKED (revokedAt >= createdAt)
    const revokedInv = await prisma.invitation.create({
      data: {
        organizationId: org.id,
        invitedByMembershipId: membership.id,
        email: 'valid-revoked@example.test',
        role: 'PROJECT_MANAGER',
        tokenHash: generateTokenHash(),
        status: 'REVOKED',
        createdAt: new Date(now - 10000),
        expiresAt: new Date(now + 86400000),
        revokedAt: new Date(now - 5000),
      },
    });
    trackRecord('invitations', revokedInv.id);
    expect(revokedInv.status).toBe('REVOKED');
    expect(revokedInv.revokedAt).not.toBeNull();
    expect(revokedInv.acceptedAt).toBeNull();
  });

  test('expired invitation still marked PENDING continues to participate in uq_invitations_pending (documenting app-level cleanup requirement)', async () => {
    const org = await createOrganizationFixture(prisma);
    const user = await createUserFixture(prisma);
    const membership = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    const email = 'expired-pending@example.test';
    const now = Date.now();

    // Insert an invitation that was created 2 days ago and expired 1 day ago, but still marked 'PENDING'
    const id1 = crypto.randomUUID();
    await prisma.$executeRaw`
      INSERT INTO "invitations" ("id", "organization_id", "invited_by_membership_id", "email", "role", "token_hash", "status", "expires_at", "created_at", "updated_at")
      VALUES (${id1}::uuid, ${org.id}::uuid, ${membership.id}::uuid, ${email}, 'DEVELOPER'::"membership_role", ${generateTokenHash()}, 'PENDING'::"invitation_status", NOW() - interval '1 day', NOW() - interval '2 days', NOW());
    `;
    trackRecord('invitations', id1);

    // Because PostgreSQL partial unique index indexes on (organization_id, email) WHERE status = 'PENDING',
    // the expired row still blocks new PENDING invitations until status changes or row is cleaned up
    const id2 = crypto.randomUUID();
    let error = null;
    try {
      await prisma.$executeRaw`
        INSERT INTO "invitations" ("id", "organization_id", "invited_by_membership_id", "email", "role", "token_hash", "status", "expires_at", "created_at", "updated_at")
        VALUES (${id2}::uuid, ${org.id}::uuid, ${membership.id}::uuid, ${email}, 'DEVELOPER'::"membership_role", ${generateTokenHash()}, 'PENDING'::"invitation_status", NOW() + interval '1 day', NOW(), NOW());
      `;
    } catch (err) {
      error = err;
    }
    expect(error).not.toBeNull();
    expect(error.message || error.code).toMatch(/uq_invitations_pending|23505|unique constraint/i);
  });

  test('restricted deletion: deleting inviter membership with dependent invitations is restricted (P2003 / 23503)', async () => {
    const org = await createOrganizationFixture(prisma);
    const user = await createUserFixture(prisma);
    const membership = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    await createInvitationFixture(prisma, {
      organizationId: org.id,
      invitedByMembershipId: membership.id,
    });

    let error = null;
    try {
      await prisma.membership.delete({
        where: { id: membership.id },
      });
    } catch (err) {
      error = err;
    }
    expect(error).not.toBeNull();
    expect(error.code || error.message).toMatch(/P2003|invitations_invited_by_membership_id_organization_id_fkey|23503|foreign key/i);
  });

  test('restricted deletion: deleting organization with dependent invitations is restricted (P2003 / 23503)', async () => {
    const org = await createOrganizationFixture(prisma);
    const user = await createUserFixture(prisma);
    const membership = await createMembershipFixture(prisma, {
      userId: user.id,
      organizationId: org.id,
      role: 'OWNER',
    });

    await createInvitationFixture(prisma, {
      organizationId: org.id,
      invitedByMembershipId: membership.id,
    });

    let error = null;
    try {
      await prisma.organization.delete({
        where: { id: org.id },
      });
    } catch (err) {
      error = err;
    }
    expect(error).not.toBeNull();
    expect(error.code || error.message).toMatch(/P2003|invitations_organization_id_fkey|23503|foreign key/i);
  });
});
