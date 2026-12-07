import {
  ActivityEntityType,
  IssueStatus,
  MembershipRole,
  MembershipStatus,
  NotificationType,
  Priority,
  ProjectStatus,
} from '@prisma/client';
import { prisma as defaultPrisma } from '../config/database.js';
import { BUSINESS_ERROR_CODES, BusinessError } from '../utils/businessError.js';
import { assertValidUuid, authorizeProjectAccess } from './authorization.service.js';

const DEFAULT_PAGE_LIMIT = 25;
const MAX_PAGE_LIMIT = 50;

const ALLOWED_ISSUE_TRANSITIONS = Object.freeze({
  [IssueStatus.OPEN]: new Set([IssueStatus.IN_PROGRESS, IssueStatus.RESOLVED, IssueStatus.CLOSED]),
  [IssueStatus.IN_PROGRESS]: new Set([IssueStatus.OPEN, IssueStatus.RESOLVED, IssueStatus.CLOSED]),
  [IssueStatus.RESOLVED]: new Set([IssueStatus.OPEN, IssueStatus.IN_PROGRESS, IssueStatus.CLOSED]),
  [IssueStatus.CLOSED]: new Set([IssueStatus.OPEN, IssueStatus.IN_PROGRESS]),
});

const ISSUE_MEMBER_SELECT = {
  id: true,
  role: true,
  user: { select: { id: true, fullName: true, email: true } },
};

function parsePagination(query = {}) {
  const rawPage = Number.parseInt(query.page, 10);
  const rawLimit = Number.parseInt(query.limit, 10);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.min(rawPage, 10_000) : 1;
  const limit =
    Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, MAX_PAGE_LIMIT) : DEFAULT_PAGE_LIMIT;
  return { page, limit, skip: (page - 1) * limit };
}

function formatMember(m) {
  if (!m) return null;
  return {
    membershipId: m.id,
    role: m.role,
    fullName: m.user.fullName,
    email: m.user.email,
  };
}

function formatIssue(issue) {
  return {
    id: issue.id,
    organizationId: issue.organizationId,
    projectId: issue.projectId,
    project: issue.project
      ? { id: issue.project.id, name: issue.project.name, code: issue.project.code }
      : null,
    title: issue.title,
    description: issue.description,
    status: issue.status,
    priority: issue.priority,
    resolvedAt: issue.resolvedAt,
    closedAt: issue.closedAt,
    createdAt: issue.createdAt,
    updatedAt: issue.updatedAt,
    reporter: formatMember(issue.reporterMembership),
    assignee: formatMember(issue.assigneeMembership),
  };
}

export function createIssueService(dependencies = {}) {
  const prisma = dependencies.prisma || defaultPrisma;
  const nowFn = dependencies.nowFn || (() => new Date());

  async function validateAssignee(tx, organizationId, projectId, assigneeMembershipId) {
    if (!assigneeMembershipId) return null;
    assertValidUuid(assigneeMembershipId, 'Assignee ID');

    const member = await tx.membership.findFirst({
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

    if (!member) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.FORBIDDEN,
        'Assignee must be an active member of the organization.',
        403
      );
    }

    if (projectId) {
      const projectMember = await tx.projectMembership.findUnique({
        where: {
          projectId_membershipId: {
            projectId,
            membershipId: member.id,
          },
        },
        select: { id: true },
      });

      if (!projectMember) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.FORBIDDEN,
          'Assignee must be an active member of the selected project.',
          403
        );
      }
    }

    return member;
  }

  async function authorizeIssueRead(workspace, issue, db = prisma) {
    const orgMembership = workspace.membership;
    if (issue.projectId) {
      const projectAuth = await authorizeProjectAccess(db, workspace, issue.projectId);
      return projectAuth;
    }

    if (orgMembership.role === MembershipRole.OWNER) {
      return null;
    }

    if (
      orgMembership.role !== MembershipRole.PROJECT_MANAGER &&
      issue.reporterMembershipId !== orgMembership.id &&
      issue.assigneeMembershipId !== orgMembership.id
    ) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.FORBIDDEN,
        'You do not have access to this issue.',
        403
      );
    }

    return null;
  }

  /**
   * Lists issues scoped strictly to the caller's tenant and authorized projects.
   */
  async function listIssues(workspace, query = {}) {
    const organizationId = workspace.organizationId;
    const orgMembership = workspace.membership;
    const { page, limit, skip } = parsePagination(query);

    const projectFilter =
      typeof query.projectId === 'string' && query.projectId.trim().length > 0
        ? query.projectId.trim()
        : null;
    if (projectFilter) {
      await authorizeProjectAccess(prisma, workspace, projectFilter);
    }

    const statusFilter =
      typeof query.status === 'string' && Object.values(IssueStatus).includes(query.status)
        ? query.status
        : null;
    const priorityFilter =
      typeof query.priority === 'string' && Object.values(Priority).includes(query.priority)
        ? query.priority
        : null;
    const assigneeFilter =
      typeof query.assigneeMembershipId === 'string' && query.assigneeMembershipId.trim().length > 0
        ? query.assigneeMembershipId.trim()
        : null;
    if (assigneeFilter) {
      assertValidUuid(assigneeFilter, 'Assignee filter');
    }
    const search =
      typeof query.search === 'string' ? query.search.replace(/\0/g, '').trim() : '';

    const accessScope =
      orgMembership.role === MembershipRole.OWNER
        ? {}
        : {
            OR: [
              { project: { members: { some: { membershipId: orgMembership.id } } } },
              ...(orgMembership.role === MembershipRole.PROJECT_MANAGER
                ? [{ projectId: null }]
                : []),
              { AND: [{ projectId: null }, { reporterMembershipId: orgMembership.id }] },
              { AND: [{ projectId: null }, { assigneeMembershipId: orgMembership.id }] },
            ],
          };

    const where = {
      organizationId,
      ...(projectFilter ? { projectId: projectFilter } : {}),
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(priorityFilter ? { priority: priorityFilter } : {}),
      ...(assigneeFilter ? { assigneeMembershipId: assigneeFilter } : {}),
      ...(search.length > 0 ? { title: { contains: search, mode: 'insensitive' } } : {}),
      ...accessScope,
    };

    const [total, issues] = await Promise.all([
      prisma.issue.count({ where }),
      prisma.issue.findMany({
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
          resolvedAt: true,
          closedAt: true,
          createdAt: true,
          updatedAt: true,
          project: { select: { id: true, name: true, code: true } },
          reporterMembership: { select: ISSUE_MEMBER_SELECT },
          assigneeMembership: { select: ISSUE_MEMBER_SELECT },
        },
      }),
    ]);

    return {
      items: issues.map(formatIssue),
      pagination: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  /**
   * Retrieves details for a single issue after verifying tenant & project access.
   */
  async function getIssueDetails(workspace, issueId) {
    assertValidUuid(issueId, 'Issue ID');

    const issue = await prisma.issue.findFirst({
      where: {
        id: issueId,
        organizationId: workspace.organizationId,
      },
      select: {
        id: true,
        organizationId: true,
        projectId: true,
        reporterMembershipId: true,
        assigneeMembershipId: true,
        title: true,
        description: true,
        status: true,
        priority: true,
        resolvedAt: true,
        closedAt: true,
        createdAt: true,
        updatedAt: true,
        project: { select: { id: true, name: true, code: true } },
        reporterMembership: { select: ISSUE_MEMBER_SELECT },
        assigneeMembership: { select: ISSUE_MEMBER_SELECT },
      },
    });

    if (!issue) {
      throw new BusinessError(BUSINESS_ERROR_CODES.NOT_FOUND, 'Issue not found.', 404);
    }

    await authorizeIssueRead(workspace, issue);
    return formatIssue(issue);
  }

  /**
   * Creates an issue scoped to the active workspace (and optional authorized project).
   */
  async function createIssue(workspace, input) {
    if (input.projectId) {
      const auth = await authorizeProjectAccess(prisma, workspace, input.projectId);
      if (auth.project.status === ProjectStatus.ARCHIVED) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.INVALID_STATE_TRANSITION,
          'Issues cannot be logged against an archived project.',
          409
        );
      }
    }

    if (
      input.assigneeMembershipId &&
      workspace.membership.role === MembershipRole.DEVELOPER &&
      input.assigneeMembershipId !== workspace.membership.id
    ) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.FORBIDDEN,
        'Developers cannot assign issues to other members.',
        403
      );
    }

    const now = nowFn();
    const created = await prisma.$transaction(async (tx) => {
      const assignee = await validateAssignee(
        tx,
        workspace.organizationId,
        input.projectId ?? null,
        input.assigneeMembershipId ?? null
      );

      const issue = await tx.issue.create({
        data: {
          organizationId: workspace.organizationId,
          projectId: input.projectId ?? null,
          title: input.title,
          description: input.description ?? null,
          status: IssueStatus.OPEN,
          priority: input.priority || Priority.MEDIUM,
          reporterMembershipId: workspace.membership.id,
          assigneeMembershipId: assignee ? assignee.id : null,
        },
        select: {
          id: true,
          organizationId: true,
          projectId: true,
          title: true,
          description: true,
          status: true,
          priority: true,
          resolvedAt: true,
          closedAt: true,
          createdAt: true,
          updatedAt: true,
          project: { select: { id: true, name: true, code: true } },
          reporterMembership: { select: ISSUE_MEMBER_SELECT },
          assigneeMembership: { select: ISSUE_MEMBER_SELECT },
        },
      });

      await tx.activityLog.create({
        data: {
          organizationId: workspace.organizationId,
          projectId: issue.projectId,
          actorMembershipId: workspace.membership.id,
          entityType: ActivityEntityType.ISSUE,
          entityId: issue.id,
          action: 'ISSUE_CREATED',
          summary: `Logged issue "${issue.title}" (${issue.priority})`,
          metadata: { priority: issue.priority, status: issue.status },
          createdAt: now,
        },
      });

      if (assignee && assignee.id !== workspace.membership.id) {
        await tx.notification.create({
          data: {
            organizationId: workspace.organizationId,
            recipientMembershipId: assignee.id,
            type: NotificationType.ISSUE_ASSIGNED,
            title: 'New issue assigned',
            message: `You were assigned issue "${issue.title}" (${issue.priority})`,
            entityType: ActivityEntityType.ISSUE,
            entityId: issue.id,
            createdAt: now,
          },
        });
      }

      return issue;
    });

    return formatIssue(created);
  }

  /**
   * Updates an issue's details, assignment, or lifecycle status with strict tenant & role rules.
   */
  async function updateIssue(workspace, issueId, input) {
    assertValidUuid(issueId, 'Issue ID');

    const now = nowFn();
    const updated = await prisma.$transaction(async (tx) => {
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`SELECT "id" FROM "issues" WHERE "id" = ${issueId}::uuid AND "organization_id" = ${workspace.organizationId}::uuid FOR UPDATE`;
      }

      const existing = await tx.issue.findFirst({
        where: {
          id: issueId,
          organizationId: workspace.organizationId,
        },
        select: {
          id: true,
          organizationId: true,
          projectId: true,
          reporterMembershipId: true,
          assigneeMembershipId: true,
          title: true,
          status: true,
          priority: true,
          resolvedAt: true,
          closedAt: true,
        },
      });

      if (!existing) {
        throw new BusinessError(BUSINESS_ERROR_CODES.NOT_FOUND, 'Issue not found.', 404);
      }

      const projectAuth = await authorizeIssueRead(workspace, existing, tx);
      if (projectAuth?.project?.status === ProjectStatus.ARCHIVED) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.INVALID_STATE_TRANSITION,
          'Issues belonging to an archived project cannot be modified.',
          409
        );
      }

      const role = workspace.membership.role;
      const isManagerOrLead = projectAuth
        ? role === MembershipRole.OWNER || projectAuth.canManageTasks
        : role === MembershipRole.OWNER ||
          role === MembershipRole.PROJECT_MANAGER ||
          role === MembershipRole.TEAM_LEAD;
      const isReporterOrAssignee =
        existing.reporterMembershipId === workspace.membership.id ||
        existing.assigneeMembershipId === workspace.membership.id;

      if (!isManagerOrLead && !isReporterOrAssignee) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.FORBIDDEN,
          'You do not have permission to update this issue.',
          403
        );
      }

      if (!isManagerOrLead) {
        if (input.assigneeMembershipId !== undefined) {
          throw new BusinessError(
            BUSINESS_ERROR_CODES.FORBIDDEN,
            'Only Team Leads, Project Managers, or Owners can reassign issues.',
            403
          );
        }
        if (input.status === IssueStatus.CLOSED || existing.status === IssueStatus.CLOSED) {
          throw new BusinessError(
            BUSINESS_ERROR_CODES.FORBIDDEN,
            'Only Team Leads, Project Managers, or Owners can close or reopen closed issues.',
            403
          );
        }
      }

      const nextStatus = input.status ?? existing.status;
      if (input.status !== undefined && input.status !== existing.status) {
        const allowed = ALLOWED_ISSUE_TRANSITIONS[existing.status];
        if (!allowed || !allowed.has(input.status)) {
          throw new BusinessError(
            BUSINESS_ERROR_CODES.INVALID_STATE_TRANSITION,
            `Cannot transition issue from ${existing.status} to ${input.status}.`,
            409
          );
        }
      }

      let nextResolvedAt = existing.resolvedAt;
      let nextClosedAt = existing.closedAt;

      if (nextStatus === IssueStatus.RESOLVED) {
        nextResolvedAt = existing.resolvedAt || now;
        nextClosedAt = null;
      } else if (nextStatus === IssueStatus.CLOSED) {
        nextResolvedAt = existing.resolvedAt || now;
        nextClosedAt = existing.closedAt || now;
      } else {
        nextResolvedAt = null;
        nextClosedAt = null;
      }

      let nextAssigneeId = existing.assigneeMembershipId;
      let assigneeRecord = null;
      if (input.assigneeMembershipId !== undefined) {
        assigneeRecord = await validateAssignee(
          tx,
          workspace.organizationId,
          existing.projectId,
          input.assigneeMembershipId
        );
        nextAssigneeId = assigneeRecord ? assigneeRecord.id : null;
      }

      const row = await tx.issue.update({
        where: { id: existing.id },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.assigneeMembershipId !== undefined
            ? { assigneeMembershipId: nextAssigneeId }
            : {}),
          status: nextStatus,
          resolvedAt: nextResolvedAt,
          closedAt: nextClosedAt,
        },
        select: {
          id: true,
          organizationId: true,
          projectId: true,
          title: true,
          description: true,
          status: true,
          priority: true,
          resolvedAt: true,
          closedAt: true,
          createdAt: true,
          updatedAt: true,
          project: { select: { id: true, name: true, code: true } },
          reporterMembership: { select: ISSUE_MEMBER_SELECT },
          assigneeMembership: { select: ISSUE_MEMBER_SELECT },
        },
      });

      await tx.activityLog.create({
        data: {
          organizationId: workspace.organizationId,
          projectId: row.projectId,
          actorMembershipId: workspace.membership.id,
          entityType: ActivityEntityType.ISSUE,
          entityId: row.id,
          action:
            nextStatus !== existing.status ? 'ISSUE_STATUS_UPDATED' : 'ISSUE_UPDATED',
          summary: `Updated issue "${row.title}" (${row.status})`,
          metadata: { fromStatus: existing.status, toStatus: row.status },
          createdAt: now,
        },
      });

      if (
        assigneeRecord &&
        assigneeRecord.id !== existing.assigneeMembershipId &&
        assigneeRecord.id !== workspace.membership.id
      ) {
        await tx.notification.create({
          data: {
            organizationId: workspace.organizationId,
            recipientMembershipId: assigneeRecord.id,
            type: NotificationType.ISSUE_ASSIGNED,
            title: 'Issue assigned to you',
            message: `You were assigned issue "${row.title}" (${row.priority})`,
            entityType: ActivityEntityType.ISSUE,
            entityId: row.id,
            createdAt: now,
          },
        });
      }

      return row;
    });

    return formatIssue(updated);
  }

  return {
    listIssues,
    getIssueDetails,
    createIssue,
    updateIssue,
  };
}

const defaultIssueService = createIssueService();

export const { listIssues, getIssueDetails, createIssue, updateIssue } = defaultIssueService;
