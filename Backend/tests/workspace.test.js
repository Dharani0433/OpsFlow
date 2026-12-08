import { jest } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createWorkspaceRouter } from '../src/routes/workspace.routes.js';
import { createWorkspaceService } from '../src/services/workspace.service.js';
import { BUSINESS_ERROR_CODES, BusinessError } from '../src/utils/businessError.js';
import { SESSION_COOKIE_NAME, CSRF_COOKIE_NAME } from '../src/middleware/auth.middleware.js';

const WORKSPACE_HEADER_NAME = 'x-organization-id';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const ORG_1 = '22222222-2222-4222-8222-222222222222';
const ORG_2 = '33333333-3333-4333-8333-333333333333';
const MEM_1 = '44444444-4444-4444-8444-444444444444';
const MEM_2 = '55555555-5555-4555-8555-555555555555';

const AUTH_USER = {
  id: USER_ID,
  fullName: 'Alice Developer',
  email: 'alice@example.com',
  emailVerified: true,
};

function makeAuthResolver(user = AUTH_USER) {
  return jest.fn(async () => ({
    user,
    session: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', expiresAt: new Date(Date.now() + 60_000) },
  }));
}

function makeWorkspaceMembership(orgId = ORG_1, role = 'TEAM_LEAD', status = 'ACTIVE') {
  return {
    organizationId: orgId,
    organization: {
      id: orgId,
      name: orgId === ORG_1 ? 'Acme Corp' : 'Beta Labs',
      slug: orgId === ORG_1 ? 'acme-corp' : 'beta-labs',
    },
    membership: {
      id: orgId === ORG_1 ? MEM_1 : MEM_2,
      userId: USER_ID,
      organizationId: orgId,
      role,
      status,
      joinedAt: new Date('2026-12-01T10:00:00.000Z'),
    },
  };
}

function createWorkspacePrismaDouble(memberships = []) {
  return {
    membership: {
      findMany: jest.fn(async ({ where }) =>
        memberships
          .filter((m) => m.userId === where.userId && (!where.status || m.status === where.status))
          .map((m) => ({ ...m }))
      ),
      findUnique: jest.fn(async ({ where }) => {
        const key = where.userId_organizationId;
        if (!key) return null;
        return (
          memberships.find(
            (m) => m.userId === key.userId && m.organizationId === key.organizationId
          ) || null
        );
      }),
    },
  };
}

describe('B9 Workspace Authorization & Selection Service + API Tests', () => {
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

  describe('1. workspace.service.js Unit Tests', () => {
    test('resolveWorkspaceMembership resolves active membership and organization cleanly', async () => {
      const prisma = createWorkspacePrismaDouble([
        {
          id: MEM_1,
          userId: USER_ID,
          organizationId: ORG_1,
          role: 'PROJECT_MANAGER',
          status: 'ACTIVE',
          joinedAt: new Date('2026-12-01T00:00:00.000Z'),
          organization: { id: ORG_1, name: 'Acme Corp', slug: 'acme-corp' },
        },
      ]);

      const service = createWorkspaceService({ prisma });
      const resolved = await service.resolveWorkspaceMembership({
        userId: USER_ID,
        organizationId: ORG_1,
      });

      expect(resolved).toEqual({
        organization: { id: ORG_1, name: 'Acme Corp', slug: 'acme-corp' },
        membership: {
          id: MEM_1,
          userId: USER_ID,
          organizationId: ORG_1,
          role: 'PROJECT_MANAGER',
          status: 'ACTIVE',
        },
      });
    });

    test('resolveWorkspaceMembership returns null for missing, non-member, suspended, and malformed UUIDs (fail-closed)', async () => {
      const prisma = createWorkspacePrismaDouble([
        {
          id: MEM_1,
          userId: USER_ID,
          organizationId: ORG_1,
          role: 'DEVELOPER',
          status: 'SUSPENDED',
          joinedAt: new Date('2026-12-01T00:00:00.000Z'),
          organization: { id: ORG_1, name: 'Acme Corp', slug: 'acme-corp' },
        },
      ]);

      const service = createWorkspaceService({ prisma });

      // Suspended membership
      expect(
        await service.resolveWorkspaceMembership({ userId: USER_ID, organizationId: ORG_1 })
      ).toBeNull();

      // Non-member org
      expect(
        await service.resolveWorkspaceMembership({ userId: USER_ID, organizationId: ORG_2 })
      ).toBeNull();

      // Malformed organizationId
      expect(
        await service.resolveWorkspaceMembership({ userId: USER_ID, organizationId: 'not-a-uuid' })
      ).toBeNull();

      // Unauthenticated userId
      expect(
        await service.resolveWorkspaceMembership({ userId: null, organizationId: ORG_1 })
      ).toBeNull();
    });

    test('resolveWorkspaceMembership propagates database failures cleanly without swallowing errors', async () => {
      const prisma = {
        membership: {
          findUnique: jest.fn(async () => {
            throw new Error('DB connection failed');
          }),
        },
      };
      const service = createWorkspaceService({ prisma });

      await expect(
        service.resolveWorkspaceMembership({ userId: USER_ID, organizationId: ORG_1 })
      ).rejects.toThrow('DB connection failed');
    });

    test('listUserWorkspaces returns zero, one, or multiple active workspaces only', async () => {
      const emptyService = createWorkspaceService({
        prisma: createWorkspacePrismaDouble([]),
      });
      expect(await emptyService.listUserWorkspaces(USER_ID)).toEqual([]);

      const multiService = createWorkspaceService({
        prisma: createWorkspacePrismaDouble([
          {
            id: MEM_1,
            userId: USER_ID,
            organizationId: ORG_1,
            role: 'OWNER',
            status: 'ACTIVE',
            joinedAt: new Date('2026-12-01T00:00:00.000Z'),
            organization: { id: ORG_1, name: 'Acme Corp', slug: 'acme-corp' },
          },
          {
            id: MEM_2,
            userId: USER_ID,
            organizationId: ORG_2,
            role: 'DEVELOPER',
            status: 'ACTIVE',
            joinedAt: new Date('2026-12-02T00:00:00.000Z'),
            organization: { id: ORG_2, name: 'Beta Labs', slug: 'beta-labs' },
          },
          {
            id: '66666666-6666-4666-8666-666666666666',
            userId: USER_ID,
            organizationId: '77777777-7777-4777-8777-777777777777',
            role: 'TEAM_LEAD',
            status: 'SUSPENDED',
            joinedAt: new Date('2026-12-03T00:00:00.000Z'),
            organization: {
              id: '77777777-7777-4777-8777-777777777777',
              name: 'Suspended Org',
              slug: 'suspended',
            },
          },
        ]),
      });

      const list = await multiService.listUserWorkspaces(USER_ID);
      expect(list).toHaveLength(2);
      expect(list.map((w) => w.organization.id)).toEqual([ORG_1, ORG_2]);
    });
  });

  describe('2. Workspace HTTP Routes (/api/workspaces*)', () => {
    const sid = 'a'.repeat(64);
    const csrf = 'c'.repeat(64);

    function authCookies() {
      return `${SESSION_COOKIE_NAME}=${sid}; ${CSRF_COOKIE_NAME}=${csrf}`;
    }

    test('GET /api/workspaces returns 401 when unauthenticated and lists workspaces when authenticated', async () => {
      const app = track(
        createApp({
          workspaceRouter: createWorkspaceRouter({
            getAuthenticatedSessionFn: makeAuthResolver(),
            listUserWorkspacesFn: jest.fn(async () => [
              {
                organization: { id: ORG_1, name: 'Acme Corp', slug: 'acme-corp' },
                membership: { id: MEM_1, role: 'OWNER', status: 'ACTIVE', joinedAt: new Date() },
              },
            ]),
          }),
        })
      );

      const unauth = await request(app).get('/api/workspaces');
      expect(unauth.status).toBe(401);

      const authed = await request(app).get('/api/workspaces').set('Cookie', authCookies());
      expect(authed.status).toBe(200);
      expect(authed.body.success).toBe(true);
      expect(authed.body.data.workspaces).toHaveLength(1);
    });

    test('GET /api/workspaces/current validates header and enforces workspace membership resolver', async () => {
      const resolveMembershipFn = jest.fn(async ({ organizationId }) => {
        if (organizationId === ORG_1) return makeWorkspaceMembership(ORG_1, 'TEAM_LEAD');
        return null;
      });

      const app = track(
        createApp({
          workspaceRouter: createWorkspaceRouter({
            getAuthenticatedSessionFn: makeAuthResolver(),
            resolveMembershipFn,
          }),
        })
      );

      const missingHeader = await request(app)
        .get('/api/workspaces/current')
        .set('Cookie', authCookies());
      expect(missingHeader.status).toBe(403);

      const forbidden = await request(app)
        .get('/api/workspaces/current')
        .set('Cookie', authCookies())
        .set(WORKSPACE_HEADER_NAME, ORG_2);
      expect(forbidden.status).toBe(403);

      const ok = await request(app)
        .get('/api/workspaces/current')
        .set('Cookie', authCookies())
        .set(WORKSPACE_HEADER_NAME, ORG_1);
      expect(ok.status).toBe(200);
      expect(ok.body.data.organization.id).toBe(ORG_1);
      expect(ok.body.data.membership.role).toBe('TEAM_LEAD');
    });

    test('POST /api/workspaces/select enforces CSRF, JSON content-type, strict UUID schema, and returns authorized workspace', async () => {
      const selectWorkspaceFn = jest.fn(async (userId, organizationId) =>
        makeWorkspaceMembership(organizationId, 'DEVELOPER')
      );

      const app = track(
        createApp({
          workspaceRouter: createWorkspaceRouter({
            getAuthenticatedSessionFn: makeAuthResolver(),
            selectWorkspaceFn,
          }),
        })
      );

      // Missing CSRF token
      const noCsrf = await request(app)
        .post('/api/workspaces/select')
        .set('Cookie', `${SESSION_COOKIE_NAME}=${sid}`)
        .send({ organizationId: ORG_1 });
      expect(noCsrf.status).toBe(403);

      // Non-JSON Content-Type
      const badContentType = await request(app)
        .post('/api/workspaces/select')
        .set('Cookie', authCookies())
        .set('x-csrf-token', csrf)
        .set('Content-Type', 'text/plain')
        .send('organizationId=123');
      expect(badContentType.status).toBe(415);

      // Extra client field rejected
      const extraField = await request(app)
        .post('/api/workspaces/select')
        .set('Cookie', authCookies())
        .set('x-csrf-token', csrf)
        .send({ organizationId: ORG_1, role: 'OWNER' });
      expect(extraField.status).toBe(400);

      // Valid selection
      const valid = await request(app)
        .post('/api/workspaces/select')
        .set('Cookie', authCookies())
        .set('x-csrf-token', csrf)
        .send({ organizationId: ORG_1 });
      expect(valid.status).toBe(200);
      expect(valid.body.success).toBe(true);
      expect(valid.body.data.organization.id).toBe(ORG_1);
      expect(valid.body.data.membership.role).toBe('DEVELOPER');
    });
  });
});
