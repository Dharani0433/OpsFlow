import { MembershipRole, Priority, ProjectStatus, TaskStatus } from '@prisma/client';
import { prisma as defaultPrisma } from '../config/database.js';
import { BUSINESS_ERROR_CODES, BusinessError } from '../utils/businessError.js';
import { authorizeProjectAccess } from './authorization.service.js';

const TREND_DAYS = 14;

function toUtcDateKey(date) {
  return date.toISOString().slice(0, 10);
}

export function createAnalyticsService(dependencies = {}) {
  const prisma = dependencies.prisma || defaultPrisma;
  const nowFn = dependencies.nowFn || (() => new Date());

  /**
   * Generates strictly database-derived project and task analytics scoped by tenant & role.
   * Allowed roles: OWNER, PROJECT_MANAGER, TEAM_LEAD (DEVELOPER rejected 403).
   */
  async function getAnalytics(workspace, query = {}) {
    const { organizationId, membership } = workspace;

    if (membership.role === MembershipRole.DEVELOPER) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.FORBIDDEN,
        'Analytics access requires Team Lead, Project Manager, or Owner permissions.',
        403
      );
    }

    const projectFilterId =
      typeof query.projectId === 'string' && query.projectId.trim().length > 0
        ? query.projectId.trim()
        : null;

    if (projectFilterId) {
      await authorizeProjectAccess(prisma, workspace, projectFilterId);
    }

    const projects = await prisma.project.findMany({
      where: {
        organizationId,
        status: { not: ProjectStatus.ARCHIVED },
        ...(projectFilterId ? { id: projectFilterId } : {}),
        ...(membership.role === MembershipRole.OWNER
          ? {}
          : {
              members: {
                some: { membershipId: membership.id },
              },
            }),
      },
      orderBy: [{ createdAt: 'asc' }],
      select: {
        id: true,
        code: true,
        name: true,
        status: true,
      },
    });

    const projectIds = projects.map((p) => p.id);
    const now = nowFn();

    const tasks =
      projectIds.length > 0
        ? await prisma.task.findMany({
            where: {
              organizationId,
              projectId: { in: projectIds },
            },
            select: {
              id: true,
              projectId: true,
              status: true,
              priority: true,
              dueDate: true,
              createdAt: true,
              completedAt: true,
              assigneeMembership: {
                select: {
                  id: true,
                  user: { select: { id: true, fullName: true } },
                },
              },
            },
          })
        : [];

    const byProjectMap = new Map(
      projects.map((p) => [
        p.id,
        {
          id: p.id,
          code: p.code,
          name: p.name,
          status: p.status,
          totalTasks: 0,
          completedTasks: 0,
          overdueTasks: 0,
          completionRate: 0,
        },
      ])
    );

    const statusCounts = Object.fromEntries(Object.values(TaskStatus).map((s) => [s, 0]));
    const priorityCounts = Object.fromEntries(Object.values(Priority).map((p) => [p, 0]));
    const workloadMap = new Map();

    let overdueCount = 0;
    let activeTotal = 0;

    // Initialize 14-day UTC buckets cleanly
    const trendBuckets = [];
    const trendByDay = new Map();
    for (let offset = TREND_DAYS - 1; offset >= 0; offset -= 1) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - offset));
      const key = toUtcDateKey(d);
      const bucket = { date: key, createdCount: 0, completedCount: 0 };
      trendBuckets.push(bucket);
      trendByDay.set(key, bucket);
    }

    for (const t of tasks) {
      statusCounts[t.status] = (statusCounts[t.status] || 0) + 1;
      priorityCounts[t.priority] = (priorityCounts[t.priority] || 0) + 1;

      const projEntry = byProjectMap.get(t.projectId);
      if (projEntry) {
        projEntry.totalTasks += 1;
        if (t.status === TaskStatus.DONE) {
          projEntry.completedTasks += 1;
        }
      }

      const isOverdue = t.status !== TaskStatus.DONE && t.dueDate && t.dueDate.getTime() < now.getTime();
      if (t.status !== TaskStatus.DONE) {
        activeTotal += 1;
        if (isOverdue) {
          overdueCount += 1;
          if (projEntry) projEntry.overdueTasks += 1;
        }
      }

      if (t.assigneeMembership) {
        const mid = t.assigneeMembership.id;
        if (!workloadMap.has(mid)) {
          workloadMap.set(mid, {
            membershipId: mid,
            fullName: t.assigneeMembership.user.fullName,
            totalAssigned: 0,
            completedCount: 0,
            activeCount: 0,
            overdueCount: 0,
          });
        }
        const entry = workloadMap.get(mid);
        entry.totalAssigned += 1;
        if (t.status === TaskStatus.DONE) {
          entry.completedCount += 1;
        } else {
          entry.activeCount += 1;
          if (isOverdue) entry.overdueCount += 1;
        }
      }

      const createdKey = toUtcDateKey(t.createdAt);
      if (trendByDay.has(createdKey)) {
        trendByDay.get(createdKey).createdCount += 1;
      }

      if (t.completedAt) {
        const completedKey = toUtcDateKey(t.completedAt);
        if (trendByDay.has(completedKey)) {
          trendByDay.get(completedKey).completedCount += 1;
        }
      }
    }

    const projectCompletion = Array.from(byProjectMap.values()).map((p) => ({
      ...p,
      completionRate: p.totalTasks > 0 ? Math.round((p.completedTasks / p.totalTasks) * 100) : 0,
    }));

    return {
      scope: {
        organizationId,
        projectId: projectFilterId,
        authorizedProjectCount: projects.length,
        totalTasks: tasks.length,
      },
      projectCompletion,
      taskStatusDistribution: Object.entries(statusCounts).map(([status, count]) => ({
        status,
        count,
      })),
      priorityDistribution: Object.entries(priorityCounts).map(([priority, count]) => ({
        priority,
        count,
      })),
      overdueSummary: {
        overdueCount,
        activeTotal,
        onTrackCount: Math.max(0, activeTotal - overdueCount),
      },
      workloadByAssignee: Array.from(workloadMap.values()).sort(
        (a, b) => b.totalAssigned - a.totalAssigned
      ),
      completionTrend: trendBuckets,
    };
  }

  return { getAnalytics };
}

const defaultAnalyticsService = createAnalyticsService();

export const { getAnalytics } = defaultAnalyticsService;
