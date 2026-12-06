import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createApiClient, readCookie, ApiError } from './apiClient.js';
import { getVisibleNavigation } from '../utils/workspaceNavigation.js';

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
});
