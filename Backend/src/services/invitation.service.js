import {
  ActivityEntityType,
  InvitationStatus,
  MembershipRole,
  MembershipStatus,
  NotificationType,
} from '@prisma/client';
import { prisma as defaultPrisma } from '../config/database.js';
import {
  generateToken as defaultGenerateToken,
  hashToken as defaultHashToken,
} from '../utils/token.js';
import { hashPassword as defaultHashPassword } from '../utils/password.js';
import {
  sendInvitationEmail as defaultSendInvitationEmail,
  sendVerificationEmail as defaultSendVerificationEmail,
  buildTrustedAppUrl as defaultBuildTrustedAppUrl,
} from './email.service.js';
import { lockUserRowForAuth as defaultLockUserRowForAuth } from './session.service.js';
import { issueVerificationToken as defaultIssueVerificationToken } from './verification.service.js';
import { BUSINESS_ERROR_CODES, BusinessError } from '../utils/businessError.js';
import { assertValidUuid } from './authorization.service.js';
import {
  INVITABLE_ROLES,
  createInvitationSchema,
  acceptInvitationExistingSchema,
  acceptInvitationNewUserSchema,
} from '../validators/invitation.validator.js';
import { isValidResetTokenFormat } from '../validators/passwordRecovery.validator.js';

export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const ROLE_RANK = Object.freeze({
  [MembershipRole.DEVELOPER]: 1,
  [MembershipRole.TEAM_LEAD]: 2,
  [MembershipRole.PROJECT_MANAGER]: 3,
  [MembershipRole.OWNER]: 4,
});

function formatInvitationSummary(inv) {
  return {
    id: inv.id,
    organizationId: inv.organizationId,
    email: inv.email,
    role: inv.role,
    status: inv.status,
    expiresAt: inv.expiresAt,
    acceptedAt: inv.acceptedAt,
    revokedAt: inv.revokedAt,
    createdAt: inv.createdAt,
    invitedBy: inv.invitedByMembership
      ? {
          membershipId: inv.invitedByMembership.id,
          role: inv.invitedByMembership.role,
          fullName: inv.invitedByMembership.user?.fullName || null,
        }
      : undefined,
  };
}

function clampAfterCreatedAt(now, createdAt) {
  if (!(createdAt instanceof Date) || Number.isNaN(createdAt.getTime())) {
    return now;
  }
  return now.getTime() < createdAt.getTime() ? new Date(createdAt.getTime()) : now;
}

export function createInvitationService(dependencies = {}) {
  const prisma = dependencies.prisma || defaultPrisma;
  const generateTokenFn = dependencies.generateTokenFn || defaultGenerateToken;
  const hashTokenFn = dependencies.hashTokenFn || defaultHashToken;
  const hashPasswordFn = dependencies.hashPasswordFn || defaultHashPassword;
  const sendInvitationEmailFn =
    dependencies.sendInvitationEmailFn || defaultSendInvitationEmail;
  const sendVerificationEmailFn =
    dependencies.sendVerificationEmailFn || defaultSendVerificationEmail;
  const buildTrustedAppUrlFn = dependencies.buildTrustedAppUrlFn || defaultBuildTrustedAppUrl;
  const lockUserRowForAuthFn = dependencies.lockUserRowForAuthFn || defaultLockUserRowForAuth;
  const issueVerificationTokenFn =
    dependencies.issueVerificationTokenFn || defaultIssueVerificationToken;
  const nowFn = dependencies.nowFn || (() => new Date());

  function assertInvitePermission(workspace, targetRole = null) {
    if (workspace?.membership?.status !== MembershipStatus.ACTIVE) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.FORBIDDEN,
        'Active workspace membership is required to manage invitations.',
        403
      );
    }

    const callerRole = workspace?.membership?.role;
    if (
      callerRole !== MembershipRole.OWNER &&
      callerRole !== MembershipRole.PROJECT_MANAGER
    ) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.FORBIDDEN,
        'Only an Organization Owner or Project Manager can manage workspace invitations.',
        403
      );
    }

    if (targetRole !== null) {
      if (targetRole === MembershipRole.OWNER || !INVITABLE_ROLES.includes(targetRole)) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.FORBIDDEN,
          'Invitations cannot assign the OWNER or an invalid role.',
          403
        );
      }

      if (
        callerRole === MembershipRole.PROJECT_MANAGER &&
        (ROLE_RANK[targetRole] || 0) >= ROLE_RANK[MembershipRole.PROJECT_MANAGER]
      ) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.FORBIDDEN,
          'Project Managers can only invite Team Leads or Developers.',
          403
        );
      }
    }
  }

  /**
   * Creates a workspace invitation, preventing duplicate active/existing memberships,
   * respecting `uq_invitations_pending` (revoking expired pending invites atomically),
   * and dispatching the invitation email outside the database transaction.
   */
  async function createInvitation(workspace, input) {
    const parsed = createInvitationSchema.safeParse(input);
    if (!parsed.success) {
      const msg = parsed.error?.issues?.[0]?.message || 'Please check your invitation details.';
      throw new BusinessError(BUSINESS_ERROR_CODES.VALIDATION_ERROR, msg, 400);
    }

    const { email, role } = parsed.data;
    assertInvitePermission(workspace, role);

    const organizationId = workspace.organizationId;
    const now = nowFn();
    const expiresAt = new Date(now.getTime() + INVITATION_TTL_MS);
    const rawToken = generateTokenFn();
    const tokenHash = hashTokenFn(rawToken);

    let createdRecord;
    try {
      createdRecord = await prisma.$transaction(async (tx) => {
        // 1. Check if an existing user with this email already has membership in this org
        const existingUser = await tx.user.findUnique({
          where: { email },
          select: { id: true },
        });

        if (existingUser) {
          const existingMembership = await tx.membership.findUnique({
            where: {
              userId_organizationId: {
                userId: existingUser.id,
                organizationId,
              },
            },
            select: { id: true, status: true },
          });

          if (existingMembership) {
            throw new BusinessError(
              BUSINESS_ERROR_CODES.CONFLICT,
              'This user is already a member of the workspace.',
              409
            );
          }
        }

        // 2. Check for existing PENDING invitation for this org + email
        const existingPending = await tx.invitation.findFirst({
          where: {
            organizationId,
            email,
            status: InvitationStatus.PENDING,
          },
          select: {
            id: true,
            expiresAt: true,
            createdAt: true,
          },
        });

        if (existingPending) {
          if (existingPending.expiresAt.getTime() > now.getTime()) {
            throw new BusinessError(
              BUSINESS_ERROR_CODES.CONFLICT,
              'A pending invitation already exists for this email address.',
              409
            );
          }

          // Replace expired PENDING invitation atomically
          const revokeTime = clampAfterCreatedAt(now, existingPending.createdAt);
          await tx.invitation.updateMany({
            where: {
              id: existingPending.id,
              organizationId,
              status: InvitationStatus.PENDING,
            },
            data: {
              status: InvitationStatus.REVOKED,
              revokedAt: revokeTime,
            },
          });
        }

        const invitation = await tx.invitation.create({
          data: {
            organizationId,
            invitedByMembershipId: workspace.membership.id,
            email,
            role,
            tokenHash,
            status: InvitationStatus.PENDING,
            createdAt: now,
            expiresAt,
          },
          select: {
            id: true,
            organizationId: true,
            email: true,
            role: true,
            status: true,
            expiresAt: true,
            acceptedAt: true,
            revokedAt: true,
            createdAt: true,
            invitedByMembership: {
              select: {
                id: true,
                role: true,
                user: { select: { fullName: true } },
              },
            },
          },
        });

        await tx.activityLog.create({
          data: {
            organizationId,
            actorMembershipId: workspace.membership.id,
            entityType: ActivityEntityType.ORGANIZATION,
            entityId: organizationId,
            action: 'INVITATION_CREATED',
            summary: `Invited ${email} to workspace as ${role}`,
            metadata: { invitationId: invitation.id, role },
            createdAt: now,
          },
        });

        return invitation;
      });
    } catch (err) {
      if (err instanceof BusinessError) {
        throw err;
      }
      if (err?.code === 'P2002') {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.CONFLICT,
          'A pending invitation already exists for this email address.',
          409
        );
      }
      throw new BusinessError(
        BUSINESS_ERROR_CODES.INTERNAL_SERVER_ERROR,
        'Unable to create invitation due to an internal error.',
        500
      );
    }

    let emailSent = false;
    try {
      const invitationUrl = buildTrustedAppUrlFn('/accept-invitation', { token: rawToken });
      await sendInvitationEmailFn({
        to: createdRecord.email,
        invitationUrl,
        expiresAt: createdRecord.expiresAt,
        organizationName: workspace.organization?.name || 'OpsFlow Workspace',
        inviterName: createdRecord.invitedByMembership?.user?.fullName || 'Workspace Administrator',
        role: createdRecord.role,
        ...(createdRecord.createdAt ? { issuedAt: createdRecord.createdAt } : {}),
      });
      emailSent = true;
    } catch (_emailErr) {
      emailSent = false;
    }

    return {
      invitation: formatInvitationSummary(createdRecord),
      emailSent,
    };
  }

  /**
   * Lists invitations scoped strictly to the authorized workspace.
   */
  async function listInvitations(workspace, query = {}) {
    assertInvitePermission(workspace);

    const safeQuery = query && typeof query === 'object' ? query : {};
    const statusFilter =
      typeof safeQuery.status === 'string' && Object.values(InvitationStatus).includes(safeQuery.status)
        ? safeQuery.status
        : null;

    const invitations = await prisma.invitation.findMany({
      where: {
        organizationId: workspace.organizationId,
        ...(statusFilter ? { status: statusFilter } : {}),
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 100,
      select: {
        id: true,
        organizationId: true,
        email: true,
        role: true,
        status: true,
        expiresAt: true,
        acceptedAt: true,
        revokedAt: true,
        createdAt: true,
        invitedByMembership: {
          select: {
            id: true,
            role: true,
            user: { select: { fullName: true } },
          },
        },
      },
    });

    return invitations.map(formatInvitationSummary);
  }

  /**
   * Revokes a pending invitation inside the authorized workspace.
   */
  async function revokeInvitation(workspace, invitationId) {
    assertInvitePermission(workspace);
    assertValidUuid(invitationId, 'Invitation ID');

    const now = nowFn();
    return prisma.$transaction(async (tx) => {
      const existing = await tx.invitation.findFirst({
        where: {
          id: invitationId,
          organizationId: workspace.organizationId,
        },
        select: {
          id: true,
          email: true,
          role: true,
          status: true,
          createdAt: true,
        },
      });

      if (!existing) {
        throw new BusinessError(BUSINESS_ERROR_CODES.NOT_FOUND, 'Invitation not found.', 404);
      }

      if (existing.status !== InvitationStatus.PENDING) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.INVALID_STATE_TRANSITION,
          'Only pending invitations can be revoked.',
          409
        );
      }

      const revokeTime = clampAfterCreatedAt(now, existing.createdAt);
      const updated = await tx.invitation.updateMany({
        where: {
          id: existing.id,
          organizationId: workspace.organizationId,
          status: InvitationStatus.PENDING,
        },
        data: {
          status: InvitationStatus.REVOKED,
          revokedAt: revokeTime,
        },
      });

      if (updated.count !== 1) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.INVALID_STATE_TRANSITION,
          'Only pending invitations can be revoked.',
          409
        );
      }

      await tx.activityLog.create({
        data: {
          organizationId: workspace.organizationId,
          actorMembershipId: workspace.membership.id,
          entityType: ActivityEntityType.ORGANIZATION,
          entityId: workspace.organizationId,
          action: 'INVITATION_REVOKED',
          summary: `Revoked invitation for ${existing.email}`,
          metadata: { invitationId: existing.id },
          createdAt: revokeTime,
        },
      });

      return { revoked: true, invitationId: existing.id };
    });
  }

  /**
   * Public read-only preview of an active pending invitation by raw token.
   */
  async function previewInvitation(rawToken) {
    if (!isValidResetTokenFormat(rawToken)) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.VALIDATION_ERROR,
        'This invitation link is invalid or has expired.',
        400
      );
    }

    const tokenHash = hashTokenFn(rawToken);
    const now = nowFn();

    const invitation = await prisma.invitation.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        organizationId: true,
        email: true,
        role: true,
        status: true,
        expiresAt: true,
        organization: {
          select: { id: true, name: true, slug: true },
        },
        invitedByMembership: {
          select: {
            user: { select: { fullName: true } },
          },
        },
      },
    });

    if (
      !invitation ||
      invitation.status !== InvitationStatus.PENDING ||
      !(invitation.expiresAt instanceof Date) ||
      now.getTime() >= invitation.expiresAt.getTime()
    ) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.VALIDATION_ERROR,
        'This invitation link is invalid or has expired.',
        400
      );
    }

    const existingUser = await prisma.user.findUnique({
      where: { email: invitation.email },
      select: { id: true },
    });

    return {
      organization: invitation.organization,
      role: invitation.role,
      invitedEmail: invitation.email,
      invitedByName: invitation.invitedByMembership?.user?.fullName || 'Workspace Administrator',
      expiresAt: invitation.expiresAt,
      hasExistingAccount: Boolean(existingUser),
    };
  }

  /**
   * Accepts a pending invitation as an already-authenticated, verified user whose email
   * matches the invitation's intended email address. Atomic and single-use.
   */
  async function acceptInvitationAsAuthenticatedUser(authUser, input) {
    if (!authUser?.id || !authUser?.email || authUser?.emailVerified !== true) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.UNAUTHENTICATED,
        'Verified authenticated session is required.',
        401
      );
    }

    const parsed = acceptInvitationExistingSchema.safeParse(input);
    if (!parsed.success) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.VALIDATION_ERROR,
        'This invitation link is invalid or has expired.',
        400
      );
    }

    const tokenHash = hashTokenFn(parsed.data.token);

    return prisma.$transaction(async (tx) => {
      await lockUserRowForAuthFn(tx, authUser.id);

      const user = await tx.user.findUnique({
        where: { id: authUser.id },
        select: { id: true, email: true, fullName: true, emailVerifiedAt: true },
      });

      if (!user || user.emailVerifiedAt === null) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.FORBIDDEN,
          'Please verify your email address before accepting an invitation.',
          403
        );
      }

      const now = nowFn();
      const invitation = await tx.invitation.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          organizationId: true,
          email: true,
          role: true,
          status: true,
          expiresAt: true,
          createdAt: true,
          organization: { select: { id: true, name: true, slug: true } },
        },
      });

      if (
        !invitation ||
        invitation.status !== InvitationStatus.PENDING ||
        !(invitation.expiresAt instanceof Date) ||
        now.getTime() >= invitation.expiresAt.getTime()
      ) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.VALIDATION_ERROR,
          'This invitation link is invalid or has expired.',
          400
        );
      }

      if (user.email.toLowerCase() !== invitation.email.toLowerCase()) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.FORBIDDEN,
          'This invitation was issued for a different email address.',
          403
        );
      }

      if (invitation.role === MembershipRole.OWNER) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.FORBIDDEN,
          'Invitations cannot assign the OWNER role.',
          403
        );
      }

      const existingMembership = await tx.membership.findUnique({
        where: {
          userId_organizationId: {
            userId: user.id,
            organizationId: invitation.organizationId,
          },
        },
        select: { id: true },
      });

      if (existingMembership) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.CONFLICT,
          'You are already a member of this workspace.',
          409
        );
      }

      const acceptTime = clampAfterCreatedAt(now, invitation.createdAt);
      const consumed = await tx.invitation.updateMany({
        where: {
          id: invitation.id,
          tokenHash,
          status: InvitationStatus.PENDING,
          expiresAt: { gt: acceptTime },
        },
        data: {
          status: InvitationStatus.ACCEPTED,
          acceptedAt: acceptTime,
        },
      });

      if (consumed.count !== 1) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.VALIDATION_ERROR,
          'This invitation link is invalid or has expired.',
          400
        );
      }

      const membership = await tx.membership.create({
        data: {
          userId: user.id,
          organizationId: invitation.organizationId,
          role: invitation.role,
          status: MembershipStatus.ACTIVE,
        },
        select: {
          id: true,
          userId: true,
          organizationId: true,
          role: true,
          status: true,
        },
      });

      await tx.activityLog.create({
        data: {
          organizationId: invitation.organizationId,
          actorMembershipId: membership.id,
          entityType: ActivityEntityType.ORGANIZATION,
          entityId: invitation.organizationId,
          action: 'INVITATION_ACCEPTED',
          summary: `${user.fullName} joined ${invitation.organization.name} as ${invitation.role}`,
          metadata: { invitationId: invitation.id, membershipId: membership.id },
          createdAt: acceptTime,
        },
      });

      await tx.notification.create({
        data: {
          organizationId: invitation.organizationId,
          recipientMembershipId: membership.id,
          type: NotificationType.GENERAL,
          title: `Welcome to ${invitation.organization.name}`,
          message: `You have joined ${invitation.organization.name} as ${invitation.role}.`,
          entityType: ActivityEntityType.ORGANIZATION,
          entityId: invitation.organizationId,
          createdAt: acceptTime,
        },
      });

      return {
        accepted: true,
        requiresEmailVerification: false,
        organization: invitation.organization,
        membership,
      };
    });
  }

  /**
   * Accepts a pending invitation for a new user:
   * - Validates payload & invitation before Argon2id hashing.
   * - Rejects if an account already exists for the invited email (must sign in first).
   * - Atomically consumes invitation, creates unverified User (`emailVerifiedAt: null`),
   *   creates ACTIVE Membership, and issues EMAIL_VERIFICATION token (never bypassing verification).
   * - Dispatches verification email outside transaction.
   */
  async function acceptInvitationForNewUser(input) {
    const parsed = acceptInvitationNewUserSchema.safeParse(input);
    if (!parsed.success) {
      const msg =
        parsed.error?.issues?.[0]?.message || 'Please check your invitation acceptance details.';
      throw new BusinessError(BUSINESS_ERROR_CODES.VALIDATION_ERROR, msg, 400);
    }

    const tokenHash = hashTokenFn(parsed.data.token);
    const precheckNow = nowFn();

    const precheckInvite = await prisma.invitation.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        email: true,
        role: true,
        status: true,
        expiresAt: true,
      },
    });

    if (
      !precheckInvite ||
      precheckInvite.status !== InvitationStatus.PENDING ||
      !(precheckInvite.expiresAt instanceof Date) ||
      precheckNow.getTime() >= precheckInvite.expiresAt.getTime()
    ) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.VALIDATION_ERROR,
        'This invitation link is invalid or has expired.',
        400
      );
    }

    const existingAccount = await prisma.user.findUnique({
      where: { email: precheckInvite.email },
      select: { id: true },
    });

    if (existingAccount) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.CONFLICT,
        'An account already exists for this email address. Please sign in to accept the invitation.',
        409
      );
    }

    const passwordHash = await hashPasswordFn(parsed.data.password);

    let txResult;
    try {
      txResult = await prisma.$transaction(async (tx) => {
        const now = nowFn();
        const invitation = await tx.invitation.findUnique({
          where: { tokenHash },
          select: {
            id: true,
            organizationId: true,
            email: true,
            role: true,
            status: true,
            expiresAt: true,
            createdAt: true,
            organization: { select: { id: true, name: true, slug: true } },
          },
        });

        if (
          !invitation ||
          invitation.status !== InvitationStatus.PENDING ||
          !(invitation.expiresAt instanceof Date) ||
          now.getTime() >= invitation.expiresAt.getTime()
        ) {
          throw new BusinessError(
            BUSINESS_ERROR_CODES.VALIDATION_ERROR,
            'This invitation link is invalid or has expired.',
            400
          );
        }

        if (invitation.role === MembershipRole.OWNER) {
          throw new BusinessError(
            BUSINESS_ERROR_CODES.FORBIDDEN,
            'Invitations cannot assign the OWNER role.',
            403
          );
        }

        const concurrentUser = await tx.user.findUnique({
          where: { email: invitation.email },
          select: { id: true },
        });
        if (concurrentUser) {
          throw new BusinessError(
            BUSINESS_ERROR_CODES.CONFLICT,
            'An account already exists for this email address. Please sign in to accept the invitation.',
            409
          );
        }

        const acceptTime = clampAfterCreatedAt(now, invitation.createdAt);
        const consumed = await tx.invitation.updateMany({
          where: {
            id: invitation.id,
            tokenHash,
            status: InvitationStatus.PENDING,
            expiresAt: { gt: acceptTime },
          },
          data: {
            status: InvitationStatus.ACCEPTED,
            acceptedAt: acceptTime,
          },
        });

        if (consumed.count !== 1) {
          throw new BusinessError(
            BUSINESS_ERROR_CODES.VALIDATION_ERROR,
            'This invitation link is invalid or has expired.',
            400
          );
        }

        const user = await tx.user.create({
          data: {
            fullName: parsed.data.fullName,
            email: invitation.email,
            passwordHash,
            emailVerifiedAt: null, // Never bypass email verification
          },
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        });

        const membership = await tx.membership.create({
          data: {
            userId: user.id,
            organizationId: invitation.organizationId,
            role: invitation.role,
            status: MembershipStatus.ACTIVE,
          },
          select: {
            id: true,
            userId: true,
            organizationId: true,
            role: true,
            status: true,
          },
        });

        const verification = await issueVerificationTokenFn({ userId: user.id, tx });

        await tx.activityLog.create({
          data: {
            organizationId: invitation.organizationId,
            actorMembershipId: membership.id,
            entityType: ActivityEntityType.ORGANIZATION,
            entityId: invitation.organizationId,
            action: 'INVITATION_ACCEPTED',
            summary: `${user.fullName} accepted invitation to ${invitation.organization.name} as ${invitation.role}`,
            metadata: { invitationId: invitation.id, membershipId: membership.id },
            createdAt: acceptTime,
          },
        });

        await tx.notification.create({
          data: {
            organizationId: invitation.organizationId,
            recipientMembershipId: membership.id,
            type: NotificationType.GENERAL,
            title: `Welcome to ${invitation.organization.name}`,
            message: `Your account was created for ${invitation.organization.name} (${invitation.role}). Verify your email to sign in.`,
            entityType: ActivityEntityType.ORGANIZATION,
            entityId: invitation.organizationId,
            createdAt: acceptTime,
          },
        });

        return {
          user,
          membership,
          organization: invitation.organization,
          verification,
        };
      });
    } catch (err) {
      if (err instanceof BusinessError) {
        throw err;
      }
      if (err?.code === 'P2002') {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.CONFLICT,
          'An account already exists for this email address. Please sign in to accept the invitation.',
          409
        );
      }
      throw new BusinessError(
        BUSINESS_ERROR_CODES.INTERNAL_SERVER_ERROR,
        'Unable to accept invitation due to an internal error.',
        500
      );
    }

    let verificationEmailSent = false;
    if (txResult?.verification?.issued && txResult.verification.token) {
      try {
        const verificationUrl = buildTrustedAppUrlFn('/verify-email', {
          token: txResult.verification.token,
        });
        await sendVerificationEmailFn({
          to: txResult.user.email,
          verificationUrl,
          expiresAt: txResult.verification.expiresAt,
          userName: txResult.user.fullName,
          ...(txResult.verification.issuedAt ? { issuedAt: txResult.verification.issuedAt } : {}),
          ...(txResult.organization?.name ? { organizationName: txResult.organization.name } : {}),
        });
        verificationEmailSent = true;
      } catch (_emailErr) {
        verificationEmailSent = false;
      }
    }

    return {
      accepted: true,
      requiresEmailVerification: true,
      verificationEmailSent,
      email: txResult.user.email,
      organization: txResult.organization,
      membership: txResult.membership,
    };
  }

  return {
    createInvitation,
    listInvitations,
    revokeInvitation,
    previewInvitation,
    acceptInvitationAsAuthenticatedUser,
    acceptInvitationForNewUser,
  };
}

const defaultInvitationService = createInvitationService();

export const {
  createInvitation,
  listInvitations,
  revokeInvitation,
  previewInvitation,
  acceptInvitationAsAuthenticatedUser,
  acceptInvitationForNewUser,
} = defaultInvitationService;
