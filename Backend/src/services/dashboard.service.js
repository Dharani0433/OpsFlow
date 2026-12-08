import {
  IncidentStatus,
  IssueStatus,
  MembershipRole,
  MembershipStatus,
  Priority,
  ProjectStatus,
  TaskStatus,
} from '@prisma/client';
import { prisma as defaultPrisma } from '../config/database.js';
import { BUSINESS_ERROR_CODES, BusinessError } from '../utils/businessError.js';

export function createDashboardService(dependencies = {}) {
  const prisma = dependencies.prisma || defaultPrisma;
  const nowFn = dependencies.nowFn || (() => new Date());

  async function buildProjectsOverview(projects, tasks, now) {
    const stats = new Map();
    for (const p of projects) {
      stats.set(p.id, { totalTasks: 0, completedTasks: 0, overdueTasks: 0 });
    }
    for (const t of tasks) {
      const s = stats.get(t.projectId);
      if (!s) continue;
      s.totalTasks += 1;
      if (t.status === TaskStatus.DONE) {
        s.completedTasks += 1;
      } else if (t.dueDate && t.dueDate.getTime() < now.getTime()) {
        s.overdueTasks += 1;
      }
    }

    return projects.map((p) => {
      const s = stats.get(p.id);
      const progressPercent =
        s.totalTasks > 0 ? Math.round((s.completedTasks / s.totalTasks) * 100) : 0;
      return {
        id: p.id,
        name: p.name,
        code: p.code,
        status: p.status,
        dueDate: p.dueDate,
        totalTasks: s.totalTasks,
        completedTasks: s.completedTasks,
        overdueTasks: s.overdueTasks,
        progressPercent,
      };
    });
  }

  /**
   * Returns real PostgreSQL-derived dashboard overview strictly for OWNER and PROJECT_MANAGER.
   */
  async function getDashboardOverview(workspace) {
    const { organizationId, membership } = workspace;
    const now = nowFn();

    if (
      membership.role !== MembershipRole.OWNER &&
      membership.role !== MembershipRole.PROJECT_MANAGER
    ) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.FORBIDDEN,
        'Owner or Project Manager workspace role is required for this dashboard.',
        403
      );
    }

    const projectWhere = {
      organizationId,
      status: { not: ProjectStatus.ARCHIVED },
      ...(membership.role === MembershipRole.OWNER
        ? {}
        : {
            members: {
              some: { membershipId: membership.id },
            },
          }),
    };

    const projects = await prisma.project.findMany({
      where: projectWhere,
      orderBy: [{ updatedAt: 'desc' }],
      select: {
        id: true,
        name: true,
        code: true,
        status: true,
        dueDate: true,
        completedAt: true,
      },
    });

    const projectIds = projects.map((p) => p.id);

    const [tasks, recentActivity] = await Promise.all([
      projectIds.length > 0
        ? prisma.task.findMany({
            where: {
              organizationId,
              projectId: { in: projectIds },
            },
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
      prisma.activityLog.findMany({
        where: {
          organizationId,
          ...(membership.role === MembershipRole.OWNER
            ? {}
            : {
                projectId: { in: projectIds.length > 0 ? projectIds : ['00000000-0000-0000-0000-000000000000'] },
              }),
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

    const taskStatusDistribution = {
      TODO: 0,
      IN_PROGRESS: 0,
      IN_REVIEW: 0,
      DONE: 0,
    };
    let overdueTasksCount = 0;
    const overdueTasksList = [];

    for (const t of tasks) {
      if (taskStatusDistribution[t.status] !== undefined) {
        taskStatusDistribution[t.status] += 1;
      }
      if (t.status !== TaskStatus.DONE && t.dueDate && t.dueDate.getTime() < now.getTime()) {
        overdueTasksCount += 1;
        overdueTasksList.push({
          id: t.id,
          title: t.title,
          status: t.status,
          priority: t.priority,
          dueDate: t.dueDate,
          project: t.project,
          assigneeName: t.assigneeMembership?.user?.fullName || null,
        });
      }
    }

    overdueTasksList.sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());

    const totalTasks = tasks.length;
    const completedTasks = taskStatusDistribution.DONE;
    const taskCompletionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;
    const projectsOverview = await buildProjectsOverview(projects, tasks, now);

    const formattedActivity = recentActivity.map((a) => ({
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
    }));

    if (membership.role === MembershipRole.OWNER) {
      const [allProjectsCount, activeMembersCount, issues, incidents] = await Promise.all([
        prisma.project.groupBy({
          by: ['status'],
          where: { organizationId },
          _count: { _all: true },
        }),
        prisma.membership.count({
          where: { organizationId, status: MembershipStatus.ACTIVE },
        }),
        prisma.issue.groupBy({
          by: ['status'],
          where: { organizationId },
          _count: { _all: true },
        }),
        prisma.incident.groupBy({
          by: ['status', 'priority'],
          where: { organizationId },
          _count: { _all: true },
        }),
      ]);

      const projectCountsByStatus = Object.fromEntries(
        Object.values(ProjectStatus).map((s) => [s, 0])
      );
      for (const row of allProjectsCount) {
        projectCountsByStatus[row.status] = row._count._all;
      }

      const issueByStatus = Object.fromEntries(Object.values(IssueStatus).map((s) => [s, 0]));
      for (const row of issues) {
        issueByStatus[row.status] = row._count._all;
      }

      const incidentByStatus = Object.fromEntries(
        Object.values(IncidentStatus).map((s) => [s, 0])
      );
      let criticalOpenIncidents = 0;
      for (const row of incidents) {
        incidentByStatus[row.status] = (incidentByStatus[row.status] || 0) + row._count._all;
        if (
          row.status !== IncidentStatus.RESOLVED &&
          row.priority === Priority.CRITICAL
        ) {
          criticalOpenIncidents += row._count._all;
        }
      }

      const totalProjects =
        projectCountsByStatus.PLANNED +
        projectCountsByStatus.ACTIVE +
        projectCountsByStatus.ON_HOLD +
        projectCountsByStatus.COMPLETED;

      return {
        role: MembershipRole.OWNER,
        summary: {
          totalProjects,
          activeProjects: projectCountsByStatus.ACTIVE,
          completedProjects: projectCountsByStatus.COMPLETED,
          archivedProjects: projectCountsByStatus.ARCHIVED,
          totalTasks,
          completedTasks,
          taskCompletionRate,
          overdueTasks: overdueTasksCount,
          activeTeamMembers: activeMembersCount,
          openIssues: issueByStatus.OPEN + issueByStatus.IN_PROGRESS,
          openIncidents:
            incidentByStatus.OPEN +
            incidentByStatus.INVESTIGATING +
            incidentByStatus.MITIGATED,
        },
        projectsOverview,
        taskDistribution: Object.entries(taskStatusDistribution).map(([status, count]) => ({
          status,
          count,
        })),
        issueSummary: {
          total: Object.values(issueByStatus).reduce((sum, n) => sum + n, 0),
          byStatus: issueByStatus,
        },
        incidentSummary: {
          total: Object.values(incidentByStatus).reduce((sum, n) => sum + n, 0),
          criticalActive: criticalOpenIncidents,
          byStatus: incidentByStatus,
        },
        overdueTasksList: overdueTasksList.slice(0, 10),
        recentActivity: formattedActivity,
      };
    }

    // PROJECT_MANAGER Dashboard
    const horizonMs = now.getTime() + 14 * 24 * 60 * 60 * 1000;
    const upcomingDeadlines = tasks
      .filter(
        (t) =>
          t.status !== TaskStatus.DONE &&
          t.dueDate &&
          t.dueDate.getTime() >= now.getTime() &&
          t.dueDate.getTime() <= horizonMs
      )
      .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime())
      .slice(0, 10)
      .map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        priority: t.priority,
        dueDate: t.dueDate,
        project: t.project,
        assigneeName: t.assigneeMembership?.user?.fullName || null,
      }));

    const workloadMap = new Map();
    for (const t of tasks) {
      if (!t.assigneeMembership) continue;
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
      const w = workloadMap.get(mid);
      if (t.status === TaskStatus.DONE) {
        w.completedTasks += 1;
      } else {
        w.activeTasks += 1;
        if (t.status === TaskStatus.IN_REVIEW) w.inReviewTasks += 1;
        if (t.dueDate && t.dueDate.getTime() < now.getTime()) w.overdueTasks += 1;
      }
    }

    return {
      role: MembershipRole.PROJECT_MANAGER,
      summary: {
        authorizedProjects: projects.length,
        activeProjects: projects.filter((p) => p.status === ProjectStatus.ACTIVE).length,
        completedProjects: projects.filter((p) => p.status === ProjectStatus.COMPLETED).length,
        totalTasks,
        completedTasks,
        taskCompletionRate,
        overdueTasks: overdueTasksCount,
        inReviewTasks: taskStatusDistribution.IN_REVIEW,
      },
      projectsOverview,
      taskDistribution: Object.entries(taskStatusDistribution).map(([status, count]) => ({
        status,
        count,
      })),
      upcomingDeadlines,
      teamWorkload: Array.from(workloadMap.values()).sort(
        (a, b) => b.activeTasks - a.activeTasks
      ),
      overdueTasksList: overdueTasksList.slice(0, 10),
      recentActivity: formattedActivity,
    };
  }

  return { getDashboardOverview };
}

const defaultDashboardService = createDashboardService();

export const { getDashboardOverview } = defaultDashboardService;
