import {
  ActivityEntityType,
  MembershipRole,
  MembershipStatus,
  NotificationType,
} from '@prisma/client';
import { prisma as defaultPrisma } from '../config/database.js';
import { BUSINESS_ERROR_CODES, BusinessError } from '../utils/businessError.js';
import { assertValidUuid } from './authorization.service.js';
import { updateTeamMemberSchema } from '../validators/team.validator.js';

const DEFAULT_PAGE_LIMIT = 25;
const MAX_PAGE_LIMIT = 50;

function parsePagination(query = {}) {
  const rawPage = Number.parseInt(query.page, 10);
  const rawLimit = Number.parseInt(query.limit, 10);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.min(rawPage, 10_000) : 1;
  const limit =
    Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, MAX_PAGE_LIMIT) : DEFAULT_PAGE_LIMIT;
  return { page, limit, skip: (page - 1) * limit };
}

function formatTeamMember(row) {
  return {
    id: row.id,
    organizationId: row.organizationId,
    userId: row.userId,
    role: row.role,
    status: row.status,
    joinedAt: row.joinedAt,
    updatedAt: row.updatedAt,
    user: row.user,
    projectCount: row._count?.projectMemberships ?? 0,
    projects: Array.isArray(row.projectMemberships)
      ? row.projectMemberships.map((pm) => ({
          projectMembershipId: pm.id,
          projectId: pm.project.id,
          code: pm.project.code,
          name: pm.project.name,
          projectRole: pm.role,
        }))
      : undefined,
  };
}

export function createTeamService(dependencies = {}) {
  const prisma = dependencies.prisma || defaultPrisma;
  const nowFn = dependencies.nowFn || (() => new Date());

  function assertTeamManager(workspace) {
    const role = workspace?.membership?.role;
    if (role !== MembershipRole.OWNER && role !== MembershipRole.PROJECT_MANAGER) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.FORBIDDEN,
        'Only an Organization Owner or Project Manager can manage team members.',
        403
      );
    }
  }

  /**
   * Lists organization employees/members with search, role, and status filtering.
   */
  async function listTeamMembers(workspace, query = {}) {
    assertTeamManager(workspace);
    const organizationId = workspace.organizationId;
    const { page, limit, skip } = parsePagination(query);

    const search =
      typeof query.search === 'string' ? query.search.replace(/\0/g, '').trim() : '';
    const roleFilter =
      typeof query.role === 'string' && Object.values(MembershipRole).includes(query.role)
        ? query.role
        : null;
    const statusFilter =
      typeof query.status === 'string' && Object.values(MembershipStatus).includes(query.status)
        ? query.status
        : null;

    const where = {
      organizationId,
      ...(roleFilter ? { role: roleFilter } : {}),
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(search.length > 0
        ? {
            user: {
              OR: [
                { fullName: { contains: search, mode: 'insensitive' } },
                { email: { contains: search, mode: 'insensitive' } },
              ],
            },
          }
        : {}),
    };

    const [total, members] = await Promise.all([
      prisma.membership.count({ where }),
      prisma.membership.findMany({
        where,
        orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
        skip,
        take: limit,
        select: {
          id: true,
          organizationId: true,
          userId: true,
          role: true,
          status: true,
          joinedAt: true,
          updatedAt: true,
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              emailVerifiedAt: true,
            },
          },
          _count: {
            select: { projectMemberships: true },
          },
          projectMemberships: {
            select: {
              id: true,
              role: true,
              project: {
                select: { id: true, code: true, name: true },
              },
            },
          },
        },
      }),
    ]);

    return {
      items: members.map(formatTeamMember),
      pagination: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  /**
   * Retrieves authorized details for a single workspace membership.
   */
  async function getTeamMemberDetails(workspace, membershipId) {
    assertTeamManager(workspace);
    assertValidUuid(membershipId, 'Member ID');

    const member = await prisma.membership.findFirst({
      where: {
        id: membershipId,
        organizationId: workspace.organizationId,
      },
      select: {
        id: true,
        organizationId: true,
        userId: true,
        role: true,
        status: true,
        joinedAt: true,
        updatedAt: true,
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            emailVerifiedAt: true,
          },
        },
        _count: {
          select: { projectMemberships: true },
        },
        projectMemberships: {
          orderBy: [{ assignedAt: 'asc' }],
          select: {
            id: true,
            role: true,
            assignedAt: true,
            project: {
              select: { id: true, code: true, name: true, status: true },
            },
          },
        },
      },
    });

    if (!member) {
      throw new BusinessError(BUSINESS_ERROR_CODES.NOT_FOUND, 'Workspace member not found.', 404);
    }

    return formatTeamMember(member);
  }

  /**
   * Updates an employee's workspace role or membership status with strict privilege-escalation guards.
   */
  async function updateTeamMember(workspace, membershipId, input) {
    assertTeamManager(workspace);
    assertValidUuid(membershipId, 'Member ID');

    const parsed = updateTeamMemberSchema.safeParse(input);
    if (!parsed.success) {
      const msg = parsed.error?.issues?.[0]?.message || 'Please check the member update details.';
      throw new BusinessError(BUSINESS_ERROR_CODES.VALIDATION_ERROR, msg, 400);
    }

    if (membershipId === workspace.membership.id) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.FORBIDDEN,
        'You cannot modify or suspend your own workspace membership.',
        403
      );
    }

    const now = nowFn();
    return prisma.$transaction(async (tx) => {
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`SELECT "id" FROM "memberships" WHERE "id" = ${membershipId}::uuid AND "organization_id" = ${workspace.organizationId}::uuid FOR UPDATE`;
      }

      const target = await tx.membership.findFirst({
        where: {
          id: membershipId,
          organizationId: workspace.organizationId,
        },
        select: {
          id: true,
          organizationId: true,
          userId: true,
          role: true,
          status: true,
          user: {
            select: { id: true, fullName: true, email: true },
          },
        },
      });

      if (!target) {
        throw new BusinessError(BUSINESS_ERROR_CODES.NOT_FOUND, 'Workspace member not found.', 404);
      }

      if (target.role === MembershipRole.OWNER) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.FORBIDDEN,
          'Organization Owner memberships cannot be modified or suspended.',
          403
        );
      }

      if (workspace.membership.role === MembershipRole.PROJECT_MANAGER) {
        if (target.role === MembershipRole.PROJECT_MANAGER) {
          throw new BusinessError(
            BUSINESS_ERROR_CODES.FORBIDDEN,
            'Project Managers cannot modify another Project Manager.',
            403
          );
        }
        if (parsed.data.role === MembershipRole.PROJECT_MANAGER) {
          throw new BusinessError(
            BUSINESS_ERROR_CODES.FORBIDDEN,
            'Only an Organization Owner can promote a member to Project Manager.',
            403
          );
        }
      }

      const nextRole = parsed.data.role ?? target.role;
      const nextStatus = parsed.data.status ?? target.status;

      const updated = await tx.membership.update({
        where: { id: target.id },
        data: {
          role: nextRole,
          status: nextStatus,
        },
        select: {
          id: true,
          organizationId: true,
          userId: true,
          role: true,
          status: true,
          joinedAt: true,
          updatedAt: true,
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              emailVerifiedAt: true,
            },
          },
          _count: {
            select: { projectMemberships: true },
          },
        },
      });

      await tx.activityLog.create({
        data: {
          organizationId: workspace.organizationId,
          actorMembershipId: workspace.membership.id,
          entityType: ActivityEntityType.ORGANIZATION,
          entityId: workspace.organizationId,
          action: 'MEMBERSHIP_UPDATED',
          summary: `Updated ${target.user.fullName} membership (${nextRole}, ${nextStatus})`,
          metadata: {
            membershipId: target.id,
            previousRole: target.role,
            nextRole,
            previousStatus: target.status,
            nextStatus,
          },
          createdAt: now,
        },
      });

      if (nextStatus === MembershipStatus.ACTIVE && (nextRole !== target.role || nextStatus !== target.status)) {
        await tx.notification.create({
          data: {
            organizationId: workspace.organizationId,
            recipientMembershipId: target.id,
            type: NotificationType.GENERAL,
            title: 'Workspace membership updated',
            message: `Your workspace role is now ${nextRole} (${nextStatus}).`,
            entityType: ActivityEntityType.ORGANIZATION,
            entityId: workspace.organizationId,
            createdAt: now,
          },
        });
      }

      return formatTeamMember(updated);
    });
  }

  return {
    listTeamMembers,
    getTeamMemberDetails,
    updateTeamMember,
  };
}

const defaultTeamService = createTeamService();

export const { listTeamMembers, getTeamMemberDetails, updateTeamMember } = defaultTeamService;
