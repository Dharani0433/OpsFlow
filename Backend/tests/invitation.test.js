import crypto from 'crypto';
import { jest } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createInvitationRouter } from '../src/routes/invitation.routes.js';
import { createInvitationService } from '../src/services/invitation.service.js';
import {
  SESSION_COOKIE_NAME,
  CSRF_COOKIE_NAME,
} from '../src/middleware/auth.middleware.js';

const WORKSPACE_HEADER_NAME = 'x-organization-id';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const OWNER_USER_ID = '22222222-2222-4222-8222-222222222222';
const PM_USER_ID = '33333333-3333-4333-8333-333333333333';
const INVITED_USER_ID = '44444444-4444-4444-8444-444444444444';
const OWNER_MEM_ID = '55555555-5555-4555-8555-555555555555';
const PM_MEM_ID = '66666666-6666-4666-8666-666666666666';
const INV_ID = '77777777-7777-4777-8777-777777777777';
const TRUSTED_ORIGIN = 'http://localhost:5173';

function sha256(val) {
  return crypto.createHash('sha256').update(val, 'utf8').digest('hex');
}

function makeToken(char = 'a') {
  return char.repeat(64);
}

function makeWorkspace(role = 'OWNER') {
  return {
    organizationId: ORG_ID,
    organization: { id: ORG_ID, name: 'Acme Corp', slug: 'acme-corp' },
    membership: {
      id: role === 'OWNER' ? OWNER_MEM_ID : PM_MEM_ID,
      userId: role === 'OWNER' ? OWNER_USER_ID : PM_USER_ID,
      organizationId: ORG_ID,
      role,
      status: 'ACTIVE',
    },
  };
}

function createInvitationPrismaDouble(initial = {}) {
  const state = {
    users: new Map(initial.users || []),
    memberships: new Map(initial.memberships || []),
    invitations: new Map(initial.invitations || []),
    activityLogs: [],
  };
  let seq = 1;

  function makeTx(targetState) {
    return {
      user: {
        findUnique: jest.fn(async ({ where }) => {
          for (const u of targetState.users.values()) {
            if ((where.id && u.id === where.id) || (where.email && u.email === where.email)) {
              return { ...u };
            }
          }
          return null;
        }),
        create: jest.fn(async ({ data }) => {
          const id = data.id || `88888888-8888-4888-8888-${String(seq++).padStart(12, '0')}`;
          const rec = { id, ...data };
          targetState.users.set(id, rec);
          return { ...rec };
        }),
      },
      membership: {
        findUnique: jest.fn(async ({ where }) => {
          const key = where.userId_organizationId;
          if (!key) return null;
          for (const m of targetState.memberships.values()) {
            if (m.userId === key.userId && m.organizationId === key.organizationId) {
              return { ...m };
            }
          }
          return null;
        }),
        create: jest.fn(async ({ data }) => {
          const id = data.id || `99999999-9999-4999-8999-${String(seq++).padStart(12, '0')}`;
          const rec = { id, ...data };
          targetState.memberships.set(id, rec);
          return { ...rec };
        }),
      },
      invitation: {
        findFirst: jest.fn(async ({ where }) => {
          for (const inv of targetState.invitations.values()) {
            if (where.id && inv.id !== where.id) continue;
            if (where.organizationId && inv.organizationId !== where.organizationId) continue;
            if (where.email && inv.email !== where.email) continue;
            if (where.status && inv.status !== where.status) continue;
            return { ...inv };
          }
          return null;
        }),
        findUnique: jest.fn(async ({ where }) => {
          for (const inv of targetState.invitations.values()) {
            if (where.tokenHash && inv.tokenHash === where.tokenHash) {
              return {
                ...inv,
                organization: { id: ORG_ID, name: 'Acme Corp', slug: 'acme-corp' },
              };
            }
            if (where.id && inv.id === where.id) {
              return {
                ...inv,
                organization: { id: ORG_ID, name: 'Acme Corp', slug: 'acme-corp' },
              };
            }
          }
          return null;
        }),
        findMany: jest.fn(async ({ where }) =>
          Array.from(targetState.invitations.values()).filter(
            (i) => i.organizationId === where.organizationId && (!where.status || i.status === where.status)
          )
        ),
        create: jest.fn(async ({ data }) => {
          const id = data.id || `aaaaaaaa-aaaa-4aaa-8aaa-${String(seq++).padStart(12, '0')}`;
          const rec = { id, acceptedAt: null, revokedAt: null, ...data };
          targetState.invitations.set(id, rec);
          return {
            ...rec,
            invitedByMembership: {
              id: data.invitedByMembershipId,
              role: 'OWNER',
              user: { fullName: 'Owner Alice' },
            },
          };
        }),
        updateMany: jest.fn(async ({ where, data }) => {
          let count = 0;
          for (const [id, inv] of targetState.invitations.entries()) {
            if (where.id && inv.id !== where.id) continue;
            if (where.organizationId && inv.organizationId !== where.organizationId) continue;
            if (where.status && inv.status !== where.status) continue;
            if (where.expiresAt?.gt instanceof Date && !(inv.expiresAt > where.expiresAt.gt)) {
              continue;
            }
            targetState.invitations.set(id, { ...inv, ...data });
            count += 1;
          }
          return { count };
        }),
      },
      activityLog: {
        create: jest.fn(async ({ data }) => {
          targetState.activityLogs.push(data);
          return data;
        }),
      },
      notification: {
        create: jest.fn(async ({ data }) => data),
      },
      session: {
        updateMany: jest.fn(async () => ({ count: 0 })),
      },
      $queryRaw: jest.fn(async () => [{ id: INVITED_USER_ID }]),
    };
  }

  const root = makeTx(state);
  const prisma = {
    ...root,
    $transaction: jest.fn(async (cb) => {
      const txState = {
        users: new Map(Array.from(state.users, ([k, v]) => [k, { ...v }])),
        memberships: new Map(Array.from(state.memberships, ([k, v]) => [k, { ...v }])),
        invitations: new Map(Array.from(state.invitations, ([k, v]) => [k, { ...v }])),
        activityLogs: [...state.activityLogs],
      };
      const out = await cb(makeTx(txState));
      state.users = txState.users;
      state.memberships = txState.memberships;
      state.invitations = txState.invitations;
      state.activityLogs = txState.activityLogs;
      return out;
    }),
  };

  return { prisma, state };
}

describe('B8 Employee Invitation Service & HTTP API Tests', () => {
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

  describe('1. invitation.service.js Unit Tests', () => {
    test('OWNER can invite PM/TEAM_LEAD/DEVELOPER, never OWNER; PM can invite TEAM_LEAD/DEVELOPER only; sends email outside tx', async () => {
      const { prisma, state } = createInvitationPrismaDouble();
      const events = [];
      const origTx = prisma.$transaction;
      prisma.$transaction = jest.fn(async (cb) => {
        events.push('tx:start');
        const out = await origTx(cb);
        events.push('tx:end');
        return out;
      });

      const sendInvitationEmailFn = jest.fn(async () => {
        events.push('email:send');
      });

      const service = createInvitationService({
        prisma,
        generateTokenFn: () => makeToken('b'),
        hashTokenFn: sha256,
        sendInvitationEmailFn,
        nowFn: () => new Date('2026-12-06T10:00:00.000Z'),
      });

      // OWNER invite OWNER rejected cleanly
      await expect(
        service.createInvitation(makeWorkspace('OWNER'), { email: 'x@example.com', role: 'OWNER' })
      ).rejects.toMatchObject({ statusCode: 400 });

      // PM invite PROJECT_MANAGER rejected with 403
      await expect(
        service.createInvitation(makeWorkspace('PROJECT_MANAGER'), {
          email: 'pm2@example.com',
          role: 'PROJECT_MANAGER',
        })
      ).rejects.toMatchObject({ statusCode: 403 });

      // OWNER invite DEVELOPER succeeds and delivers outside tx
      const created = await service.createInvitation(makeWorkspace('OWNER'), {
        email: '  New.Dev@Example.com ',
        role: 'DEVELOPER',
      });

      expect(created.emailSent).toBe(true);
      expect(created.invitation.email).toBe('new.dev@example.com');
      expect(created.invitation.role).toBe('DEVELOPER');
      expect(created.invitation.tokenHash).toBeUndefined();
      expect(events).toEqual(['tx:start', 'tx:end', 'email:send']);
      expect(state.invitations.size).toBe(1);
    });

    test('createInvitation prevents duplicate pending invitations and duplicate memberships', async () => {
      const t0 = new Date('2026-12-06T10:00:00.000Z');
      const { prisma } = createInvitationPrismaDouble({
        users: [[INVITED_USER_ID, { id: INVITED_USER_ID, email: 'member@example.com' }]],
        memberships: [
          ['mem-1', { id: 'mem-1', userId: INVITED_USER_ID, organizationId: ORG_ID, status: 'ACTIVE' }],
        ],
        invitations: [
          [
            INV_ID,
            {
              id: INV_ID,
              organizationId: ORG_ID,
              email: 'pending@example.com',
              role: 'DEVELOPER',
              status: 'PENDING',
              createdAt: t0,
              expiresAt: new Date(t0.getTime() + 60_000),
            },
          ],
        ],
      });

      const service = createInvitationService({
        prisma,
        generateTokenFn: () => makeToken('c'),
        hashTokenFn: sha256,
        sendInvitationEmailFn: jest.fn(async () => {}),
        nowFn: () => t0,
      });

      await expect(
        service.createInvitation(makeWorkspace('OWNER'), {
          email: 'member@example.com',
          role: 'DEVELOPER',
        })
      ).rejects.toMatchObject({ statusCode: 409 });

      await expect(
        service.createInvitation(makeWorkspace('OWNER'), {
          email: 'pending@example.com',
          role: 'DEVELOPER',
        })
      ).rejects.toMatchObject({ statusCode: 409 });
    });

    test('acceptInvitationAsAuthenticatedUser enforces exact intended email and atomic acceptance', async () => {
      const rawToken = makeToken('d');
      const ATTACKER_USER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
      const t0 = new Date('2026-12-06T10:00:00.000Z');
      const { prisma, state } = createInvitationPrismaDouble({
        users: [
          [
            INVITED_USER_ID,
            {
              id: INVITED_USER_ID,
              email: 'invited@example.com',
              emailVerifiedAt: t0,
              fullName: 'Invited User',
            },
          ],
          [
            ATTACKER_USER_ID,
            {
              id: ATTACKER_USER_ID,
              email: 'attacker@example.com',
              emailVerifiedAt: t0,
              fullName: 'Attacker User',
            },
          ],
        ],
        invitations: [
          [
            INV_ID,
            {
              id: INV_ID,
              organizationId: ORG_ID,
              email: 'invited@example.com',
              role: 'TEAM_LEAD',
              tokenHash: sha256(rawToken),
              status: 'PENDING',
              createdAt: t0,
              expiresAt: new Date(t0.getTime() + 3_600_000),
            },
          ],
        ],
      });

      const service = createInvitationService({
        prisma,
        lockUserRowForAuthFn: jest.fn(async () => {}),
        nowFn: () => t0,
      });

      // Email mismatch rejected with 403
      await expect(
        service.acceptInvitationAsAuthenticatedUser(
          { id: ATTACKER_USER_ID, email: 'attacker@example.com', emailVerified: true },
          { token: rawToken }
        )
      ).rejects.toMatchObject({ statusCode: 403 });

      // Matching verified email creates ACTIVE membership and marks invitation ACCEPTED
      const res = await service.acceptInvitationAsAuthenticatedUser(
        { id: INVITED_USER_ID, email: 'invited@example.com', emailVerified: true },
        { token: rawToken }
      );
      expect(res.membership.role).toBe('TEAM_LEAD');
      expect(state.invitations.get(INV_ID).status).toBe('ACCEPTED');
      expect(state.memberships.size).toBe(1);
    });

    test('acceptInvitationForNewUser hashes outside tx, creates unverified user, issues EMAIL_VERIFICATION token, and sends verification email outside tx', async () => {
      const rawToken = makeToken('e');
      const verifyRawToken = makeToken('f');
      const t0 = new Date('2026-12-06T10:00:00.000Z');
      const events = [];

      const { prisma, state } = createInvitationPrismaDouble({
        invitations: [
          [
            INV_ID,
            {
              id: INV_ID,
              organizationId: ORG_ID,
              email: 'newbie@example.com',
              role: 'DEVELOPER',
              tokenHash: sha256(rawToken),
              status: 'PENDING',
              createdAt: t0,
              expiresAt: new Date(t0.getTime() + 3_600_000),
            },
          ],
        ],
      });

      const origTx = prisma.$transaction;
      prisma.$transaction = jest.fn(async (cb) => {
        events.push('tx:start');
        const out = await origTx(cb);
        events.push('tx:end');
        return out;
      });

      const service = createInvitationService({
        prisma,
        hashPasswordFn: jest.fn(async () => {
          events.push('argon2:hash');
          return '$argon2id$hashed';
        }),
        issueVerificationTokenFn: jest.fn(async () => ({
          issued: true,
          token: verifyRawToken,
          expiresAt: new Date(t0.getTime() + 3_600_000),
        })),
        sendVerificationEmailFn: jest.fn(async () => {
          events.push('email:verify');
        }),
        nowFn: () => t0,
      });

      const res = await service.acceptInvitationForNewUser({
        token: rawToken,
        fullName: 'Newbie Dev',
        password: 'StrongPassword123',
        confirmPassword: 'StrongPassword123',
        acceptTerms: true,
      });

      expect(res.requiresEmailVerification).toBe(true);
      expect(res.membership.role).toBe('DEVELOPER');
      expect(events).toEqual(['argon2:hash', 'tx:start', 'tx:end', 'email:verify']);
      expect(state.invitations.get(INV_ID).status).toBe('ACCEPTED');
      expect(state.users.size).toBe(1);
    });
  });

  describe('2. Invitation HTTP Routes (/api/invitations*)', () => {
    const sid = 'a'.repeat(64);
    const csrf = 'c'.repeat(64);

    function authCookies() {
      return `${SESSION_COOKIE_NAME}=${sid}; ${CSRF_COOKIE_NAME}=${csrf}`;
    }

    test('Public preview, new-user acceptance origin check, and workspace-scoped invitation CRUD enforce protections', async () => {
      const invitationService = {
        previewInvitation: jest.fn(async () => ({
          email: 'invited@example.com',
          role: 'DEVELOPER',
          organization: { id: ORG_ID, name: 'Acme Corp', slug: 'acme-corp' },
          expiresAt: new Date(),
          accountExists: false,
        })),
        acceptInvitationForNewUser: jest.fn(async () => ({
          requiresEmailVerification: true,
          organization: { id: ORG_ID, name: 'Acme Corp', slug: 'acme-corp' },
          membership: { id: 'm1', role: 'DEVELOPER', status: 'ACTIVE' },
        })),
        createInvitation: jest.fn(async () => ({
          invitation: { id: INV_ID, email: 'dev@example.com', role: 'DEVELOPER', status: 'PENDING' },
          emailSent: true,
        })),
        listInvitations: jest.fn(async () => []),
        revokeInvitation: jest.fn(async () => ({ revoked: true, invitationId: INV_ID })),
      };

      const app = track(
        createApp({
          invitationRouter: createInvitationRouter({
            invitationService,
            getAuthenticatedSessionFn: async () => ({
              user: {
                id: OWNER_USER_ID,
                fullName: 'Owner',
                email: 'owner@example.com',
                emailVerified: true,
              },
              session: { id: 's1', expiresAt: new Date(Date.now() + 60_000) },
            }),
            resolveMembershipFn: async () => makeWorkspace('OWNER'),
          }),
        })
      );

      const preview = await request(app).get(`/api/invitations/preview?token=${makeToken('a')}`);
      expect(preview.status).toBe(200);
      expect(preview.body.data.role).toBe('DEVELOPER');

      const noCsrf = await request(app)
        .post('/api/invitations')
        .set('Cookie', `${SESSION_COOKIE_NAME}=${sid}`)
        .set(WORKSPACE_HEADER_NAME, ORG_ID)
        .send({ email: 'dev@example.com', role: 'DEVELOPER' });
      expect(noCsrf.status).toBe(403);

      const rejectOwnerRole = await request(app)
        .post('/api/invitations')
        .set('Cookie', authCookies())
        .set('x-csrf-token', csrf)
        .set(WORKSPACE_HEADER_NAME, ORG_ID)
        .send({ email: 'dev@example.com', role: 'OWNER' });
      expect(rejectOwnerRole.status).toBe(400);

      const created = await request(app)
        .post('/api/invitations')
        .set('Cookie', authCookies())
        .set('x-csrf-token', csrf)
        .set(WORKSPACE_HEADER_NAME, ORG_ID)
        .send({ email: 'dev@example.com', role: 'DEVELOPER' });
      expect(created.status).toBe(201);

      const revoked = await request(app)
        .post(`/api/invitations/${INV_ID}/revoke`)
        .set('Cookie', authCookies())
        .set('x-csrf-token', csrf)
        .set(WORKSPACE_HEADER_NAME, ORG_ID);
      expect(revoked.status).toBe(200);

      const acceptedNew = await request(app)
        .post('/api/invitations/accept')
        .send({
          token: makeToken('e'),
          fullName: 'New Dev',
          password: 'StrongPassword123',
          confirmPassword: 'StrongPassword123',
          acceptTerms: true,
        });
      expect(acceptedNew.status).toBe(201);
    });
  });
});
