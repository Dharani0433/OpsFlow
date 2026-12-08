import {
  IncidentStatus,
  IssueStatus,
  MembershipRole,
  ProjectStatus,
  TaskStatus,
} from '@prisma/client';
import { prisma as defaultPrisma } from '../config/database.js';
import { BUSINESS_ERROR_CODES, BusinessError } from '../utils/businessError.js';

export function createRoleDashboardService(dependencies = {}) {
  const prisma = dependencies.prisma || defaultPrisma;
  const nowFn = dependencies.nowFn || (() => new Date());

  /**
   * Database-backed dashboard strictly for `TEAM_LEAD` scoped to projects where
   * the caller holds a `ProjectMembership` row in the active workspace.
   */
  async function getTeamLeadDashboard(workspace) {
    const { organizationId, membership } = workspace;
    if (membership.role !== MembershipRole.TEAM_LEAD) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.FORBIDDEN,
        'Team Lead workspace role is required for this dashboard.',
        403
      );
    }

    const now = nowFn();
    const projects = await prisma.project.findMany({
      where: {
        organizationId,
        status: { not: ProjectStatus.ARCHIVED },
        members: { some: { membershipId: membership.id } },
      },
      orderBy: [{ updatedAt: 'desc' }],
      select: {
        id: true,
        name: true,
        code: true,
        status: true,
        dueDate: true,
      },
    });

    const projectIds = projects.map((p) => p.id);
    const projectScopeOrMember =
      projectIds.length > 0
        ? [
            { projectId: { in: projectIds } },
            { AND: [{ projectId: null }, { reporterMembershipId: membership.id }] },
            { AND: [{ projectId: null }, { assigneeMembershipId: membership.id }] },
          ]
        : [
            { AND: [{ projectId: null }, { reporterMembershipId: membership.id }] },
            { AND: [{ projectId: null }, { assigneeMembershipId: membership.id }] },
          ];

    const incidentScope =
      projectIds.length > 0
        ? [
            { projectId: { in: projectIds } },
            { AND: [{ projectId: null }, { reporterMembershipId: membership.id }] },
            { AND: [{ projectId: null }, { commanderMembershipId: membership.id }] },
          ]
        : [
            { AND: [{ projectId: null }, { reporterMembershipId: membership.id }] },
            { AND: [{ projectId: null }, { commanderMembershipId: membership.id }] },
          ];

    const [tasks, openIssues, activeIncidents, recentActivity, unreadNotifications] =
      await Promise.all([
        projectIds.length > 0
          ? prisma.task.findMany({
              where: { organizationId, projectId: { in: projectIds } },
              select: {
                id: true,
                projectId: true,
                title: true,
                status: true,
                priority: true,
                dueDate: true,
                assigneeMembership: {
                  select: {
                    id: true,
                    role: true,
                    user: { select: { id: true, fullName: true } },
                  },
                },
                project: { select: { id: true, code: true, name: true } },
              },
            })
          : Promise.resolve([]),
        prisma.issue.findMany({
          where: {
            organizationId,
            status: { in: [IssueStatus.OPEN, IssueStatus.IN_PROGRESS] },
            OR: projectScopeOrMember,
          },
          orderBy: [{ updatedAt: 'desc' }],
          take: 15,
          select: {
            id: true,
            title: true,
            status: true,
            priority: true,
            createdAt: true,
            project: { select: { id: true, code: true, name: true } },
            assigneeMembership: {
              select: { id: true, user: { select: { fullName: true } } },
            },
          },
        }),
        prisma.incident.findMany({
          where: {
            organizationId,
            status: {
              in: [
                IncidentStatus.OPEN,
                IncidentStatus.INVESTIGATING,
                IncidentStatus.MITIGATED,
              ],
            },
            OR: incidentScope,
          },
          orderBy: [{ updatedAt: 'desc' }],
          take: 10,
          select: {
            id: true,
            title: true,
            status: true,
            priority: true,
            createdAt: true,
            project: { select: { id: true, code: true, name: true } },
            commanderMembership: {
              select: { id: true, user: { select: { fullName: true } } },
            },
          },
        }),
        projectIds.length > 0
          ? prisma.activityLog.findMany({
              where: {
                organizationId,
                projectId: { in: projectIds },
              },
              orderBy: { createdAt: 'desc' },
              take: 15,
              select: {
                id: true,
                action: true,
                entityType: true,
                entityId: true,
                summary: true,
                createdAt: true,
                project: { select: { id: true, code: true, name: true } },
                actorMembership: {
                  select: {
                    id: true,
                    role: true,
                    user: { select: { id: true, fullName: true } },
                  },
                },
              },
            })
          : Promise.resolve([]),
        prisma.notification.count({
          where: {
            organizationId,
            recipientMembershipId: membership.id,
            readAt: null,
          },
        }),
      ]);

    const taskDistribution = { TODO: 0, IN_PROGRESS: 0, IN_REVIEW: 0, DONE: 0 };
    const projectStats = new Map(
      projects.map((p) => [p.id, { totalTasks: 0, completedTasks: 0, overdueTasks: 0 }])
    );
    const workloadMap = new Map();
    let overdueTasks = 0;

    for (const t of tasks) {
      if (taskDistribution[t.status] !== undefined) {
        taskDistribution[t.status] += 1;
      }
      const pStat = projectStats.get(t.projectId);
      if (pStat) {
        pStat.totalTasks += 1;
        if (t.status === TaskStatus.DONE) {
          pStat.completedTasks += 1;
        } else if (t.dueDate && t.dueDate.getTime() < now.getTime()) {
          pStat.overdueTasks += 1;
          overdueTasks += 1;
        }
      }

      if (t.assigneeMembership) {
        const mid = t.assigneeMembership.id;
        if (!workloadMap.has(mid)) {
          workloadMap.set(mid, {
            membershipId: mid,
            fullName: t.assigneeMembership.user.fullName,
            role: t.assigneeMembership.role,
            activeTasks: 0,
            inReviewTasks: 0,
            completedTasks: 0,
            overdueTasks: 0,
          });
        }
        const entry = workloadMap.get(mid);
        if (t.status === TaskStatus.DONE) {
          entry.completedTasks += 1;
        } else {
          entry.activeTasks += 1;
          if (t.status === TaskStatus.IN_REVIEW) entry.inReviewTasks += 1;
          if (t.dueDate && t.dueDate.getTime() < now.getTime()) entry.overdueTasks += 1;
        }
      }
    }

    const totalTasks = tasks.length;
    const completedTasks = taskDistribution.DONE;
    const taskCompletionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

    return {
      role: MembershipRole.TEAM_LEAD,
      summary: {
        assignedProjects: projects.length,
        totalTasks,
        completedTasks,
        inReviewTasks: taskDistribution.IN_REVIEW,
        overdueTasks,
        taskCompletionRate,
        openIssues: openIssues.length,
        activeIncidents: activeIncidents.length,
        unreadNotifications,
      },
      assignedProjects: projects.map((p) => {
        const s = projectStats.get(p.id);
        return {
          ...p,
          totalTasks: s.totalTasks,
          completedTasks: s.completedTasks,
          overdueTasks: s.overdueTasks,
          progressPercent:
            s.totalTasks > 0 ? Math.round((s.completedTasks / s.totalTasks) * 100) : 0,
        };
      }),
      taskDistribution: Object.entries(taskDistribution).map(([status, count]) => ({
        status,
        count,
      })),
      teamWorkload: Array.from(workloadMap.values()).sort(
        (a, b) => b.activeTasks - a.activeTasks
      ),
      openIssues: openIssues.map((i) => ({
        id: i.id,
        title: i.title,
        status: i.status,
        priority: i.priority,
        createdAt: i.createdAt,
        project: i.project,
        assigneeName: i.assigneeMembership?.user?.fullName || null,
      })),
      relevantIncidents: activeIncidents.map((inc) => ({
        id: inc.id,
        title: inc.title,
        status: inc.status,
        priority: inc.priority,
        createdAt: inc.createdAt,
        project: inc.project,
        commanderName: inc.commanderMembership?.user?.fullName || null,
      })),
      recentActivity: recentActivity.map((a) => ({
        id: a.id,
        action: a.action,
        entityType: a.entityType,
        entityId: a.entityId,
        summary: a.summary,
        createdAt: a.createdAt,
        project: a.project,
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
   * Database-backed dashboard strictly for `DEVELOPER` scoped to their assigned
   * projects, assigned tasks, assigned/reported issues, notifications, and authorized activity.
   */
  async function getDeveloperDashboard(workspace) {
    const { organizationId, membership } = workspace;
    if (membership.role !== MembershipRole.DEVELOPER) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.FORBIDDEN,
        'Developer workspace role is required for this dashboard.',
        403
      );
    }

    const now = nowFn();
    const projects = await prisma.project.findMany({
      where: {
        organizationId,
        status: { not: ProjectStatus.ARCHIVED },
        members: { some: { membershipId: membership.id } },
      },
      orderBy: [{ updatedAt: 'desc' }],
      select: {
        id: true,
        name: true,
        code: true,
        status: true,
        dueDate: true,
      },
    });

    const projectIds = projects.map((p) => p.id);

    const [
      assignedTasks,
      assignedIssues,
      notifications,
      unreadNotifications,
      recentActivity,
    ] = await Promise.all([
      projectIds.length > 0
        ? prisma.task.findMany({
            where: {
              organizationId,
              assigneeMembershipId: membership.id,
              projectId: { in: projectIds },
            },
            orderBy: [{ dueDate: 'asc' }, { updatedAt: 'desc' }],
            select: {
              id: true,
              projectId: true,
              title: true,
              status: true,
              priority: true,
              dueDate: true,
              updatedAt: true,
              project: { select: { id: true, code: true, name: true } },
            },
          })
        : Promise.resolve([]),
      prisma.issue.findMany({
        where: {
          organizationId,
          OR: [
            ...(projectIds.length > 0
              ? [
                  {
                    AND: [
                      { projectId: { in: projectIds } },
                      {
                        OR: [
                          { assigneeMembershipId: membership.id },
                          { reporterMembershipId: membership.id },
                        ],
                      },
                    ],
                  },
                ]
              : []),
            {
              AND: [
                { projectId: null },
                {
                  OR: [
                    { assigneeMembershipId: membership.id },
                    { reporterMembershipId: membership.id },
                  ],
                },
              ],
            },
          ],
        },
        orderBy: [{ updatedAt: 'desc' }],
        take: 15,
        select: {
          id: true,
          title: true,
          status: true,
          priority: true,
          createdAt: true,
          updatedAt: true,
          project: { select: { id: true, code: true, name: true } },
        },
      }),
      prisma.notification.findMany({
        where: {
          organizationId,
          recipientMembershipId: membership.id,
        },
        orderBy: [{ createdAt: 'desc' }],
        take: 10,
        select: {
          id: true,
          type: true,
          title: true,
          message: true,
          entityType: true,
          entityId: true,
          readAt: true,
          createdAt: true,
        },
      }),
      prisma.notification.count({
        where: {
          organizationId,
          recipientMembershipId: membership.id,
          readAt: null,
        },
      }),
      prisma.activityLog.findMany({
        where: {
          organizationId,
          OR: [
            ...(projectIds.length > 0 ? [{ projectId: { in: projectIds } }] : []),
            { AND: [{ projectId: null }, { actorMembershipId: membership.id }] },
          ],
        },
        orderBy: { createdAt: 'desc' },
        take: 15,
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          summary: true,
          createdAt: true,
          project: { select: { id: true, code: true, name: true } },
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

    const taskCounts = { TODO: 0, IN_PROGRESS: 0, IN_REVIEW: 0, DONE: 0 };
    let overdueTasks = 0;
    for (const t of assignedTasks) {
      if (taskCounts[t.status] !== undefined) taskCounts[t.status] += 1;
      if (t.status !== TaskStatus.DONE && t.dueDate && t.dueDate.getTime() < now.getTime()) {
        overdueTasks += 1;
      }
    }

    const openAssignedIssues = assignedIssues.filter(
      (i) => i.status === IssueStatus.OPEN || i.status === IssueStatus.IN_PROGRESS
    ).length;

    return {
      role: MembershipRole.DEVELOPER,
      summary: {
        assignedProjects: projects.length,
        assignedTasksCount: assignedTasks.length,
        todoTasks: taskCounts.TODO,
        inProgressTasks: taskCounts.IN_PROGRESS,
        inReviewTasks: taskCounts.IN_REVIEW,
        completedTasks: taskCounts.DONE,
        overdueTasks,
        openAssignedIssues,
        unreadNotifications,
      },
      assignedProjects: projects,
      assignedTasks,
      assignedIssues,
      notifications,
      recentActivity: recentActivity.map((a) => ({
        id: a.id,
        action: a.action,
        entityType: a.entityType,
        entityId: a.entityId,
        summary: a.summary,
        createdAt: a.createdAt,
        project: a.project,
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

  return {
    getTeamLeadDashboard,
    getDeveloperDashboard,
  };
}

const defaultRoleDashboardService = createRoleDashboardService();

export const { getTeamLeadDashboard, getDeveloperDashboard } = defaultRoleDashboardService;
