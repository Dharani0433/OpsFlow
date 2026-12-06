import {
  ActivityEntityType,
  MembershipRole,
  MembershipStatus,
  NotificationType,
  ProjectStatus,
  TaskStatus,
} from '@prisma/client';
import { prisma as defaultPrisma } from '../config/database.js';
import { BUSINESS_ERROR_CODES, BusinessError } from '../utils/businessError.js';
import { assertValidUuid, authorizeProjectAccess } from './authorization.service.js';

const DEFAULT_PAGE_LIMIT = 20;
const MAX_PAGE_LIMIT = 50;

const ROLE_RANK = Object.freeze({
  [MembershipRole.DEVELOPER]: 1,
  [MembershipRole.TEAM_LEAD]: 2,
  [MembershipRole.PROJECT_MANAGER]: 3,
  [MembershipRole.OWNER]: 4,
});

function parsePagination(query = {}) {
  const rawPage = Number.parseInt(query.page, 10);
  const rawLimit = Number.parseInt(query.limit, 10);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const limit =
    Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, MAX_PAGE_LIMIT) : DEFAULT_PAGE_LIMIT;
  return { page, limit, skip: (page - 1) * limit };
}

function projectSummaryShape(project, taskCounts = {}, membershipCount = 0, callerProjectRole = null) {
  const totalTasks = taskCounts.totalTasks || 0;
  const completedTasks = taskCounts.completedTasks || 0;
  const overdueTasks = taskCounts.overdueTasks || 0;
  const progressPercent = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  return {
    id: project.id,
    organizationId: project.organizationId,
    name: project.name,
    code: project.code,
    description: project.description,
    status: project.status,
    startDate: project.startDate,
    dueDate: project.dueDate,
    completedAt: project.completedAt,
    archivedAt: project.archivedAt,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    memberCount: membershipCount,
    callerProjectRole,
    progress: {
      totalTasks,
      completedTasks,
      overdueTasks,
      progressPercent,
    },
  };
}

export function createProjectService(dependencies = {}) {
  const prisma = dependencies.prisma || defaultPrisma;
  const nowFn = dependencies.nowFn || (() => new Date());

  async function computeTaskCountsForProjects(organizationId, projectIds) {
    if (!projectIds || projectIds.length === 0) {
      return new Map();
    }

    const now = nowFn();
    const tasks = await prisma.task.findMany({
      where: {
        organizationId,
        projectId: { in: projectIds },
      },
      select: {
        projectId: true,
        status: true,
        dueDate: true,
      },
    });

    const statsMap = new Map();
    for (const pid of projectIds) {
      statsMap.set(pid, { totalTasks: 0, completedTasks: 0, overdueTasks: 0 });
    }

    for (const t of tasks) {
      const entry = statsMap.get(t.projectId);
      if (!entry) continue;
      entry.totalTasks += 1;
      if (t.status === TaskStatus.DONE) {
        entry.completedTasks += 1;
      } else if (t.dueDate && t.dueDate.getTime() < now.getTime()) {
        entry.overdueTasks += 1;
      }
    }

    return statsMap;
  }

  /**
   * Lists projects authorized for the active workspace member with real task progress.
   */
  async function listProjects(workspace, query = {}) {
    const organizationId = workspace.organizationId;
    const orgMembership = workspace.membership;
    const { page, limit, skip } = parsePagination(query);
    const search = typeof query.search === 'string' ? query.search.trim() : '';
    const statusFilter =
      typeof query.status === 'string' && Object.values(ProjectStatus).includes(query.status)
        ? query.status
        : null;
    const includeArchived = query.includeArchived === 'true' || query.includeArchived === true;

    const where = {
      organizationId,
      ...(statusFilter
        ? { status: statusFilter }
        : includeArchived
          ? {}
          : { status: { not: ProjectStatus.ARCHIVED } }),
      ...(search.length > 0
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { code: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(orgMembership.role === MembershipRole.OWNER
        ? {}
        : {
            members: {
              some: {
                membershipId: orgMembership.id,
              },
            },
          }),
    };

    const [total, projects] = await Promise.all([
      prisma.project.count({ where }),
      prisma.project.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: limit,
        select: {
          id: true,
          organizationId: true,
          name: true,
          code: true,
          description: true,
          status: true,
          startDate: true,
          dueDate: true,
          completedAt: true,
          archivedAt: true,
          createdAt: true,
          updatedAt: true,
          _count: { select: { members: true } },
          members: {
            where: { membershipId: orgMembership.id },
            select: { role: true },
          },
        },
      }),
    ]);

    const taskStatsMap = await computeTaskCountsForProjects(
      organizationId,
      projects.map((p) => p.id)
    );

    const items = projects.map((p) =>
      projectSummaryShape(
        p,
        taskStatsMap.get(p.id),
        p._count?.members || 0,
        p.members?.[0]?.role || (orgMembership.role === MembershipRole.OWNER ? MembershipRole.OWNER : null)
      )
    );

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  /**
   * Creates a project, assigns creator as initial project member, and logs activity atomically.
   * Allowed ONLY for OWNER and PROJECT_MANAGER.
   */
  async function createProject(workspace, input) {
    const { organizationId, membership } = workspace;
    if (
      membership.role !== MembershipRole.OWNER &&
      membership.role !== MembershipRole.PROJECT_MANAGER
    ) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.FORBIDDEN,
        'Only an Organization Owner or Project Manager can create projects.',
        403
      );
    }

    const now = nowFn();
    try {
      const created = await prisma.$transaction(async (tx) => {
        const project = await tx.project.create({
          data: {
            organizationId,
            name: input.name,
            code: input.code,
            description: input.description ?? null,
            status: input.status || ProjectStatus.PLANNED,
            startDate: input.startDate ?? null,
            dueDate: input.dueDate ?? null,
            createdByMembershipId: membership.id,
          },
          select: {
            id: true,
            organizationId: true,
            name: true,
            code: true,
            description: true,
            status: true,
            startDate: true,
            dueDate: true,
            completedAt: true,
            archivedAt: true,
            createdAt: true,
            updatedAt: true,
          },
        });

        await tx.projectMembership.create({
          data: {
            organizationId,
            projectId: project.id,
            membershipId: membership.id,
            role: membership.role,
          },
        });

        await tx.activityLog.create({
          data: {
            organizationId,
            projectId: project.id,
            actorMembershipId: membership.id,
            entityType: ActivityEntityType.PROJECT,
            entityId: project.id,
            action: 'PROJECT_CREATED',
            summary: `Created project ${project.code} (${project.name})`,
            metadata: { status: project.status },
            createdAt: now,
          },
        });

        return project;
      });

      return projectSummaryShape(created, { totalTasks: 0, completedTasks: 0, overdueTasks: 0 }, 1, membership.role);
    } catch (err) {
      if (err instanceof BusinessError) {
        throw err;
      }
      if (err?.code === 'P2002') {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.CONFLICT,
          'A project with this code already exists in your organization.',
          409
        );
      }
      throw new BusinessError(
        BUSINESS_ERROR_CODES.INTERNAL_SERVER_ERROR,
        'Unable to create project due to an internal error.',
        500
      );
    }
  }

  /**
   * Retrieves authorized project details with task breakdown, members, and recent activity.
   */
  async function getProjectDetails(workspace, projectId) {
    const auth = await authorizeProjectAccess(prisma, workspace, projectId);
    const { project, projectMembership, canManageProject, canManageTasks } = auth;
    const now = nowFn();

    const [tasks, members, activityLogs] = await Promise.all([
      prisma.task.findMany({
        where: { organizationId: workspace.organizationId, projectId: project.id },
        select: { status: true, dueDate: true },
      }),
      prisma.projectMembership.findMany({
        where: { organizationId: workspace.organizationId, projectId: project.id },
        orderBy: [{ assignedAt: 'asc' }],
        select: {
          id: true,
          membershipId: true,
          role: true,
          assignedAt: true,
          membership: {
            select: {
              id: true,
              role: true,
              status: true,
              user: {
                select: { id: true, fullName: true, email: true },
              },
            },
          },
        },
      }),
      prisma.activityLog.findMany({
        where: { organizationId: workspace.organizationId, projectId: project.id },
        orderBy: { createdAt: 'desc' },
        take: 25,
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          summary: true,
          createdAt: true,
          actorMembership: {
            select: {
              id: true,
              role: true,
              user: { select: { id: true, fullName: true } },
            },
          },
        },
      }),
    ]);

    const byStatus = { TODO: 0, IN_PROGRESS: 0, IN_REVIEW: 0, DONE: 0 };
    let overdueTasks = 0;
    for (const t of tasks) {
      if (byStatus[t.status] !== undefined) byStatus[t.status] += 1;
      if (t.status !== TaskStatus.DONE && t.dueDate && t.dueDate.getTime() < now.getTime()) {
        overdueTasks += 1;
      }
    }

    const totalTasks = tasks.length;
    const completedTasks = byStatus.DONE;
    const summary = projectSummaryShape(
      project,
      { totalTasks, completedTasks, overdueTasks },
      members.length,
      projectMembership?.role || auth.effectiveRole
    );

    return {
      ...summary,
      permissions: {
        canManageProject,
        canManageTasks,
      },
      taskBreakdown: byStatus,
      members: members.map((m) => ({
        id: m.id,
        membershipId: m.membershipId,
        projectRole: m.role,
        orgRole: m.membership.role,
        orgStatus: m.membership.status,
        assignedAt: m.assignedAt,
        user: m.membership.user,
      })),
      recentActivity: activityLogs.map((a) => ({
        id: a.id,
        action: a.action,
        entityType: a.entityType,
        entityId: a.entityId,
        summary: a.summary,
        createdAt: a.createdAt,
        actor: a.actorMembership
          ? {
              membershipId: a.actorMembership.id,
              role: a.actorMembership.role,
              fullName: a.actorMembership.user.fullName,
            }
          : null,
      })),
    };
  }

  /**
   * Updates project metadata and non-archived status cleanly with activity logging.
   */
  async function updateProject(workspace, projectId, input) {
    const auth = await authorizeProjectAccess(prisma, workspace, projectId, {
      requireProjectManage: true,
    });
    const existing = auth.project;

    if (existing.status === ProjectStatus.ARCHIVED) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.INVALID_STATE_TRANSITION,
        'Archived projects cannot be edited.',
        409
      );
    }

    const mergedStart = input.startDate !== undefined ? input.startDate : existing.startDate;
    const mergedDue = input.dueDate !== undefined ? input.dueDate : existing.dueDate;
    if (mergedStart && mergedDue && mergedDue.getTime() < mergedStart.getTime()) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.VALIDATION_ERROR,
        'Due date must be on or after the start date.',
        400
      );
    }

    const now = nowFn();
    const nextStatus = input.status ?? existing.status;
    let nextCompletedAt = existing.completedAt;
    if (nextStatus === ProjectStatus.COMPLETED && existing.status !== ProjectStatus.COMPLETED) {
      nextCompletedAt = now;
    } else if (nextStatus !== ProjectStatus.COMPLETED) {
      nextCompletedAt = null;
    }

    try {
      const updated = await prisma.$transaction(async (tx) => {
        const saved = await tx.project.update({
          where: { id: existing.id },
          data: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.code !== undefined ? { code: input.code } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.status !== undefined ? { status: input.status } : {}),
            ...(input.startDate !== undefined ? { startDate: input.startDate } : {}),
            ...(input.dueDate !== undefined ? { dueDate: input.dueDate } : {}),
            completedAt: nextCompletedAt,
          },
          select: {
            id: true,
            organizationId: true,
            name: true,
            code: true,
            description: true,
            status: true,
            startDate: true,
            dueDate: true,
            completedAt: true,
            archivedAt: true,
            createdAt: true,
            updatedAt: true,
          },
        });

        await tx.activityLog.create({
          data: {
            organizationId: workspace.organizationId,
            projectId: saved.id,
            actorMembershipId: workspace.membership.id,
            entityType: ActivityEntityType.PROJECT,
            entityId: saved.id,
            action: 'PROJECT_UPDATED',
            summary: `Updated project ${saved.code}`,
            metadata: { status: saved.status },
            createdAt: now,
          },
        });

        return saved;
      });

      const statsMap = await computeTaskCountsForProjects(workspace.organizationId, [updated.id]);
      const memberCount = await prisma.projectMembership.count({
        where: { organizationId: workspace.organizationId, projectId: updated.id },
      });
      return projectSummaryShape(updated, statsMap.get(updated.id), memberCount, auth.effectiveRole);
    } catch (err) {
      if (err instanceof BusinessError) throw err;
      if (err?.code === 'P2002') {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.CONFLICT,
          'A project with this code already exists in your organization.',
          409
        );
      }
      throw new BusinessError(
        BUSINESS_ERROR_CODES.INTERNAL_SERVER_ERROR,
        'Unable to update project due to an internal error.',
        500
      );
    }
  }

  /**
   * Archives a project cleanly (preferred over destructive deletion).
   */
  async function archiveProject(workspace, projectId) {
    const auth = await authorizeProjectAccess(prisma, workspace, projectId, {
      requireProjectManage: true,
    });
    const existing = auth.project;
    const now = nowFn();

    if (existing.status === ProjectStatus.ARCHIVED) {
      return projectSummaryShape(existing, {}, 0, auth.effectiveRole);
    }

    const archived = await prisma.$transaction(async (tx) => {
      const saved = await tx.project.update({
        where: { id: existing.id },
        data: {
          status: ProjectStatus.ARCHIVED,
          archivedAt: now,
        },
        select: {
          id: true,
          organizationId: true,
          name: true,
          code: true,
          description: true,
          status: true,
          startDate: true,
          dueDate: true,
          completedAt: true,
          archivedAt: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      await tx.activityLog.create({
        data: {
          organizationId: workspace.organizationId,
          projectId: saved.id,
          actorMembershipId: workspace.membership.id,
          entityType: ActivityEntityType.PROJECT,
          entityId: saved.id,
          action: 'PROJECT_ARCHIVED',
          summary: `Archived project ${saved.code}`,
          createdAt: now,
        },
      });

      return saved;
    });

    const statsMap = await computeTaskCountsForProjects(workspace.organizationId, [archived.id]);
    const memberCount = await prisma.projectMembership.count({
      where: { organizationId: workspace.organizationId, projectId: archived.id },
    });
    return projectSummaryShape(archived, statsMap.get(archived.id), memberCount, auth.effectiveRole);
  }

  /**
   * Assigns or updates an active organization member's membership on a project.
   */
  async function assignProjectMember(workspace, projectId, { membershipId, role }) {
    const auth = await authorizeProjectAccess(prisma, workspace, projectId, {
      requireProjectManage: true,
    });
    assertValidUuid(membershipId, 'Member ID');

    if (auth.project.status === ProjectStatus.ARCHIVED) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.INVALID_STATE_TRANSITION,
        'Cannot modify members on an archived project.',
        409
      );
    }

    // Prevent non-Owner managers from escalating anyone to OWNER project role
    if (
      workspace.membership.role !== MembershipRole.OWNER &&
      role === MembershipRole.OWNER
    ) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.FORBIDDEN,
        'Only an Organization Owner can assign the OWNER role on a project.',
        403
      );
    }

    const targetMembership = await prisma.membership.findFirst({
      where: {
        id: membershipId,
        organizationId: workspace.organizationId,
        status: MembershipStatus.ACTIVE,
      },
      select: {
        id: true,
        role: true,
        status: true,
        user: { select: { id: true, fullName: true, email: true } },
      },
    });

    if (!targetMembership) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.NOT_FOUND,
        'Active workspace member not found.',
        404
      );
    }

    // Prevent escalating a project member above their organization-level role
    if ((ROLE_RANK[role] || 0) > (ROLE_RANK[targetMembership.role] || 0)) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.FORBIDDEN,
        'Project role cannot exceed the member\'s organization role.',
        403
      );
    }

    const now = nowFn();
    const record = await prisma.$transaction(async (tx) => {
      const upserted = await tx.projectMembership.upsert({
        where: {
          projectId_membershipId: {
            projectId: auth.project.id,
            membershipId: targetMembership.id,
          },
        },
        update: { role },
        create: {
          organizationId: workspace.organizationId,
          projectId: auth.project.id,
          membershipId: targetMembership.id,
          role,
          assignedAt: now,
        },
        select: {
          id: true,
          membershipId: true,
          role: true,
          assignedAt: true,
        },
      });

      await tx.activityLog.create({
        data: {
          organizationId: workspace.organizationId,
          projectId: auth.project.id,
          actorMembershipId: workspace.membership.id,
          entityType: ActivityEntityType.PROJECT_MEMBERSHIP,
          entityId: upserted.id,
          action: 'PROJECT_MEMBER_ASSIGNED',
          summary: `Assigned ${targetMembership.user.fullName} as ${role}`,
          metadata: { membershipId: targetMembership.id, role },
          createdAt: now,
        },
      });

      if (targetMembership.id !== workspace.membership.id) {
        await tx.notification.create({
          data: {
            organizationId: workspace.organizationId,
            recipientMembershipId: targetMembership.id,
            type: NotificationType.PROJECT_MEMBER_ADDED,
            title: 'Added to project',
            message: `You were assigned to ${auth.project.code} (${auth.project.name}) as ${role}`,
            entityType: ActivityEntityType.PROJECT,
            entityId: auth.project.id,
            createdAt: now,
          },
        });
      }

      return upserted;
    });

    return {
      id: record.id,
      membershipId: record.membershipId,
      projectRole: record.role,
      orgRole: targetMembership.role,
      orgStatus: targetMembership.status,
      assignedAt: record.assignedAt,
      user: targetMembership.user,
    };
  }

  /**
   * Removes a member from a project while ensuring non-Owner managers cannot remove themselves
   * if it leaves the project without any Project Manager.
   */
  async function removeProjectMember(workspace, projectId, targetMembershipId) {
    const auth = await authorizeProjectAccess(prisma, workspace, projectId, {
      requireProjectManage: true,
    });
    assertValidUuid(targetMembershipId, 'Member ID');

    const existingMember = await prisma.projectMembership.findUnique({
      where: {
        projectId_membershipId: {
          projectId: auth.project.id,
          membershipId: targetMembershipId,
        },
      },
      select: {
        id: true,
        role: true,
        membership: { select: { user: { select: { fullName: true } } } },
      },
    });

    if (!existingMember) {
      throw new BusinessError(BUSINESS_ERROR_CODES.NOT_FOUND, 'Project member not found.', 404);
    }

    if (
      existingMember.role === MembershipRole.PROJECT_MANAGER &&
      workspace.membership.role !== MembershipRole.OWNER
    ) {
      const pmCount = await prisma.projectMembership.count({
        where: {
          organizationId: workspace.organizationId,
          projectId: auth.project.id,
          role: MembershipRole.PROJECT_MANAGER,
        },
      });
      if (pmCount <= 1) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.CONFLICT,
          'Project must retain at least one assigned Project Manager.',
          409
        );
      }
    }

    const now = nowFn();
    await prisma.$transaction(async (tx) => {
      await tx.projectMembership.delete({
        where: { id: existingMember.id },
      });

      await tx.activityLog.create({
        data: {
          organizationId: workspace.organizationId,
          projectId: auth.project.id,
          actorMembershipId: workspace.membership.id,
          entityType: ActivityEntityType.PROJECT_MEMBERSHIP,
          entityId: existingMember.id,
          action: 'PROJECT_MEMBER_REMOVED',
          summary: `Removed ${existingMember.membership.user.fullName} from project`,
          metadata: { membershipId: targetMembershipId },
          createdAt: now,
        },
      });
    });

    return { removed: true, membershipId: targetMembershipId };
  }

  /**
   * Lists active members of the workspace solely for authorized project/task assignment selectors.
   */
  async function listEligibleWorkspaceMembers(workspace) {
    const { organizationId, membership } = workspace;
    if (membership.role === MembershipRole.DEVELOPER) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.FORBIDDEN,
        'You do not have permission to list organization members for assignment.',
        403
      );
    }

    const members = await prisma.membership.findMany({
      where: {
        organizationId,
        status: MembershipStatus.ACTIVE,
      },
      orderBy: [{ joinedAt: 'asc' }],
      select: {
        id: true,
        role: true,
        status: true,
        user: { select: { id: true, fullName: true, email: true } },
      },
    });

    return members.map((m) => ({
      membershipId: m.id,
      role: m.role,
      status: m.status,
      user: m.user,
    }));
  }

  return {
    listProjects,
    createProject,
    getProjectDetails,
    updateProject,
    archiveProject,
    assignProjectMember,
    removeProjectMember,
    listEligibleWorkspaceMembers,
  };
}

const defaultProjectService = createProjectService();

export const {
  listProjects,
  createProject,
  getProjectDetails,
  updateProject,
  archiveProject,
  assignProjectMember,
  removeProjectMember,
  listEligibleWorkspaceMembers,
} = defaultProjectService;
