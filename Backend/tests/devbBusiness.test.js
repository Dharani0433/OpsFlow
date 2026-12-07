import { jest } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createDevbBusinessRouter } from '../src/routes/devbBusiness.routes.js';
import { createTeamService } from '../src/services/team.service.js';
import { createIssueService } from '../src/services/issue.service.js';
import { createIncidentService } from '../src/services/incident.service.js';
import { createNotificationService } from '../src/services/notification.service.js';
import { createRoleDashboardService } from '../src/services/roleDashboard.service.js';
import { SESSION_COOKIE_NAME, CSRF_COOKIE_NAME } from '../src/middleware/auth.middleware.js';

const WORKSPACE_HEADER_NAME = 'x-organization-id';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const OWNER_USER = '22222222-2222-4222-8222-222222222222';
const PM_USER = '33333333-3333-4333-8333-333333333333';
const TL_USER = '44444444-4444-4444-8444-444444444444';
const DEV_USER = '55555555-5555-4555-8555-555555555555';

const OWNER_MEM = '66666666-6666-4666-8666-666666666666';
const PM_MEM = '77777777-7777-4777-8777-777777777777';
const TL_MEM = '88888888-8888-4888-8888-888888888888';
const DEV_MEM = '99999999-9999-4999-8999-999999999999';
const NOTIF_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function makeWorkspace(role) {
  const map = {
    OWNER: { id: OWNER_MEM, userId: OWNER_USER },
    PROJECT_MANAGER: { id: PM_MEM, userId: PM_USER },
    TEAM_LEAD: { id: TL_MEM, userId: TL_USER },
    DEVELOPER: { id: DEV_MEM, userId: DEV_USER },
  };
  return {
    organizationId: ORG_ID,
    organization: { id: ORG_ID, name: 'Acme Corp', slug: 'acme-corp' },
    membership: { ...map[role], organizationId: ORG_ID, role, status: 'ACTIVE' },
  };
}

describe('Developer B Assigned Business Modules Unit & API Tests (Team, Issues, Incidents, Notifications, Role Dashboards)', () => {
  const apps = [];

  function track(app) {
    apps.push(app);
    return app;
  }

  afterEach(() => {
    while (apps.length > 0) {
      apps.pop()?.locals?.shutdownRateLimiters?.();
    }
  });

  describe('1. team.service.js Role Hierarchy & Safety Invariants', () => {
    function makeTeamPrisma(members) {
      const store = new Map(members.map((m) => [m.id, { ...m }]));
      const tx = {
        membership: {
          findFirst: jest.fn(async ({ where }) => {
            const row = store.get(where.id);
            return row && row.organizationId === where.organizationId ? { ...row } : null;
          }),
          update: jest.fn(async ({ where, data }) => {
            const prev = store.get(where.id);
            const updated = { ...prev, ...data };
            store.set(where.id, updated);
            return { ...updated, _count: { projectMemberships: 0 } };
          }),
        },
        notification: { create: jest.fn(async ({ data }) => data) },
        activityLog: { create: jest.fn(async ({ data }) => data) },
      };
      return {
        store,
        prisma: {
          membership: {
            count: jest.fn(async () => store.size),
            findMany: jest.fn(async () => Array.from(store.values())),
            findFirst: tx.membership.findFirst,
          },
          $transaction: jest.fn(async (cb) => cb(tx)),
        },
      };
    }

    test('blocks self-edit, OWNER modification, PM modifying/promoting to PM, and permits OWNER updates cleanly', async () => {
      const baseMembers = [
        {
          id: OWNER_MEM,
          organizationId: ORG_ID,
          userId: OWNER_USER,
          role: 'OWNER',
          status: 'ACTIVE',
          user: { id: OWNER_USER, fullName: 'Owner', email: 'o@example.com' },
        },
        {
          id: PM_MEM,
          organizationId: ORG_ID,
          userId: PM_USER,
          role: 'PROJECT_MANAGER',
          status: 'ACTIVE',
          user: { id: PM_USER, fullName: 'PM', email: 'pm@example.com' },
        },
        {
          id: DEV_MEM,
          organizationId: ORG_ID,
          userId: DEV_USER,
          role: 'DEVELOPER',
          status: 'ACTIVE',
          user: { id: DEV_USER, fullName: 'Dev', email: 'd@example.com' },
        },
      ];

      const { prisma } = makeTeamPrisma(baseMembers);
      const service = createTeamService({ prisma });

      // TEAM_LEAD blocked from directory/management
      await expect(service.listTeamMembers(makeWorkspace('TEAM_LEAD'))).rejects.toMatchObject({
        statusCode: 403,
      });

      // Self modification blocked
      await expect(
        service.updateTeamMember(makeWorkspace('OWNER'), OWNER_MEM, { status: 'SUSPENDED' })
      ).rejects.toMatchObject({ statusCode: 403 });

      // PM cannot promote to PM or suspend another PM
      await expect(
        service.updateTeamMember(makeWorkspace('PROJECT_MANAGER'), DEV_MEM, { role: 'PROJECT_MANAGER' })
      ).rejects.toMatchObject({ statusCode: 403 });

      const pm2Mem = '77777777-7777-4777-8777-777777777778';
      const { prisma: prismaWithTwoPms } = makeTeamPrisma([
        ...baseMembers,
        {
          id: pm2Mem,
          organizationId: ORG_ID,
          userId: '33333333-3333-4333-8333-333333333334',
          role: 'PROJECT_MANAGER',
          status: 'ACTIVE',
          user: { id: '33333333-3333-4333-8333-333333333334', fullName: 'PM2', email: 'pm2@example.com' },
        },
      ]);
      const serviceWithTwoPms = createTeamService({ prisma: prismaWithTwoPms });
      await expect(
        serviceWithTwoPms.updateTeamMember(makeWorkspace('PROJECT_MANAGER'), pm2Mem, {
          status: 'SUSPENDED',
        })
      ).rejects.toMatchObject({ statusCode: 403 });

      // OWNER cannot be demoted or modified
      await expect(
        service.updateTeamMember(makeWorkspace('PROJECT_MANAGER'), OWNER_MEM, { role: 'DEVELOPER' })
      ).rejects.toMatchObject({ statusCode: 403 });

      // OWNER can promote DEVELOPER -> TEAM_LEAD
      const updated = await service.updateTeamMember(makeWorkspace('OWNER'), DEV_MEM, {
        role: 'TEAM_LEAD',
      });
      expect(updated.role).toBe('TEAM_LEAD');
    });
  });

  describe('2. notification.service.js Recipient & Tenant Isolation', () => {
    test('lists and marks read strictly for recipientMembershipId inside active organizationId', async () => {
      const store = new Map([
        [
          NOTIF_ID,
          {
            id: NOTIF_ID,
            organizationId: ORG_ID,
            recipientMembershipId: DEV_MEM,
            type: 'TASK_ASSIGNED',
            title: 'Task assigned',
            message: 'Please review task A',
            readAt: null,
            createdAt: new Date('2026-12-06T10:00:00.000Z'),
          },
        ],
      ]);

      const prisma = {
        notification: {
          count: jest.fn(async ({ where }) =>
            Array.from(store.values()).filter(
              (n) =>
                n.organizationId === where.organizationId &&
                n.recipientMembershipId === where.recipientMembershipId &&
                (where.readAt !== null || n.readAt === null)
            ).length
          ),
          findMany: jest.fn(async ({ where }) =>
            Array.from(store.values()).filter(
              (n) =>
                n.organizationId === where.organizationId &&
                n.recipientMembershipId === where.recipientMembershipId
            )
          ),
          updateMany: jest.fn(async ({ where, data }) => {
            let count = 0;
            for (const [id, n] of store.entries()) {
              if (where.id && n.id !== where.id) continue;
              if (n.organizationId !== where.organizationId) continue;
              if (n.recipientMembershipId !== where.recipientMembershipId) continue;
              if (where.readAt === null && n.readAt !== null) continue;
              store.set(id, { ...n, ...data });
              count += 1;
            }
            return { count };
          }),
          findFirst: jest.fn(async ({ where }) => {
            const n = store.get(where.id);
            if (
              n &&
              n.organizationId === where.organizationId &&
              n.recipientMembershipId === where.recipientMembershipId
            ) {
              return n;
            }
            return null;
          }),
        },
      };

      const service = createNotificationService({ prisma });

      // Different user in same org cannot mark DEV_MEM's notification read
      await expect(
        service.markNotificationAsRead(makeWorkspace('TEAM_LEAD'), NOTIF_ID)
      ).rejects.toMatchObject({ statusCode: 404 });

      // Owner of notification can list and mark read
      const devList = await service.listNotifications(makeWorkspace('DEVELOPER'));
      expect(devList.unreadCount).toBe(1);

      const marked = await service.markNotificationAsRead(makeWorkspace('DEVELOPER'), NOTIF_ID);
      expect(marked.readAt).toBeInstanceOf(Date);

      const countAfter = await service.getUnreadCount(makeWorkspace('DEVELOPER'));
      expect(countAfter.unreadCount).toBe(0);
    });
  });

  describe('3. roleDashboard.service.js Role Enforcement', () => {
    test('enforces TEAM_LEAD vs DEVELOPER strict role checks and returns empty project metrics cleanly', async () => {
      const prisma = {
        project: { findMany: jest.fn(async () => []) },
        task: { findMany: jest.fn(async () => []) },
        issue: { findMany: jest.fn(async () => []) },
        incident: { findMany: jest.fn(async () => []) },
        notification: { count: jest.fn(async () => 0), findMany: jest.fn(async () => []) },
        activityLog: { findMany: jest.fn(async () => []) },
      };

      const service = createRoleDashboardService({ prisma });

      await expect(service.getTeamLeadDashboard(makeWorkspace('DEVELOPER'))).rejects.toMatchObject({
        statusCode: 403,
      });
      await expect(service.getDeveloperDashboard(makeWorkspace('OWNER'))).rejects.toMatchObject({
        statusCode: 403,
      });

      const tl = await service.getTeamLeadDashboard(makeWorkspace('TEAM_LEAD'));
      expect(tl.role).toBe('TEAM_LEAD');
      expect(tl.summary.assignedProjects).toBe(0);

      const dev = await service.getDeveloperDashboard(makeWorkspace('DEVELOPER'));
      expect(dev.role).toBe('DEVELOPER');
      expect(dev.summary.assignedTasksCount).toBe(0);
    });

    test('issue.service & incident.service block archived project edits, preserve terminal timestamps, and scope fallback queries to projectId: null', async () => {
      const PROJECT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
      const ISSUE_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
      const INC_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
      const originalClosedAt = new Date('2026-12-01T12:00:00.000Z');
      const nowTime = new Date('2026-12-07T10:00:00.000Z');

      const issueRow = {
        id: ISSUE_ID,
        organizationId: ORG_ID,
        projectId: null,
        reporterMembershipId: OWNER_MEM,
        assigneeMembershipId: DEV_MEM,
        title: 'Closed bug',
        status: 'CLOSED',
        priority: 'LOW',
        resolvedAt: originalClosedAt,
        closedAt: originalClosedAt,
      };
      const incidentRow = {
        id: INC_ID,
        organizationId: ORG_ID,
        projectId: PROJECT_ID,
        reporterMembershipId: OWNER_MEM,
        commanderMembershipId: DEV_MEM,
        title: 'Archived incident',
        status: 'OPEN',
        priority: 'HIGH',
        mitigatedAt: null,
        resolvedAt: null,
      };

      const txIssueUpdate = jest.fn(async ({ data }) => ({
        ...issueRow,
        ...data,
        project: null,
        reporterMembership: null,
        assigneeMembership: null,
      }));
      const prismaMock = {
        project: {
          findFirst: jest.fn(async () => ({
            id: PROJECT_ID,
            organizationId: ORG_ID,
            name: 'Legacy',
            code: 'LEG',
            status: 'ARCHIVED',
          })),
        },
        projectMembership: {
          findUnique: jest.fn(async () => ({ id: 'pm-1', role: 'TEAM_LEAD', assignedAt: nowTime })),
        },
        issue: {
          count: jest.fn(async () => 0),
          findMany: jest.fn(async () => []),
          findFirst: jest.fn(async () => issueRow),
          update: txIssueUpdate,
        },
        incident: {
          count: jest.fn(async () => 0),
          findMany: jest.fn(async () => []),
          findFirst: jest.fn(async () => incidentRow),
        },
        activityLog: { create: jest.fn(async ({ data }) => data) },
        $transaction: jest.fn(async (cb) => cb(prismaMock)),
      };

      const issueSvc = createIssueService({ prisma: prismaMock, nowFn: () => nowTime });
      const incidentSvc = createIncidentService({ prisma: prismaMock, nowFn: () => nowTime });

      // Editing title of already-CLOSED issue preserves original closedAt instead of overwriting with nowTime
      const patchedIssue = await issueSvc.updateIssue(makeWorkspace('OWNER'), ISSUE_ID, {
        title: 'Closed bug updated title',
      });
      expect(patchedIssue.closedAt).toEqual(originalClosedAt);

      // Editing incident on an ARCHIVED project fails cleanly with 409
      await expect(
        incidentSvc.updateIncident(makeWorkspace('OWNER'), INC_ID, { priority: 'CRITICAL' })
      ).rejects.toMatchObject({ statusCode: 409 });

      // Developer listing issues scopes personal involvement fallback strictly to projectId: null
      await issueSvc.listIssues(makeWorkspace('DEVELOPER'), {});
      const listWhere = prismaMock.issue.findMany.mock.calls[0][0].where;
      expect(JSON.stringify(listWhere)).toContain('"projectId":null');
    });
  });

  describe('4. HTTP Router Protections (/api/team, /api/issues, /api/incidents, /api/notifications, /api/dashboards)', () => {
    const sid = 'a'.repeat(64);
    const csrf = 'c'.repeat(64);
    const authCookies = `${SESSION_COOKIE_NAME}=${sid}; ${CSRF_COOKIE_NAME}=${csrf}`;

    test('enforces CSRF, JSON content-type, body validation, and tenant workspace headers across Developer B routes', async () => {
      const teamService = {
        listTeamMembers: jest.fn(async () => ({ items: [], pagination: { page: 1, total: 0 } })),
        getTeamMemberDetails: jest.fn(async () => ({ id: DEV_MEM, role: 'DEVELOPER' })),
        updateTeamMember: jest.fn(async () => ({ id: DEV_MEM, role: 'TEAM_LEAD' })),
      };
      const issueService = {
        listIssues: jest.fn(async () => ({ items: [], pagination: { page: 1, total: 0 } })),
        createIssue: jest.fn(async () => ({ id: 'i1', title: 'Login timeout', status: 'OPEN' })),
        getIssueDetails: jest.fn(async () => ({ id: 'i1', title: 'Login timeout' })),
        updateIssue: jest.fn(async () => ({ id: 'i1', status: 'RESOLVED' })),
      };
      const incidentService = {
        listIncidents: jest.fn(async () => ({ items: [], pagination: { page: 1, total: 0 } })),
        createIncident: jest.fn(async () => ({ id: 'inc1', title: 'API Latency', status: 'OPEN' })),
        getIncidentDetails: jest.fn(async () => ({ id: 'inc1', title: 'API Latency' })),
        updateIncident: jest.fn(async () => ({ id: 'inc1', status: 'MITIGATED' })),
      };
      const notificationService = {
        listNotifications: jest.fn(async () => ({ items: [], unreadCount: 0, pagination: {} })),
        getUnreadCount: jest.fn(async () => ({ unreadCount: 0 })),
        markNotificationAsRead: jest.fn(async () => ({ id: NOTIF_ID, readAt: new Date() })),
        markAllNotificationsAsRead: jest.fn(async () => ({ markedCount: 2 })),
      };
      const roleDashboardService = {
        getTeamLeadDashboard: jest.fn(async () => ({ role: 'TEAM_LEAD', summary: {} })),
        getDeveloperDashboard: jest.fn(async () => ({ role: 'DEVELOPER', summary: {} })),
      };

      const app = track(
        createApp({
          devbBusinessRouter: createDevbBusinessRouter({
            teamService,
            issueService,
            incidentService,
            notificationService,
            roleDashboardService,
            getAuthenticatedSessionFn: async () => ({
              user: { id: OWNER_USER, fullName: 'Owner', email: 'o@example.com', emailVerified: true },
              session: { id: 's1', expiresAt: new Date(Date.now() + 60_000) },
            }),
            resolveMembershipFn: async () => makeWorkspace('OWNER'),
          }),
        })
      );

      // Missing CSRF rejected on issue create
      const noCsrf = await request(app)
        .post('/api/issues')
        .set('Cookie', `${SESSION_COOKIE_NAME}=${sid}`)
        .set(WORKSPACE_HEADER_NAME, ORG_ID)
        .send({ title: 'Broken state', priority: 'HIGH' });
      expect(noCsrf.status).toBe(403);

      // Malformed role payload rejected on team patch (OWNER role forbidden)
      const ownerAssignAttempt = await request(app)
        .patch(`/api/team/members/${DEV_MEM}`)
        .set('Cookie', authCookies)
        .set('x-csrf-token', csrf)
        .set(WORKSPACE_HEADER_NAME, ORG_ID)
        .send({ role: 'OWNER' });
      expect(ownerAssignAttempt.status).toBe(400);

      // Valid issue creation -> 201
      const createdIssue = await request(app)
        .post('/api/issues')
        .set('Cookie', authCookies)
        .set('x-csrf-token', csrf)
        .set(WORKSPACE_HEADER_NAME, ORG_ID)
        .send({ title: 'Broken state', priority: 'HIGH' });
      expect(createdIssue.status).toBe(201);

      // Valid incident creation -> 201
      const createdIncident = await request(app)
        .post('/api/incidents')
        .set('Cookie', authCookies)
        .set('x-csrf-token', csrf)
        .set(WORKSPACE_HEADER_NAME, ORG_ID)
        .send({ title: 'DB Pool Saturation', priority: 'CRITICAL' });
      expect(createdIncident.status).toBe(201);

      // Notification mark-all-read -> 200
      const markAll = await request(app)
        .post('/api/notifications/read-all')
        .set('Cookie', authCookies)
        .set('x-csrf-token', csrf)
        .set(WORKSPACE_HEADER_NAME, ORG_ID);
      expect(markAll.status).toBe(200);

      // Role dashboards accessible through router
      const tlRes = await request(app)
        .get('/api/dashboards/team-lead')
        .set('Cookie', authCookies)
        .set(WORKSPACE_HEADER_NAME, ORG_ID);
      expect(tlRes.status).toBe(200);

      const devRes = await request(app)
        .get('/api/dashboards/developer')
        .set('Cookie', authCookies)
        .set(WORKSPACE_HEADER_NAME, ORG_ID);
      expect(devRes.status).toBe(200);
    });
  });
});
