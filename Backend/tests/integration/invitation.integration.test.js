import { jest } from '@jest/globals';
import { AuthTokenType, InvitationStatus, MembershipRole } from '@prisma/client';
import { setupTestDatabase, disconnectTestDatabase } from './helpers/testDatabase.js';
import {
  cleanTrackedRecords,
  verifyNoUnexpectedPreExistingRecords,
  verifyAllTablesEmpty,
  trackRecord,
} from './helpers/cleanup.js';
import {
  createOrganizationFixture,
  createUserFixture,
  createMembershipFixture,
} from './helpers/fixtures.js';
import { generateToken, hashToken } from '../../src/utils/token.js';
import { hashPassword } from '../../src/utils/password.js';
import { createInvitationService } from '../../src/services/invitation.service.js';
import { createAuthService } from '../../src/services/auth.service.js';

describe('Employee Invitation Lifecycle (Protected PostgreSQL Integration Tests)', () => {
  let prisma;
  const createdOrgIds = new Set();
  const createdUserIds = new Set();

  async function trackAllRecords() {
    if (createdOrgIds.size > 0) {
      const oids = Array.from(createdOrgIds);
      const [logs, notifs, invs, mems] = await Promise.all([
        prisma.activityLog.findMany({ where: { organizationId: { in: oids } }, select: { id: true } }),
        prisma.notification.findMany({ where: { organizationId: { in: oids } }, select: { id: true } }),
        prisma.invitation.findMany({ where: { organizationId: { in: oids } }, select: { id: true } }),
        prisma.membership.findMany({ where: { organizationId: { in: oids } }, select: { id: true } }),
      ]);
      for (const r of logs) trackRecord('activityLogs', r.id);
      for (const r of notifs) trackRecord('notifications', r.id);
      for (const r of invs) trackRecord('invitations', r.id);
      for (const r of mems) trackRecord('memberships', r.id);
    }

    if (createdUserIds.size > 0) {
      const uids = Array.from(createdUserIds);
      const [tokens, sessions] = await Promise.all([
        prisma.authToken.findMany({ where: { userId: { in: uids } }, select: { id: true } }),
        prisma.session.findMany({ where: { userId: { in: uids } }, select: { id: true } }),
      ]);
      for (const r of tokens) trackRecord('authTokens', r.id);
      for (const r of sessions) trackRecord('sessions', r.id);
      for (const uid of uids) trackRecord('users', uid);
    }
  }

  beforeAll(async () => {
    prisma = await setupTestDatabase();
    await verifyNoUnexpectedPreExistingRecords(prisma);
  });

  afterEach(async () => {
    await trackAllRecords();
    await cleanTrackedRecords(prisma);
    createdOrgIds.clear();
    createdUserIds.clear();
  });

  afterAll(async () => {
    await trackAllRecords();
    await cleanTrackedRecords(prisma);
    await verifyAllTablesEmpty(prisma);
    await disconnectTestDatabase();
  });

  test('invitation creation, replacement of expired invite, concurrent single-use acceptance, and intended-email enforcement', async () => {
    const org = await createOrganizationFixture(prisma);
    createdOrgIds.add(org.id);

    const ownerUser = await createUserFixture(prisma, { emailVerifiedAt: new Date() });
    createdUserIds.add(ownerUser.id);
    const ownerMem = await createMembershipFixture(prisma, {
      organizationId: org.id,
      userId: ownerUser.id,
      role: MembershipRole.OWNER,
    });

    const invitedUser = await createUserFixture(prisma, {
      email: `invited-${Date.now()}@example.test`,
      emailVerifiedAt: new Date(),
    });
    createdUserIds.add(invitedUser.id);

    const wrongUser = await createUserFixture(prisma, {
      email: `wrong-${Date.now()}@example.test`,
      emailVerifiedAt: new Date(),
    });
    createdUserIds.add(wrongUser.id);

    const workspace = {
      organizationId: org.id,
      organization: { id: org.id, name: org.name, slug: org.slug },
      membership: ownerMem,
    };

    const capturedTokens = [];
    const service = createInvitationService({
      prisma,
      generateTokenFn: generateToken,
      hashTokenFn: hashToken,
      sendInvitationEmailFn: async ({ invitationUrl }) => {
        capturedTokens.push(new URL(invitationUrl).searchParams.get('token'));
      },
    });

    // Seed an expired PENDING invitation that must be replaced automatically
    const expiredInv = await prisma.invitation.create({
      data: {
        organizationId: org.id,
        invitedByMembershipId: ownerMem.id,
        email: invitedUser.email,
        role: MembershipRole.DEVELOPER,
        tokenHash: hashToken(generateToken()),
        status: InvitationStatus.PENDING,
        createdAt: new Date(Date.now() - 86_400_000),
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    trackRecord('invitations', expiredInv.id);

    const created = await service.createInvitation(workspace, {
      email: invitedUser.email,
      role: MembershipRole.TEAM_LEAD,
    });
    expect(created.emailSent).toBe(true);
    expect(created.invitation.role).toBe(MembershipRole.TEAM_LEAD);
    const rawInviteToken = capturedTokens[0];

    // Duplicate non-expired invite rejected cleanly
    await expect(
      service.createInvitation(workspace, {
        email: invitedUser.email,
        role: MembershipRole.DEVELOPER,
      })
    ).rejects.toMatchObject({ statusCode: 409 });

    // Wrong authenticated email rejected with 403
    await expect(
      service.acceptInvitationAsAuthenticatedUser(
        { ...wrongUser, emailVerified: true },
        { token: rawInviteToken }
      )
    ).rejects.toMatchObject({ statusCode: 403 });

    // Concurrent same-token acceptance allows exactly one membership creation
    const invitedAuthUser = { ...invitedUser, emailVerified: true };
    const race = await Promise.allSettled([
      service.acceptInvitationAsAuthenticatedUser(invitedAuthUser, { token: rawInviteToken }),
      service.acceptInvitationAsAuthenticatedUser(invitedAuthUser, { token: rawInviteToken }),
    ]);
    expect(race.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(race.filter((r) => r.status === 'rejected')).toHaveLength(1);

    const membership = await prisma.membership.findUnique({
      where: { userId_organizationId: { userId: invitedUser.id, organizationId: org.id } },
    });
    expect(membership.role).toBe(MembershipRole.TEAM_LEAD);
  });

  test('new-user invitation acceptance enforces email verification before sign-in and prevents post-revoke acceptance', async () => {
    const org = await createOrganizationFixture(prisma);
    createdOrgIds.add(org.id);

    const ownerUser = await createUserFixture(prisma, { emailVerifiedAt: new Date() });
    createdUserIds.add(ownerUser.id);
    const ownerMem = await createMembershipFixture(prisma, {
      organizationId: org.id,
      userId: ownerUser.id,
      role: MembershipRole.OWNER,
    });

    const workspace = {
      organizationId: org.id,
      organization: { id: org.id, name: org.name, slug: org.slug },
      membership: ownerMem,
    };

    const capturedInviteTokens = [];
    const sendVerificationEmailFn = jest.fn(async () => {});

    const service = createInvitationService({
      prisma,
      generateTokenFn: generateToken,
      hashTokenFn: hashToken,
      hashPasswordFn: hashPassword,
      sendInvitationEmailFn: async ({ invitationUrl }) => {
        capturedInviteTokens.push(new URL(invitationUrl).searchParams.get('token'));
      },
      sendVerificationEmailFn,
    });
    const authService = createAuthService({ prisma });

    const newEmail = `newbie-${Date.now()}@example.test`;
    const revokeEmail = `revoked-${Date.now()}@example.test`;

    await service.createInvitation(workspace, { email: newEmail, role: MembershipRole.DEVELOPER });
    const invToRevoke = await service.createInvitation(workspace, {
      email: revokeEmail,
      role: MembershipRole.DEVELOPER,
    });

    await service.revokeInvitation(workspace, invToRevoke.invitation.id);

    await expect(
      service.acceptInvitationForNewUser({
        token: capturedInviteTokens[1],
        fullName: 'Revoked User',
        password: 'StrongPassword123!',
        confirmPassword: 'StrongPassword123!',
        acceptTerms: true,
      })
    ).rejects.toMatchObject({ statusCode: 400 });

    const accepted = await service.acceptInvitationForNewUser({
      token: capturedInviteTokens[0],
      fullName: 'Fresh Developer',
      password: 'StrongPassword123!',
      confirmPassword: 'StrongPassword123!',
      acceptTerms: true,
    });

    expect(accepted.requiresEmailVerification).toBe(true);
    const createdUser = await prisma.user.findUnique({ where: { email: newEmail } });
    createdUserIds.add(createdUser.id);
    expect(createdUser.emailVerifiedAt).toBeNull();

    const verifyTokens = await prisma.authToken.findMany({
      where: { userId: createdUser.id, type: AuthTokenType.EMAIL_VERIFICATION },
    });
    expect(verifyTokens).toHaveLength(1);
    expect(sendVerificationEmailFn).toHaveBeenCalledTimes(1);

    // Unverified user must be blocked from login until verified
    await expect(
      authService.loginUser({ email: newEmail, password: 'StrongPassword123!' })
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});
