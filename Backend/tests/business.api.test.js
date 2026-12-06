import { jest } from '@jest/globals';
import request from 'supertest';
import { MembershipRole, MembershipStatus } from '@prisma/client';
import { createApp } from '../src/app.js';
import { SESSION_COOKIE_NAME, CSRF_COOKIE_NAME } from '../src/middleware/auth.middleware.js';
import {
  setWorkspaceMembershipResolver,
  getWorkspaceMembershipResolver,
} from '../src/contracts/workspaceAuth.contract.js';
import { createBusinessRouter } from '../src/routes/business.routes.js';
import { BUSINESS_ERROR_CODES, BusinessError } from '../src/utils/businessError.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const ORG_ID = '22222222-2222-4222-8222-222222222222';
const MEMBERSHIP_ID = '33333333-3333-4333-8333-333333333333';
const PROJECT_ID = '44444444-4444-4444-8444-444444444444';
const TASK_ID = '55555555-5555-4555-8555-555555555555';
const SID = 'a'.repeat(64);
const CSRF = 'b'.repeat(64);

function authCookies() {
  return [`${SESSION_COOKIE_NAME}=${SID}; ${CSRF_COOKIE_NAME}=${CSRF}`];
}

function mockAuthSession(role = MembershipRole.OWNER) {
  return jest.fn().mockResolvedValue({
    user: {
      id: USER_ID,
      fullName: 'Alice Owner',
      email: 'alice@opsflow.example',
      emailVerified: true,
      roleIgnoredFromSession: role,
    },
    session: {
      id: '66666666-6666-4666-8666-666666666666',
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
}

describe('OpsFlow Core Business HTTP API & Authorization Unit Tests', () => {
  const apps = [];
  let prevResolver = null;

  beforeEach(() => {
    prevResolver = getWorkspaceMembershipResolver();
    setWorkspaceMembershipResolver(null);
  });

  afterEach(() => {
    setWorkspaceMembershipResolver(prevResolver);
    while (apps.length > 0) {
      apps.pop()?.locals?.shutdownRateLimiters?.();
    }
  });

  function track(app) {
    apps.push(app);
    return app;
  }

  test('production routes fail closed (503 WORKSPACE_AUTH_NOT_CONFIGURED) when Developer B workspace resolver is not connected', async () => {
    const app = track(
      createApp({
        getAuthenticatedSessionFn: mockAuthSession(),
      })
    );

    const res = await request(app)
      .get('/api/projects')
      .set('Cookie', authCookies())
      .set('X-Organization-Id', ORG_ID)
      .expect(503);

    expect(res.body.code).toBe('WORKSPACE_AUTH_NOT_CONFIGURED');
  });

  test('enforces authentication (401), CSRF on mutations (403), and client role spoofing rejection', async () => {
    const projectService = {
      listProjects: jest.fn().mockResolvedValue({ items: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } }),
      createProject: jest.fn(),
    };
    const dashboardService = {
      getDashboardOverview: jest.fn().mockRejectedValue(
        new BusinessError(BUSINESS_ERROR_CODES.FORBIDDEN, 'Forbidden', 403)
      ),
    };

    const resolveMembershipFn = jest.fn().mockResolvedValue({
      organization: { id: ORG_ID, name: 'Acme', slug: 'acme' },
      membership: {
        id: MEMBERSHIP_ID,
        userId: USER_ID,
        organizationId: ORG_ID,
        role: MembershipRole.DEVELOPER,
        status: MembershipStatus.ACTIVE,
      },
    });

    const app = track(
      createApp({
        businessRouter: createBusinessRouter({
          getAuthenticatedSessionFn: mockAuthSession(MembershipRole.DEVELOPER),
          resolveMembershipFn,
          projectService,
          dashboardService,
        }),
      })
    );

    // 1. Missing session cookie -> 401
    await request(app).get('/api/projects').set('X-Organization-Id', ORG_ID).expect(401);

    // 2. Mutation without CSRF -> 403 CSRF_VALIDATION_FAILED before hitting projectService
    const noCsrf = await request(app)
      .post('/api/projects')
      .set('Cookie', authCookies())
      .set('X-Organization-Id', ORG_ID)
      .send({ name: 'Platform', code: 'PLAT' })
      .expect(403);
    expect(noCsrf.body.code).toBe('CSRF_VALIDATION_FAILED');
    expect(projectService.createProject).not.toHaveBeenCalled();

    // 3. Spoofed role field in request body rejected strictly by Zod/validation policy
    const spoofed = await request(app)
      .post('/api/projects')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', authCookies())
      .set('X-Organization-Id', ORG_ID)
      .set('X-CSRF-Token', CSRF)
      .send({ name: 'Platform', code: 'PLAT', role: 'OWNER' })
      .expect(400);
    expect(spoofed.body.code).toBe('VALIDATION_ERROR');
    expect(projectService.createProject).not.toHaveBeenCalled();

    // 4. Developer blocked from Owner/PM dashboard even with forged headers
    await request(app)
      .get('/api/dashboards/overview')
      .set('Cookie', authCookies())
      .set('X-Organization-Id', ORG_ID)
      .set('X-User-Role', 'OWNER')
      .expect(403);
  });

  test('project, task, comment, dashboard, and analytics routes validate payloads and return sanitized envelopes', async () => {
    const projectService = {
      listProjects: jest.fn().mockResolvedValue({
        items: [{ id: PROJECT_ID, name: 'Core API', code: 'CORE' }],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
      }),
      createProject: jest.fn().mockResolvedValue({ id: PROJECT_ID, name: 'Core API', code: 'CORE' }),
      getProjectDetails: jest.fn(),
      updateProject: jest.fn(),
      archiveProject: jest.fn(),
      assignProjectMember: jest.fn(),
      removeProjectMember: jest.fn(),
      listEligibleWorkspaceMembers: jest.fn(),
    };
    const taskService = {
      createTask: jest.fn().mockResolvedValue({ id: TASK_ID, title: 'Build API', status: 'TODO' }),
      transitionTaskStatus: jest.fn().mockResolvedValue({ id: TASK_ID, status: 'IN_PROGRESS' }),
      addTaskComment: jest.fn().mockResolvedValue({ id: '777', body: 'Reviewed cleanly' }),
      listTasks: jest.fn(),
      getTaskDetails: jest.fn(),
      updateTask: jest.fn(),
    };
    const dashboardService = {
      getDashboardOverview: jest.fn().mockResolvedValue({ role: MembershipRole.OWNER, summary: { totalProjects: 1 } }),
    };
    const analyticsService = {
      getAnalytics: jest.fn().mockResolvedValue({ scope: { totalTasks: 1 } }),
    };

    const resolveMembershipFn = jest.fn().mockResolvedValue({
      organization: { id: ORG_ID, name: 'Acme', slug: 'acme' },
      membership: {
        id: MEMBERSHIP_ID,
        userId: USER_ID,
        organizationId: ORG_ID,
        role: MembershipRole.OWNER,
        status: MembershipStatus.ACTIVE,
      },
    });

    const app = track(
      createApp({
        businessRouter: createBusinessRouter({
          getAuthenticatedSessionFn: mockAuthSession(MembershipRole.OWNER),
          resolveMembershipFn,
          projectService,
          taskService,
          dashboardService,
          analyticsService,
        }),
      })
    );

    const createProj = await request(app)
      .post('/api/projects')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', authCookies())
      .set('X-Organization-Id', ORG_ID)
      .set('X-CSRF-Token', CSRF)
      .send({ name: 'Core API', code: 'core' })
      .expect(201);
    expect(createProj.body.data.code).toBe('CORE');
    expect(projectService.createProject).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: ORG_ID }),
      expect.objectContaining({ name: 'Core API', code: 'CORE' })
    );

    const createTaskRes = await request(app)
      .post(`/api/projects/${PROJECT_ID}/tasks`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', authCookies())
      .set('X-Organization-Id', ORG_ID)
      .set('X-CSRF-Token', CSRF)
      .send({ title: '  Implement endpoints  ', priority: 'HIGH' })
      .expect(201);
    expect(createTaskRes.body.success).toBe(true);

    const transitionRes = await request(app)
      .post(`/api/tasks/${TASK_ID}/transition`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', authCookies())
      .set('X-Organization-Id', ORG_ID)
      .set('X-CSRF-Token', CSRF)
      .send({ status: 'IN_PROGRESS' })
      .expect(200);
    expect(transitionRes.body.data.status).toBe('IN_PROGRESS');

    const commentRes = await request(app)
      .post(`/api/tasks/${TASK_ID}/comments`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', authCookies())
      .set('X-Organization-Id', ORG_ID)
      .set('X-CSRF-Token', CSRF)
      .send({ body: '  Looks good  ' })
      .expect(201);
    expect(commentRes.body.data.body).toBe('Reviewed cleanly');

    const dashRes = await request(app)
      .get('/api/dashboards/overview')
      .set('Cookie', authCookies())
      .set('X-Organization-Id', ORG_ID)
      .expect(200);
    expect(dashRes.body.data.summary.totalProjects).toBe(1);

    const analyticsRes = await request(app)
      .get('/api/analytics')
      .set('Cookie', authCookies())
      .set('X-Organization-Id', ORG_ID)
      .expect(200);
    expect(analyticsRes.body.data.scope.totalTasks).toBe(1);
  });

  test('rejects suspended memberships, mismatched org headers, malformed organization headers, and missing CSRF across all business mutations', async () => {
    const projectService = {
      listProjects: jest.fn(),
      updateProject: jest.fn(),
      archiveProject: jest.fn(),
      assignProjectMember: jest.fn(),
      removeProjectMember: jest.fn(),
    };
    const taskService = {
      updateTask: jest.fn(),
      transitionTaskStatus: jest.fn(),
      addTaskComment: jest.fn(),
    };

    const resolveMembershipFn = jest.fn().mockImplementation(async ({ organizationId }) => {
      if (organizationId === ORG_ID) {
        return {
          organization: { id: ORG_ID, name: 'Acme', slug: 'acme' },
          membership: {
            id: MEMBERSHIP_ID,
            userId: USER_ID,
            organizationId: ORG_ID,
            role: MembershipRole.OWNER,
            status: MembershipStatus.SUSPENDED,
          },
        };
      }
      // Mismatched tenant returned from resolver
      return {
        organization: { id: ORG_ID, name: 'Acme', slug: 'acme' },
        membership: {
          id: MEMBERSHIP_ID,
          userId: USER_ID,
          organizationId: ORG_ID,
          role: MembershipRole.OWNER,
          status: MembershipStatus.ACTIVE,
        },
      };
    });

    const app = track(
      createApp({
        businessRouter: createBusinessRouter({
          getAuthenticatedSessionFn: mockAuthSession(MembershipRole.OWNER),
          resolveMembershipFn,
          projectService,
          taskService,
        }),
      })
    );

    // 1. Suspended membership rejected cleanly
    const susp = await request(app)
      .get('/api/projects')
      .set('Cookie', authCookies())
      .set('X-Organization-Id', ORG_ID)
      .expect(403);
    expect(susp.body.code).toBe('FORBIDDEN');

    // 2. Comma-concatenated or non-UUID X-Organization-Id rejected cleanly before resolver
    resolveMembershipFn.mockClear();
    await request(app)
      .get('/api/projects')
      .set('Cookie', authCookies())
      .set('X-Organization-Id', `${ORG_ID}, ${ORG_ID}`)
      .expect(403);
    expect(resolveMembershipFn).not.toHaveBeenCalled();

    // 3. Cross-tenant membership forgery rejected when resolver membership.organizationId !== requested org
    const otherOrgId = '99999999-9999-4999-8999-999999999999';
    await request(app)
      .get('/api/projects')
      .set('Cookie', authCookies())
      .set('X-Organization-Id', otherOrgId)
      .expect(403);

    // 4. Every mutation endpoint rejects missing CSRF before touching services
    await request(app)
      .patch(`/api/projects/${PROJECT_ID}`)
      .set('Cookie', authCookies())
      .set('X-Organization-Id', ORG_ID)
      .send({ name: 'New Name' })
      .expect(403);
    await request(app)
      .post(`/api/projects/${PROJECT_ID}/archive`)
      .set('Cookie', authCookies())
      .set('X-Organization-Id', ORG_ID)
      .expect(403);
    await request(app)
      .delete(`/api/projects/${PROJECT_ID}/members/${MEMBERSHIP_ID}`)
      .set('Cookie', authCookies())
      .set('X-Organization-Id', ORG_ID)
      .expect(403);
    await request(app)
      .patch(`/api/tasks/${TASK_ID}`)
      .set('Cookie', authCookies())
      .set('X-Organization-Id', ORG_ID)
      .send({ title: 'Edited' })
      .expect(403);
    await request(app)
      .post(`/api/tasks/${TASK_ID}/transition`)
      .set('Cookie', authCookies())
      .set('X-Organization-Id', ORG_ID)
      .send({ status: 'IN_PROGRESS' })
      .expect(403);
    await request(app)
      .post(`/api/tasks/${TASK_ID}/comments`)
      .set('Cookie', authCookies())
      .set('X-Organization-Id', ORG_ID)
      .send({ body: 'hi' })
      .expect(403);

    expect(projectService.updateProject).not.toHaveBeenCalled();
    expect(projectService.archiveProject).not.toHaveBeenCalled();
    expect(projectService.removeProjectMember).not.toHaveBeenCalled();
    expect(taskService.updateTask).not.toHaveBeenCalled();
    expect(taskService.transitionTaskStatus).not.toHaveBeenCalled();
    expect(taskService.addTaskComment).not.toHaveBeenCalled();
  });
});
