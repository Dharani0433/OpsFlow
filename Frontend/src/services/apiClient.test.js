import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createApiClient, readCookie, ApiError } from './apiClient.js';
import { getVisibleNavigation } from '../utils/workspaceNavigation.js';
import { isStrictAuthTokenFormat } from '../utils/authValidation.js';

describe('OpsFlow Frontend API Client & CSRF/Cookie Handling (B10)', () => {
  test('readCookie extracts target cookie safely without throwing on malformed values', () => {
    assert.strictEqual(readCookie('opsflow_csrf', 'foo=1; opsflow_csrf=abc%20123; bar=2'), 'abc 123');
    assert.strictEqual(readCookie('opsflow_csrf', 'foo=%E0%A4%A; opsflow_csrf=deadbeef'), 'deadbeef');
    assert.strictEqual(readCookie('missing', 'opsflow_csrf=123'), null);
    assert.strictEqual(readCookie('opsflow_csrf', ''), null);
  });

  test('createApiClient sends credentials: include and attaches X-CSRF-Token on POST/PUT/PATCH/DELETE', async () => {
    const calls = [];
    const client = createApiClient({
      baseUrl: 'http://localhost:5000',
      getCookieSource: () => 'opsflow_csrf=csrf-token-value-123',
      fetchImpl: async (url, init) => {
        calls.push({ url, init });
        return {
          ok: true,
          status: 200,
          headers: new Map([['content-type', 'application/json']]),
          async json() {
            return { success: true, data: { ok: true } };
          },
        };
      },
    });

    await client.getMe();
    assert.strictEqual(calls[0].url, 'http://localhost:5000/api/auth/me');
    assert.strictEqual(calls[0].init.credentials, 'include');
    assert.strictEqual(calls[0].init.headers['X-CSRF-Token'], undefined);

    await client.logout();
    assert.strictEqual(calls[1].url, 'http://localhost:5000/api/auth/logout');
    assert.strictEqual(calls[1].init.credentials, 'include');
    assert.strictEqual(calls[1].init.headers['X-CSRF-Token'], 'csrf-token-value-123');
    assert.strictEqual(calls[1].init.headers['Content-Type'], 'application/json');

    await client.getGoogleAuthStatus();
    assert.strictEqual(calls[2].url, 'http://localhost:5000/api/auth/google/status');
    assert.strictEqual(
      client.getGoogleStartUrl({ intent: 'login', redirect: '/dashboard', rememberMe: true }),
      'http://localhost:5000/api/auth/google/start?intent=login&redirect=%2Fdashboard&rememberMe=true'
    );

    await client.googleUnlink();
    assert.strictEqual(calls[3].url, 'http://localhost:5000/api/auth/google/link');
    assert.strictEqual(calls[3].init.method, 'DELETE');
    assert.strictEqual(calls[3].init.headers['X-CSRF-Token'], 'csrf-token-value-123');

    await client.setInitialPassword({ newPassword: 'Password123', confirmPassword: 'Password123' });
    assert.strictEqual(calls[4].url, 'http://localhost:5000/api/auth/account/password');
    assert.strictEqual(calls[4].init.headers['X-CSRF-Token'], 'csrf-token-value-123');
  });

  test('createApiClient maps backend validation/auth errors and network failures into ApiError', async () => {
    const validationClient = createApiClient({
      fetchImpl: async () => ({
        ok: false,
        status: 400,
        headers: new Map([['content-type', 'application/json']]),
        async json() {
          return {
            success: false,
            code: 'VALIDATION_ERROR',
            message: 'Please check your registration details.',
            errors: [{ field: 'email', message: 'Please provide a valid email address.' }],
          };
        },
      }),
    });

    await assert.rejects(
      () => validationClient.register({ email: 'bad' }),
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.status, 400);
        assert.strictEqual(err.code, 'VALIDATION_ERROR');
        assert.strictEqual(err.errors.length, 1);
        assert.strictEqual(err.isNetworkError, false);
        return true;
      }
    );

    const networkClient = createApiClient({
      fetchImpl: async () => {
        throw new Error('ECONNREFUSED');
      },
    });

    await assert.rejects(
      () => networkClient.login({ email: 'a@b.co', password: 'pw' }),
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.code, 'NETWORK_ERROR');
        assert.strictEqual(err.isNetworkError, true);
        return true;
      }
    );
  });

  test('business API helpers attach X-Organization-Id and X-CSRF-Token on workspace mutations', async () => {
    const calls = [];
    const client = createApiClient({
      baseUrl: 'http://localhost:5000',
      getCookieSource: () => 'opsflow_csrf=csrf-biz-999',
      fetchImpl: async (url, init) => {
        calls.push({ url, init });
        return {
          ok: true,
          status: 200,
          headers: new Map([['content-type', 'application/json']]),
          async json() {
            return { success: true, data: {} };
          },
        };
      },
    });

    const orgId = '11111111-1111-4111-8111-111111111111';
    await client.projects.list(orgId, { status: 'ACTIVE', search: 'core' });
    assert.strictEqual(calls[0].url, 'http://localhost:5000/api/projects?status=ACTIVE&search=core');
    assert.strictEqual(calls[0].init.headers['X-Organization-Id'], orgId);
    assert.strictEqual(calls[0].init.headers['X-CSRF-Token'], undefined);

    await client.tasks.transition(orgId, 'task-1', { status: 'IN_PROGRESS' });
    assert.strictEqual(calls[1].url, 'http://localhost:5000/api/tasks/task-1/transition');
    assert.strictEqual(calls[1].init.headers['X-Organization-Id'], orgId);
    assert.strictEqual(calls[1].init.headers['X-CSRF-Token'], 'csrf-biz-999');

    await client.dashboard.getOverview(orgId);
    assert.strictEqual(calls[2].url, 'http://localhost:5000/api/dashboards/overview');
    assert.strictEqual(calls[2].init.headers['X-Organization-Id'], orgId);

    await client.analytics.get(orgId, { projectId: 'proj-1' });
    assert.strictEqual(calls[3].url, 'http://localhost:5000/api/analytics?projectId=proj-1');
  });

  test('getVisibleNavigation filters sidebar entries accurately by workspace role', () => {
    assert.deepStrictEqual(getVisibleNavigation(null), []);
    const devKeys = getVisibleNavigation('DEVELOPER').map((i) => i.key);
    assert.ok(!devKeys.includes('analytics'));
    assert.ok(!devKeys.includes('team'));
    assert.ok(devKeys.includes('projects'));
    assert.ok(devKeys.includes('tasks'));

    const ownerKeys = getVisibleNavigation('OWNER').map((i) => i.key);
    assert.ok(ownerKeys.includes('analytics'));
    assert.ok(ownerKeys.includes('team'));
  });

  test('Developer B API endpoints (recovery, workspaces, invitations, team, issues, incidents, notifications, role dashboards) construct proper requests & headers', async () => {
    const calls = [];
    const client = createApiClient({
      baseUrl: 'http://localhost:5000',
      getCookieSource: () => 'opsflow_csrf=csrf-devb-777',
      fetchImpl: async (url, init) => {
        calls.push({ url, init });
        return {
          ok: true,
          status: 200,
          headers: new Map([['content-type', 'application/json']]),
          async json() {
            return { success: true, data: {} };
          },
        };
      },
    });

    const orgId = '11111111-1111-4111-8111-111111111111';
    const token = 'a'.repeat(64);

    await client.forgotPassword('alice@example.com');
    await client.resetPassword({ token, newPassword: 'StrongPassword123' });
    await client.workspaces.list();
    await client.workspaces.getCurrent(orgId);
    await client.workspaces.select(orgId);
    await client.invitations.preview(token);
    await client.invitations.list(orgId);
    await client.invitations.create(orgId, { email: 'bob@example.com', role: 'DEVELOPER' });
    await client.invitations.revoke(orgId, 'inv-1');
    await client.invitations.acceptAuthenticated(token);
    await client.invitations.acceptNewUser({
      token,
      fullName: 'Bob',
      password: 'StrongPassword123',
      acceptTerms: true,
    });
    await client.team.list(orgId, { search: 'bob', role: 'DEVELOPER' });
    await client.team.get(orgId, 'mem-1');
    await client.team.update(orgId, 'mem-1', { role: 'TEAM_LEAD' });
    await client.issues.list(orgId, { status: 'OPEN' });
    await client.issues.create(orgId, { title: 'Bug 1', priority: 'HIGH' });
    await client.issues.update(orgId, 'iss-1', { status: 'RESOLVED' });
    await client.incidents.list(orgId, { priority: 'CRITICAL' });
    await client.incidents.create(orgId, { title: 'Outage', priority: 'CRITICAL' });
    await client.incidents.update(orgId, 'inc-1', { status: 'MITIGATED' });
    await client.notifications.list(orgId, { unreadOnly: 'true' });
    await client.notifications.unreadCount(orgId);
    await client.notifications.markRead(orgId, 'n-1');
    await client.notifications.markAllRead(orgId);
    await client.dashboard.getTeamLead(orgId);
    await client.dashboard.getDeveloper(orgId);

    const urls = calls.map((c) => `${c.init.method || 'GET'} ${c.url}`);
    assert.deepStrictEqual(urls, [
      'POST http://localhost:5000/api/auth/forgot-password',
      'POST http://localhost:5000/api/auth/reset-password',
      'GET http://localhost:5000/api/workspaces',
      'GET http://localhost:5000/api/workspaces/current',
      'POST http://localhost:5000/api/workspaces/select',
      `GET http://localhost:5000/api/invitations/preview?token=${token}`,
      'GET http://localhost:5000/api/invitations',
      'POST http://localhost:5000/api/invitations',
      'POST http://localhost:5000/api/invitations/inv-1/revoke',
      'POST http://localhost:5000/api/invitations/accept-authenticated',
      'POST http://localhost:5000/api/invitations/accept',
      'GET http://localhost:5000/api/team/members?search=bob&role=DEVELOPER',
      'GET http://localhost:5000/api/team/members/mem-1',
      'PATCH http://localhost:5000/api/team/members/mem-1',
      'GET http://localhost:5000/api/issues?status=OPEN',
      'POST http://localhost:5000/api/issues',
      'PATCH http://localhost:5000/api/issues/iss-1',
      'GET http://localhost:5000/api/incidents?priority=CRITICAL',
      'POST http://localhost:5000/api/incidents',
      'PATCH http://localhost:5000/api/incidents/inc-1',
      'GET http://localhost:5000/api/notifications?unreadOnly=true',
      'GET http://localhost:5000/api/notifications/unread-count',
      'POST http://localhost:5000/api/notifications/n-1/read',
      'POST http://localhost:5000/api/notifications/read-all',
      'GET http://localhost:5000/api/dashboards/team-lead',
      'GET http://localhost:5000/api/dashboards/developer',
    ]);

    // Every mutating call attaches CSRF token and credentials: include
    for (const c of calls) {
      assert.strictEqual(c.init.credentials, 'include');
      if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(c.init.method)) {
        assert.strictEqual(c.init.headers['X-CSRF-Token'], 'csrf-devb-777');
      }
    }

    // Strict AUTH-TOKEN-001 validation helper
    assert.strictEqual(isStrictAuthTokenFormat(token), true);
    assert.strictEqual(isStrictAuthTokenFormat('A'.repeat(64)), false);
    assert.strictEqual(isStrictAuthTokenFormat(` ${token}`), false);
    assert.strictEqual(isStrictAuthTokenFormat(`${'a'.repeat(63)}\n`), false);
    assert.strictEqual(isStrictAuthTokenFormat('a'.repeat(63)), false);
  });

  test('getRegistrationStatus uses same-origin /api path by default and maps REGISTRATION_DISABLED cleanly', async () => {
    const calls = [];
    const sameOriginClient = createApiClient({
      fetchImpl: async (url, init) => {
        calls.push({ url, init });
        return {
          ok: true,
          status: 200,
          headers: new Map([['content-type', 'application/json']]),
          async json() {
            return { success: true, data: { publicRegistrationEnabled: false } };
          },
        };
      },
    });

    const statusRes = await sameOriginClient.getRegistrationStatus();
    assert.strictEqual(calls[0].url, '/api/auth/registration-status');
    assert.strictEqual(calls[0].init.method, 'GET');
    assert.strictEqual(statusRes.data.publicRegistrationEnabled, false);

    const disabledClient = createApiClient({
      fetchImpl: async () => ({
        ok: false,
        status: 403,
        headers: new Map([['content-type', 'application/json']]),
        async json() {
          return {
            success: false,
            code: 'REGISTRATION_DISABLED',
            message: 'Public organization registration is currently disabled.',
          };
        },
      }),
    });

    await assert.rejects(
      () => disabledClient.register({ companyName: 'Test' }),
      (err) => {
        assert.ok(err instanceof ApiError);
        assert.strictEqual(err.status, 403);
        assert.strictEqual(err.code, 'REGISTRATION_DISABLED');
        return true;
      }
    );
  });
});
