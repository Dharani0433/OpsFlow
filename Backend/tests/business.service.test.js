import { jest } from '@jest/globals';
import { MembershipRole, MembershipStatus, ProjectStatus, TaskStatus } from '@prisma/client';
import { createProjectService } from '../src/services/project.service.js';
import { createTaskService } from '../src/services/task.service.js';
import { createAnalyticsService } from '../src/services/analytics.service.js';
import { BUSINESS_ERROR_CODES } from '../src/utils/businessError.js';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const PM_ID = '22222222-2222-4222-8222-222222222222';
const DEV_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_DEV_ID = '44444444-4444-4444-8444-444444444444';
const PROJECT_ID = '55555555-5555-4555-8555-555555555555';
const TASK_ID = '66666666-6666-4666-8666-666666666666';

function workspaceFor(role, id) {
  return {
    organizationId: ORG_ID,
    organization: { id: ORG_ID, name: 'Acme', slug: 'acme' },
    membership: { id, organizationId: ORG_ID, role, status: MembershipStatus.ACTIVE },
  };
}

describe('OpsFlow Core Business Services Unit Tests', () => {
  test('project service blocks PM role escalation to OWNER and prevents removing last PM', async () => {
    const prisma = {
      project: {
        findFirst: jest.fn().mockResolvedValue({
          id: PROJECT_ID,
          organizationId: ORG_ID,
          name: 'Core',
          code: 'CORE',
          status: ProjectStatus.ACTIVE,
        }),
      },
      projectMembership: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'pm-row', role: MembershipRole.PROJECT_MANAGER }),
        count: jest.fn().mockResolvedValue(1),
      },
    };
    const svc = createProjectService({ prisma });

    await expect(
      svc.assignProjectMember(workspaceFor(MembershipRole.PROJECT_MANAGER, PM_ID), PROJECT_ID, {
        membershipId: DEV_ID,
        role: MembershipRole.OWNER,
      })
    ).rejects.toMatchObject({ code: BUSINESS_ERROR_CODES.FORBIDDEN, statusCode: 403 });

    await expect(
      svc.removeProjectMember(workspaceFor(MembershipRole.PROJECT_MANAGER, PM_ID), PROJECT_ID, PM_ID)
    ).rejects.toMatchObject({ code: BUSINESS_ERROR_CODES.CONFLICT, statusCode: 409 });
  });

  test('task service enforces developer own-task scope and blocks self-approval even after reassignment', async () => {
    const prisma = {
      task: {
        findFirst: jest.fn().mockResolvedValue({
          id: TASK_ID,
          organizationId: ORG_ID,
          projectId: PROJECT_ID,
          title: 'Fix auth bug',
          status: TaskStatus.IN_PROGRESS,
          assigneeMembershipId: OTHER_DEV_ID,
          submittedForReviewByMembershipId: null,
        }),
      },
      project: {
        findFirst: jest.fn().mockResolvedValue({
          id: PROJECT_ID,
          organizationId: ORG_ID,
          status: ProjectStatus.ACTIVE,
        }),
      },
      projectMembership: {
        findUnique: jest.fn().mockResolvedValue({ id: 'pm-dev', role: MembershipRole.DEVELOPER }),
      },
    };

    const taskSvc = createTaskService({ prisma });
    await expect(
      taskSvc.transitionTaskStatus(workspaceFor(MembershipRole.DEVELOPER, DEV_ID), TASK_ID, {
        status: TaskStatus.IN_REVIEW,
      })
    ).rejects.toMatchObject({ code: BUSINESS_ERROR_CODES.FORBIDDEN, statusCode: 403 });

    // Even if task was reassigned later, original submitter cannot approve their own submission
    prisma.task.findFirst.mockResolvedValueOnce({
      id: TASK_ID,
      organizationId: ORG_ID,
      projectId: PROJECT_ID,
      title: 'Fix auth bug',
      status: TaskStatus.IN_REVIEW,
      assigneeMembershipId: OTHER_DEV_ID,
      submittedForReviewByMembershipId: PM_ID,
    });
    prisma.projectMembership.findUnique.mockResolvedValueOnce({
      id: 'pm-row',
      role: MembershipRole.PROJECT_MANAGER,
    });

    await expect(
      taskSvc.transitionTaskStatus(workspaceFor(MembershipRole.PROJECT_MANAGER, PM_ID), TASK_ID, {
        status: TaskStatus.DONE,
      })
    ).rejects.toMatchObject({ code: BUSINESS_ERROR_CODES.SELF_APPROVAL_FORBIDDEN, statusCode: 403 });
  });

  test('analytics service returns clean empty structures when project has zero tasks and blocks DEVELOPER', async () => {
    const prisma = {
      project: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const svc = createAnalyticsService({ prisma, nowFn: () => new Date('2026-12-06T12:00:00.000Z') });

    const res = await svc.getAnalytics(workspaceFor(MembershipRole.OWNER, PM_ID));
    expect(res.scope.authorizedProjectCount).toBe(0);
    expect(res.scope.totalTasks).toBe(0);
    expect(res.projectCompletion).toEqual([]);
    expect(res.overdueSummary).toEqual({ overdueCount: 0, activeTotal: 0, onTrackCount: 0 });
    expect(res.completionTrend).toHaveLength(14);

    await expect(
      svc.getAnalytics(workspaceFor(MembershipRole.DEVELOPER, DEV_ID))
    ).rejects.toMatchObject({ code: BUSINESS_ERROR_CODES.FORBIDDEN, statusCode: 403 });
  });

  test('project service blocks assigning a project role higher than member org role and rejects edits to archived projects', async () => {
    const prisma = {
      project: {
        findFirst: jest.fn().mockResolvedValue({
          id: PROJECT_ID,
          organizationId: ORG_ID,
          name: 'Core',
          code: 'CORE',
          status: ProjectStatus.ACTIVE,
        }),
      },
      projectMembership: {
        findUnique: jest.fn().mockResolvedValue({ id: 'pm-row', role: MembershipRole.PROJECT_MANAGER }),
      },
      membership: {
        findFirst: jest.fn().mockResolvedValue({
          id: DEV_ID,
          role: MembershipRole.DEVELOPER,
          status: MembershipStatus.ACTIVE,
          user: { id: 'u-dev', fullName: 'Dev User', email: 'dev@opsflow.example' },
        }),
      },
    };

    const projSvc = createProjectService({ prisma });
    await expect(
      projSvc.assignProjectMember(workspaceFor(MembershipRole.OWNER, PM_ID), PROJECT_ID, {
        membershipId: DEV_ID,
        role: MembershipRole.PROJECT_MANAGER,
      })
    ).rejects.toMatchObject({ code: BUSINESS_ERROR_CODES.FORBIDDEN, statusCode: 403 });

    // Archived project cannot be updated
    prisma.project.findFirst.mockResolvedValueOnce({
      id: PROJECT_ID,
      organizationId: ORG_ID,
      name: 'Core',
      code: 'CORE',
      status: ProjectStatus.ARCHIVED,
    });
    await expect(
      projSvc.updateProject(workspaceFor(MembershipRole.OWNER, PM_ID), PROJECT_ID, {
        name: 'Updated Name',
      })
    ).rejects.toMatchObject({ code: BUSINESS_ERROR_CODES.INVALID_STATE_TRANSITION, statusCode: 409 });
  });

  test('task transition re-reads fresh locked state inside transaction to prevent review bypass', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: TASK_ID }]),
      task: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({
            id: TASK_ID,
            organizationId: ORG_ID,
            projectId: PROJECT_ID,
            title: 'Task',
            status: TaskStatus.IN_PROGRESS,
            assigneeMembershipId: OTHER_DEV_ID,
            submittedForReviewByMembershipId: null,
          }),
        update: jest.fn(),
      },
      project: {
        findFirst: jest.fn().mockResolvedValue({
          id: PROJECT_ID,
          organizationId: ORG_ID,
          status: ProjectStatus.ACTIVE,
        }),
      },
      projectMembership: {
        findUnique: jest.fn().mockResolvedValue({ id: 'pm-row', role: MembershipRole.PROJECT_MANAGER }),
      },
    };

    const prisma = {
      $transaction: jest.fn(async (cb) => cb(tx)),
    };
    const taskSvc = createTaskService({ prisma });

    // Even inside transaction, IN_PROGRESS -> DONE (skipping IN_REVIEW) fails closed before any update
    await expect(
      taskSvc.transitionTaskStatus(workspaceFor(MembershipRole.PROJECT_MANAGER, PM_ID), TASK_ID, {
        status: TaskStatus.DONE,
      })
    ).rejects.toMatchObject({ code: BUSINESS_ERROR_CODES.INVALID_STATE_TRANSITION, statusCode: 409 });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.task.update).not.toHaveBeenCalled();
  });

  test('task service prevents developers from creating, reassigning, or returning tasks from IN_REVIEW', async () => {
    const prisma = {
      project: {
        findFirst: jest.fn().mockResolvedValue({
          id: PROJECT_ID,
          organizationId: ORG_ID,
          status: ProjectStatus.ACTIVE,
        }),
      },
      projectMembership: {
        findUnique: jest.fn().mockResolvedValue({ id: 'dev-pm', role: MembershipRole.DEVELOPER }),
      },
      task: {
        findFirst: jest.fn().mockResolvedValue({
          id: TASK_ID,
          organizationId: ORG_ID,
          projectId: PROJECT_ID,
          status: TaskStatus.IN_REVIEW,
          assigneeMembershipId: DEV_ID,
          submittedForReviewByMembershipId: DEV_ID,
        }),
      },
      $transaction: jest.fn(async (cb) => cb(prisma)),
    };

    const taskSvc = createTaskService({ prisma });
    await expect(
      taskSvc.createTask(workspaceFor(MembershipRole.DEVELOPER, DEV_ID), PROJECT_ID, {
        title: 'Unauthorized Task',
      })
    ).rejects.toMatchObject({ code: BUSINESS_ERROR_CODES.FORBIDDEN, statusCode: 403 });

    await expect(
      taskSvc.updateTask(workspaceFor(MembershipRole.DEVELOPER, DEV_ID), TASK_ID, {
        assigneeMembershipId: OTHER_DEV_ID,
      })
    ).rejects.toMatchObject({ code: BUSINESS_ERROR_CODES.FORBIDDEN, statusCode: 403 });

    await expect(
      taskSvc.transitionTaskStatus(workspaceFor(MembershipRole.DEVELOPER, DEV_ID), TASK_ID, {
        status: TaskStatus.IN_PROGRESS,
      })
    ).rejects.toMatchObject({ code: BUSINESS_ERROR_CODES.FORBIDDEN, statusCode: 403 });
  });
});
