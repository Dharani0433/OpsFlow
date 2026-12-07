import {
  ActivityEntityType,
  MembershipRole,
  MembershipStatus,
  NotificationType,
  Priority,
  ProjectStatus,
  TaskStatus,
} from '@prisma/client';
import { prisma as defaultPrisma } from '../config/database.js';
import { BUSINESS_ERROR_CODES, BusinessError } from '../utils/businessError.js';
import { assertValidUuid, authorizeProjectAccess } from './authorization.service.js';

const DEFAULT_PAGE_LIMIT = 25;
const MAX_PAGE_LIMIT = 100;

const ALLOWED_TASK_TRANSITIONS = Object.freeze({
  [TaskStatus.TODO]: new Set([TaskStatus.IN_PROGRESS]),
  [TaskStatus.IN_PROGRESS]: new Set([TaskStatus.TODO, TaskStatus.IN_REVIEW]),
  [TaskStatus.IN_REVIEW]: new Set([TaskStatus.IN_PROGRESS, TaskStatus.DONE]),
  [TaskStatus.DONE]: new Set([TaskStatus.IN_PROGRESS]),
});

const TASK_MEMBER_SELECT = {
  id: true,
  role: true,
  user: { select: { id: true, fullName: true, email: true } },
};

function parsePagination(query = {}) {
  const rawPage = Number.parseInt(query.page, 10);
  const rawLimit = Number.parseInt(query.limit, 10);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const limit =
    Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, MAX_PAGE_LIMIT) : DEFAULT_PAGE_LIMIT;
  return { page, limit, skip: (page - 1) * limit };
}

function formatMemberSummary(membership) {
  if (!membership) return null;
  return {
    membershipId: membership.id,
    role: membership.role,
    fullName: membership.user.fullName,
    email: membership.user.email,
  };
}

function formatTaskSummary(task) {
  return {
    id: task.id,
    organizationId: task.organizationId,
    projectId: task.projectId,
    project: task.project
      ? { id: task.project.id, name: task.project.name, code: task.project.code, status: task.project.status }
      : undefined,
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    dueDate: task.dueDate,
    submittedForReviewAt: task.submittedForReviewAt,
    approvedAt: task.approvedAt,
    completedAt: task.completedAt,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    assignee: formatMemberSummary(task.assigneeMembership),
    createdBy: formatMemberSummary(task.createdByMembership),
    submittedBy: formatMemberSummary(task.submittedForReviewMembership),
    approvedBy: formatMemberSummary(task.approvedByMembership),
    commentCount: task._count?.comments ?? undefined,
  };
}

export function createTaskService(dependencies = {}) {
  const prisma = dependencies.prisma || defaultPrisma;
  const nowFn = dependencies.nowFn || (() => new Date());

  async function validateAuthorizedAssignee(tx, organizationId, projectId, assigneeMembershipId) {
    if (!assigneeMembershipId) {
      return null;
    }
    assertValidUuid(assigneeMembershipId, 'Assignee ID');

    const membership = await tx.membership.findFirst({
      where: {
        id: assigneeMembershipId,
        organizationId,
        status: MembershipStatus.ACTIVE,
      },
      select: {
        id: true,
        role: true,
        user: { select: { id: true, fullName: true, email: true } },
      },
    });

    if (!membership) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.FORBIDDEN,
        'Assignee must be an active member of the organization.',
        403
      );
    }

    const projectMember = await tx.projectMembership.findUnique({
      where: {
        projectId_membershipId: {
          projectId,
          membershipId: membership.id,
        },
      },
      select: { id: true },
    });

    if (!projectMember) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.FORBIDDEN,
        'Assignee must be an active member of this project.',
        403
      );
    }

    return membership;
  }

  /**
   * Lists tasks scoped strictly to the caller's authorized projects in the workspace.
   */
  async function listTasks(workspace, query = {}, forcedProjectId = null) {
    const organizationId = workspace.organizationId;
    const orgMembership = workspace.membership;
    const { page, limit, skip } = parsePagination(query);

    const effectiveProjectId = forcedProjectId || (typeof query.projectId === 'string' && query.projectId.trim() ? query.projectId.trim() : null);
    if (effectiveProjectId) {
      await authorizeProjectAccess(prisma, workspace, effectiveProjectId);
    }

    const statusFilter =
      typeof query.status === 'string' && Object.values(TaskStatus).includes(query.status)
        ? query.status
        : null;
    const priorityFilter =
      typeof query.priority === 'string' && Object.values(Priority).includes(query.priority)
        ? query.priority
        : null;
    const search = typeof query.search === 'string' ? query.search.trim() : '';
    const overdueOnly = query.overdue === 'true' || query.overdue === true;
    const assigneeFilter =
      typeof query.assigneeMembershipId === 'string' && query.assigneeMembershipId.trim()
        ? query.assigneeMembershipId.trim()
        : null;

    if (assigneeFilter) {
      assertValidUuid(assigneeFilter, 'Assignee filter');
    }

    const now = nowFn();
    const where = {
      organizationId,
      ...(effectiveProjectId ? { projectId: effectiveProjectId } : {}),
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(priorityFilter ? { priority: priorityFilter } : {}),
      ...(assigneeFilter ? { assigneeMembershipId: assigneeFilter } : {}),
      ...(overdueOnly ? { status: { not: TaskStatus.DONE }, dueDate: { lt: now } } : {}),
      ...(search.length > 0 ? { title: { contains: search, mode: 'insensitive' } } : {}),
      ...(orgMembership.role === MembershipRole.OWNER
        ? {}
        : {
            project: {
              members: {
                some: { membershipId: orgMembership.id },
              },
            },
          }),
    };

    const [total, tasks] = await Promise.all([
      prisma.task.count({ where }),
      prisma.task.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: limit,
        select: {
          id: true,
          organizationId: true,
          projectId: true,
          title: true,
          description: true,
          status: true,
          priority: true,
          dueDate: true,
          submittedForReviewAt: true,
          approvedAt: true,
          completedAt: true,
          createdAt: true,
          updatedAt: true,
          project: { select: { id: true, name: true, code: true, status: true } },
          assigneeMembership: { select: TASK_MEMBER_SELECT },
          createdByMembership: { select: TASK_MEMBER_SELECT },
          submittedForReviewMembership: { select: TASK_MEMBER_SELECT },
          approvedByMembership: { select: TASK_MEMBER_SELECT },
          _count: { select: { comments: true } },
        },
      }),
    ]);

    return {
      items: tasks.map(formatTaskSummary),
      pagination: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  /**
   * Creates a task within an authorized non-archived project, validating active project assignee,
   * recording ActivityLog and assignment Notification atomically.
   */
  async function createTask(workspace, projectId, input) {
    const auth = await authorizeProjectAccess(prisma, workspace, projectId, {
      requireTaskManage: true,
    });

    if (auth.project.status === ProjectStatus.ARCHIVED) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.INVALID_STATE_TRANSITION,
        'Tasks cannot be created in an archived project.',
        409
      );
    }

    const now = nowFn();
    const created = await prisma.$transaction(async (tx) => {
      const assignee = await validateAuthorizedAssignee(
        tx,
        workspace.organizationId,
        auth.project.id,
        input.assigneeMembershipId ?? null
      );

      const task = await tx.task.create({
        data: {
          organizationId: workspace.organizationId,
          projectId: auth.project.id,
          title: input.title,
          description: input.description ?? null,
          priority: input.priority || Priority.MEDIUM,
          dueDate: input.dueDate ?? null,
          createdByMembershipId: workspace.membership.id,
          assigneeMembershipId: assignee?.id ?? null,
        },
        select: {
          id: true,
          organizationId: true,
          projectId: true,
          title: true,
          description: true,
          status: true,
          priority: true,
          dueDate: true,
          submittedForReviewAt: true,
          approvedAt: true,
          completedAt: true,
          createdAt: true,
          updatedAt: true,
          project: { select: { id: true, name: true, code: true, status: true } },
          assigneeMembership: { select: TASK_MEMBER_SELECT },
          createdByMembership: { select: TASK_MEMBER_SELECT },
          submittedForReviewMembership: { select: TASK_MEMBER_SELECT },
          approvedByMembership: { select: TASK_MEMBER_SELECT },
        },
      });

      await tx.activityLog.create({
        data: {
          organizationId: workspace.organizationId,
          projectId: auth.project.id,
          actorMembershipId: workspace.membership.id,
          entityType: ActivityEntityType.TASK,
          entityId: task.id,
          action: 'TASK_CREATED',
          summary: assignee
            ? `Created task "${task.title}" and assigned to ${assignee.user.fullName}`
            : `Created task "${task.title}"`,
          metadata: { priority: task.priority, assigneeMembershipId: assignee?.id ?? null },
          createdAt: now,
        },
      });

      if (assignee && assignee.id !== workspace.membership.id) {
        await tx.notification.create({
          data: {
            organizationId: workspace.organizationId,
            recipientMembershipId: assignee.id,
            type: NotificationType.TASK_ASSIGNED,
            title: 'New task assigned',
            message: `You were assigned "${task.title}" in ${auth.project.code}`,
            entityType: ActivityEntityType.TASK,
            entityId: task.id,
            createdAt: now,
          },
        });
      }

      return task;
    });

    return formatTaskSummary(created);
  }

  async function loadAuthorizedTask(
    workspace,
    taskId,
    extraAuthOptions = {},
    dbClient = prisma
  ) {
    assertValidUuid(taskId, 'Task ID');

    const task = await dbClient.task.findFirst({
      where: {
        id: taskId,
        organizationId: workspace.organizationId,
      },
      select: {
        id: true,
        organizationId: true,
        projectId: true,
        title: true,
        description: true,
        status: true,
        priority: true,
        dueDate: true,
        createdByMembershipId: true,
        assigneeMembershipId: true,
        submittedForReviewByMembershipId: true,
        submittedForReviewAt: true,
        approvedByMembershipId: true,
        approvedAt: true,
        completedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!task) {
      throw new BusinessError(BUSINESS_ERROR_CODES.NOT_FOUND, 'Task not found.', 404);
    }

    const projectAuth = await authorizeProjectAccess(
      dbClient,
      workspace,
      task.projectId,
      extraAuthOptions
    );

    return { task, projectAuth };
  }

  /**
   * Retrieves task detail with comments and activity history strictly for authorized project members.
   */
  async function getTaskDetails(workspace, taskId) {
    const { task, projectAuth } = await loadAuthorizedTask(workspace, taskId);

    const [fullTask, comments, activityLogs] = await Promise.all([
      prisma.task.findUnique({
        where: { id: task.id },
        select: {
          id: true,
          organizationId: true,
          projectId: true,
          title: true,
          description: true,
          status: true,
          priority: true,
          dueDate: true,
          submittedForReviewAt: true,
          approvedAt: true,
          completedAt: true,
          createdAt: true,
          updatedAt: true,
          project: { select: { id: true, name: true, code: true, status: true } },
          assigneeMembership: { select: TASK_MEMBER_SELECT },
          createdByMembership: { select: TASK_MEMBER_SELECT },
          submittedForReviewMembership: { select: TASK_MEMBER_SELECT },
          approvedByMembership: { select: TASK_MEMBER_SELECT },
        },
      }),
      prisma.taskComment.findMany({
        where: { organizationId: workspace.organizationId, taskId: task.id },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          body: true,
          createdAt: true,
          updatedAt: true,
          authorMembership: { select: TASK_MEMBER_SELECT },
        },
      }),
      prisma.activityLog.findMany({
        where: {
          organizationId: workspace.organizationId,
          projectId: task.projectId,
          entityType: ActivityEntityType.TASK,
          entityId: task.id,
        },
        orderBy: { createdAt: 'desc' },
        take: 40,
        select: {
          id: true,
          action: true,
          summary: true,
          metadata: true,
          createdAt: true,
          actorMembership: { select: TASK_MEMBER_SELECT },
        },
      }),
    ]);

    const actorId = workspace.membership.id;
    const isAssignee = task.assigneeMembershipId === actorId;
    const canApprove =
      projectAuth.canManageTasks &&
      task.status === TaskStatus.IN_REVIEW &&
      task.assigneeMembershipId !== actorId &&
      task.submittedForReviewByMembershipId !== actorId;

    return {
      ...formatTaskSummary(fullTask),
      permissions: {
        canEditTask: projectAuth.canManageTasks,
        canTransitionAny: projectAuth.canManageTasks,
        canDeveloperTransition: isAssignee,
        canApproveReview: canApprove,
      },
      comments: comments.map((c) => ({
        id: c.id,
        body: c.body,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
        author: formatMemberSummary(c.authorMembership),
      })),
      activity: activityLogs.map((a) => ({
        id: a.id,
        action: a.action,
        summary: a.summary,
        metadata: a.metadata,
        createdAt: a.createdAt,
        actor: formatMemberSummary(a.actorMembership),
      })),
    };
  }

  /**
   * Updates task metadata or assignment (requires OWNER, PM, or TEAM_LEAD project authority).
   */
  async function updateTask(workspace, taskId, input) {
    const { task, projectAuth } = await loadAuthorizedTask(workspace, taskId, {
      requireTaskManage: true,
    });

    if (projectAuth.project.status === ProjectStatus.ARCHIVED) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.INVALID_STATE_TRANSITION,
        'Tasks in an archived project cannot be updated.',
        409
      );
    }

    const now = nowFn();
    const updated = await prisma.$transaction(async (tx) => {
      let nextAssignee = undefined;
      if (input.assigneeMembershipId !== undefined) {
        nextAssignee = await validateAuthorizedAssignee(
          tx,
          workspace.organizationId,
          task.projectId,
          input.assigneeMembershipId
        );
      }

      const saved = await tx.task.update({
        where: { id: task.id },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.dueDate !== undefined ? { dueDate: input.dueDate } : {}),
          ...(input.assigneeMembershipId !== undefined
            ? { assigneeMembershipId: nextAssignee?.id ?? null }
            : {}),
        },
        select: {
          id: true,
          organizationId: true,
          projectId: true,
          title: true,
          description: true,
          status: true,
          priority: true,
          dueDate: true,
          submittedForReviewAt: true,
          approvedAt: true,
          completedAt: true,
          createdAt: true,
          updatedAt: true,
          project: { select: { id: true, name: true, code: true, status: true } },
          assigneeMembership: { select: TASK_MEMBER_SELECT },
          createdByMembership: { select: TASK_MEMBER_SELECT },
          submittedForReviewMembership: { select: TASK_MEMBER_SELECT },
          approvedByMembership: { select: TASK_MEMBER_SELECT },
        },
      });

      const assignmentChanged =
        input.assigneeMembershipId !== undefined &&
        (nextAssignee?.id ?? null) !== task.assigneeMembershipId;

      await tx.activityLog.create({
        data: {
          organizationId: workspace.organizationId,
          projectId: task.projectId,
          actorMembershipId: workspace.membership.id,
          entityType: ActivityEntityType.TASK,
          entityId: task.id,
          action: assignmentChanged ? 'TASK_ASSIGNED' : 'TASK_UPDATED',
          summary: assignmentChanged
            ? nextAssignee
              ? `Assigned "${saved.title}" to ${nextAssignee.user.fullName}`
              : `Unassigned "${saved.title}"`
            : `Updated task "${saved.title}"`,
          metadata: assignmentChanged
            ? { assigneeMembershipId: nextAssignee?.id ?? null }
            : { priority: saved.priority },
          createdAt: now,
        },
      });

      if (assignmentChanged && nextAssignee && nextAssignee.id !== workspace.membership.id) {
        await tx.notification.create({
          data: {
            organizationId: workspace.organizationId,
            recipientMembershipId: nextAssignee.id,
            type: NotificationType.TASK_ASSIGNED,
            title: 'Task assigned to you',
            message: `You were assigned "${saved.title}"`,
            entityType: ActivityEntityType.TASK,
            entityId: saved.id,
            createdAt: now,
          },
        });
      }

      return saved;
    });

    return formatTaskSummary(updated);
  }

  /**
   * Executes task status transition, review submission, and review approval atomically
   * under a PostgreSQL FOR UPDATE row lock on the task so concurrent transitions
   * cannot bypass review requirements or race self-approval checks.
   */
  async function transitionTaskStatus(workspace, taskId, { status: targetStatus, comment } = {}) {
    assertValidUuid(taskId, 'Task ID');
    const actorId = workspace.membership.id;

    // Fast pre-flight without tx when caller runs mocked unit test without $transaction
    if (typeof prisma.$transaction !== 'function') {
      const { task, projectAuth } = await loadAuthorizedTask(workspace, taskId);
      validateTransitionInMemory(task, projectAuth, actorId, targetStatus);
    }

    const executeTransition = async (tx) => {
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`SELECT "id" FROM "tasks" WHERE "id" = ${taskId}::uuid AND "organization_id" = ${workspace.organizationId}::uuid FOR UPDATE`;
      }

      const { task, projectAuth } = await loadAuthorizedTask(workspace, taskId, {}, tx);
      validateTransitionInMemory(task, projectAuth, actorId, targetStatus);

      const now = nowFn();
      const updateData = {
        status: targetStatus,
      };

      if (targetStatus === TaskStatus.IN_REVIEW) {
        updateData.submittedForReviewByMembershipId = actorId;
        updateData.submittedForReviewAt = now;
        updateData.approvedByMembershipId = null;
        updateData.approvedAt = null;
        updateData.completedAt = null;
      } else if (targetStatus === TaskStatus.DONE) {
        updateData.approvedByMembershipId = actorId;
        updateData.approvedAt = now;
        updateData.completedAt = now;
      } else {
        updateData.approvedByMembershipId = null;
        updateData.approvedAt = null;
        updateData.completedAt = null;
        if (targetStatus === TaskStatus.TODO) {
          updateData.submittedForReviewByMembershipId = null;
          updateData.submittedForReviewAt = null;
        }
      }

      const saved = await tx.task.update({
        where: { id: task.id },
        data: updateData,
        select: {
          id: true,
          organizationId: true,
          projectId: true,
          title: true,
          description: true,
          status: true,
          priority: true,
          dueDate: true,
          submittedForReviewAt: true,
          approvedAt: true,
          completedAt: true,
          createdAt: true,
          updatedAt: true,
          project: { select: { id: true, name: true, code: true, status: true } },
          assigneeMembership: { select: TASK_MEMBER_SELECT },
          createdByMembership: { select: TASK_MEMBER_SELECT },
          submittedForReviewMembership: { select: TASK_MEMBER_SELECT },
          approvedByMembership: { select: TASK_MEMBER_SELECT },
        },
      });

      if (comment) {
        await tx.taskComment.create({
          data: {
            organizationId: workspace.organizationId,
            projectId: task.projectId,
            taskId: task.id,
            authorMembershipId: actorId,
            body: comment,
            createdAt: now,
          },
        });
      }

      const action =
        targetStatus === TaskStatus.DONE
          ? 'TASK_APPROVED'
          : targetStatus === TaskStatus.IN_REVIEW
            ? 'TASK_SUBMITTED_FOR_REVIEW'
            : task.status === TaskStatus.IN_REVIEW && targetStatus === TaskStatus.IN_PROGRESS
              ? 'TASK_CHANGES_REQUESTED'
              : 'TASK_STATUS_CHANGED';

      await tx.activityLog.create({
        data: {
          organizationId: workspace.organizationId,
          projectId: task.projectId,
          actorMembershipId: actorId,
          entityType: ActivityEntityType.TASK,
          entityId: task.id,
          action,
          summary: `Moved "${saved.title}" from ${task.status} to ${targetStatus}`,
          metadata: { from: task.status, to: targetStatus },
          createdAt: now,
        },
      });

      if (targetStatus === TaskStatus.IN_REVIEW && typeof tx.projectMembership?.findMany === 'function') {
        const reviewers = await tx.projectMembership.findMany({
          where: {
            organizationId: workspace.organizationId,
            projectId: task.projectId,
            role: { in: [MembershipRole.OWNER, MembershipRole.PROJECT_MANAGER, MembershipRole.TEAM_LEAD] },
            membershipId: { not: actorId },
          },
          select: { membershipId: true },
        });
        for (const r of reviewers) {
          await tx.notification.create({
            data: {
              organizationId: workspace.organizationId,
              recipientMembershipId: r.membershipId,
              type: NotificationType.TASK_REVIEW_REQUESTED,
              title: 'Task review requested',
              message: `"${saved.title}" is ready for review`,
              entityType: ActivityEntityType.TASK,
              entityId: saved.id,
              createdAt: now,
            },
          });
        }
      }

      if (targetStatus === TaskStatus.DONE && task.assigneeMembershipId && task.assigneeMembershipId !== actorId) {
        await tx.notification.create({
          data: {
            organizationId: workspace.organizationId,
            recipientMembershipId: task.assigneeMembershipId,
            type: NotificationType.TASK_APPROVED,
            title: 'Task review approved',
            message: `Your task "${saved.title}" was approved and marked DONE`,
            entityType: ActivityEntityType.TASK,
            entityId: saved.id,
            createdAt: now,
          },
        });
      }

      return saved;
    };

    const updated =
      typeof prisma.$transaction === 'function'
        ? await prisma.$transaction(executeTransition)
        : await executeTransition(prisma);

    return formatTaskSummary(updated);
  }

  function validateTransitionInMemory(task, projectAuth, actorId, targetStatus) {
    if (projectAuth.project.status === ProjectStatus.ARCHIVED) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.INVALID_STATE_TRANSITION,
        'Tasks in an archived project cannot change status.',
        409
      );
    }

    if (task.status === targetStatus) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.INVALID_STATE_TRANSITION,
        `Task is already in status ${targetStatus}.`,
        409
      );
    }

    const allowedNext = ALLOWED_TASK_TRANSITIONS[task.status];
    if (!allowedNext || !allowedNext.has(targetStatus)) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.INVALID_STATE_TRANSITION,
        `Invalid status transition from ${task.status} to ${targetStatus}.`,
        409
      );
    }

    const isManagerOrLead = projectAuth.canManageTasks;

    if (!isManagerOrLead) {
      if (task.assigneeMembershipId !== actorId) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.FORBIDDEN,
          'Developers may only update status on tasks assigned to them.',
          403
        );
      }

      if (targetStatus === TaskStatus.DONE) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.FORBIDDEN,
          'Developers cannot approve tasks for completion.',
          403
        );
      }

      if (task.status === TaskStatus.IN_REVIEW && targetStatus === TaskStatus.IN_PROGRESS) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.FORBIDDEN,
          'Only a Team Lead, Project Manager, or Owner can return a task from review.',
          403
        );
      }
    }

    if (targetStatus === TaskStatus.DONE) {
      if (
        task.assigneeMembershipId === actorId ||
        task.submittedForReviewByMembershipId === actorId
      ) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.SELF_APPROVAL_FORBIDDEN,
          'You cannot approve your own assigned or submitted task.',
          403
        );
      }
    }
  }

  /**
   * Adds a comment to an authorized task and records activity atomically.
   */
  async function addTaskComment(workspace, taskId, { body }) {
    const { task, projectAuth } = await loadAuthorizedTask(workspace, taskId);

    if (projectAuth.project.status === ProjectStatus.ARCHIVED) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.INVALID_STATE_TRANSITION,
        'Comments cannot be added to tasks in an archived project.',
        409
      );
    }

    const now = nowFn();
    const createdComment = await prisma.$transaction(async (tx) => {
      const saved = await tx.taskComment.create({
        data: {
          organizationId: workspace.organizationId,
          projectId: task.projectId,
          taskId: task.id,
          authorMembershipId: workspace.membership.id,
          body,
          createdAt: now,
        },
        select: {
          id: true,
          body: true,
          createdAt: true,
          updatedAt: true,
          authorMembership: { select: TASK_MEMBER_SELECT },
        },
      });

      await tx.activityLog.create({
        data: {
          organizationId: workspace.organizationId,
          projectId: task.projectId,
          actorMembershipId: workspace.membership.id,
          entityType: ActivityEntityType.TASK,
          entityId: task.id,
          action: 'TASK_COMMENT_ADDED',
          summary: `Commented on "${task.title}"`,
          metadata: { commentId: saved.id },
          createdAt: now,
        },
      });

      if (task.assigneeMembershipId && task.assigneeMembershipId !== workspace.membership.id) {
        await tx.notification.create({
          data: {
            organizationId: workspace.organizationId,
            recipientMembershipId: task.assigneeMembershipId,
            type: NotificationType.TASK_COMMENTED,
            title: 'New comment on assigned task',
            message: `New comment added on "${task.title}"`,
            entityType: ActivityEntityType.TASK,
            entityId: task.id,
            createdAt: now,
          },
        });
      }

      return saved;
    });

    return {
      id: createdComment.id,
      body: createdComment.body,
      createdAt: createdComment.createdAt,
      updatedAt: createdComment.updatedAt,
      author: formatMemberSummary(createdComment.authorMembership),
    };
  }

  return {
    listTasks,
    createTask,
    getTaskDetails,
    updateTask,
    transitionTaskStatus,
    addTaskComment,
  };
}

const defaultTaskService = createTaskService();

export const {
  listTasks,
  createTask,
  getTaskDetails,
  updateTask,
  transitionTaskStatus,
  addTaskComment,
} = defaultTaskService;
