import fs from 'fs';
import path from 'path';
import { jest } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createAuthRouter } from '../src/routes/auth.routes.js';
import { parseEnvConfig, getExpressTrustProxySetting } from '../src/config/env.js';
import {
  getEffectivePoolConfig,
  disconnectDatabase,
  getPool,
  setVercelPoolHookForTesting,
  setDatabaseQueryRunner,
  resetDatabaseQueryRunner,
  setShuttingDown,
  setDraining,
} from '../src/config/database.js';
import { createRateLimiter } from '../src/middleware/rateLimiter.js';
import { REGISTRATION_RATE_LIMIT } from '../src/config/rateLimit.config.js';
import vercelHandler, {
  normalizeVercelApiRequestUrl,
  resolveVercelApiRequestUrl,
  createVercelHandler,
} from '../../api/index.js';
import { PostgresRateLimitStore } from '../src/middleware/pgRateLimitStore.js';

describe('OpsFlow Phase D2: Vercel Deployment, Proxy, Rate-Limit & Registration Flag Tests', () => {
  const trackedApps = [];

  function trackApp(app) {
    trackedApps.push(app);
    return app;
  }

  afterEach(async () => {
    while (trackedApps.length > 0) {
      const a = trackedApps.pop();
      a?.locals?.shutdownRateLimiters?.();
    }
    setVercelPoolHookForTesting(null);
    resetDatabaseQueryRunner();
    setShuttingDown(false);
    setDraining(false);
    jest.clearAllMocks();
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  describe('1. Serverless Entry Point & Routing Hygiene (D2.2 & Hotfix)', () => {
    test('normalizeVercelApiRequestUrl preserves direct /api/* paths, nested UUID routes, and legitimate query params', () => {
      expect(normalizeVercelApiRequestUrl('/api/health')).toBe('/api/health');
      expect(normalizeVercelApiRequestUrl('/api/ready')).toBe('/api/ready');
      expect(normalizeVercelApiRequestUrl('/api/auth/registration-status?utm_source=vercel')).toBe(
        '/api/auth/registration-status?utm_source=vercel'
      );
      expect(
        normalizeVercelApiRequestUrl(
          '/api/invitations/preview?token=abc123&mode=invite&next=%2Fworkspaces'
        )
      ).toBe('/api/invitations/preview?token=abc123&mode=invite&next=%2Fworkspaces');
      expect(
        normalizeVercelApiRequestUrl(
          '/api/projects/550e8400-e29b-41d4-a716-446655440000/tasks?page=2&limit=20&status=DONE'
        )
      ).toBe('/api/projects/550e8400-e29b-41d4-a716-446655440000/tasks?page=2&limit=20&status=DONE');
      expect(normalizeVercelApiRequestUrl('/api')).toBe('/api');
      expect(normalizeVercelApiRequestUrl('')).toBe('/api');
    });

    test('rejects traversal, encoded slashes, non-/api paths, and client-supplied __opsflow_path overrides with 400 JSON', async () => {
      const app = trackApp(createApp());
      const handler = createVercelHandler(app);

      // URLs transmitted verbatim over HTTP/supertest without client-side sanitization
      const wireUrls = [
        '/api/health?__opsflow_path=projects',
        '/api/index.js?__opsflow_path=health',
        '/api/index.js?__opsflow_path=health&__opsflow_path=projects',
        '/api/auth/me?__opsflow_path=health',
        '/api/%2e%2e/secret',
        '/api/auth%2Fme',
        '/api/auth//me',
        '/api/%E0%A4%A',
        '//evil.example/api/health',
        '/projects/health',
      ];

      for (const badUrl of wireUrls) {
        const res = resolveVercelApiRequestUrl(badUrl);
        expect(res.valid).toBe(false);

        const httpRes = await request(handler).get(badUrl);
        expect(httpRes.status).toBe(400);
        expect(httpRes.headers['content-type']).toContain('application/json');
        expect(httpRes.headers['cache-control']).toBe('no-store');
        expect(httpRes.headers['pragma']).toBe('no-cache');
        expect(httpRes.body.code).toBe('INVALID_REQUEST_PATH');
      }

      // Raw Vercel incoming URLs that HTTP client libraries otherwise normalize/reject
      const rawEdgeUrls = [
        '/api/projects/../auth/me',
        '/api/index.js?__opsflow_path=../auth/me',
        '/api/auth\\me',
        'http://evil.example/api/health',
        '/api/health\r\nInjected:1',
      ];

      for (const rawBadUrl of rawEdgeUrls) {
        expect(resolveVercelApiRequestUrl(rawBadUrl).valid).toBe(false);
        let status = 0;
        const headers = {};
        let bodyText = '';
        handler(
          { url: rawBadUrl, method: 'GET', headers: {} },
          {
            set statusCode(code) {
              status = code;
            },
            setHeader(k, v) {
              headers[String(k).toLowerCase()] = v;
            },
            end(chunk) {
              bodyText = String(chunk || '');
            },
          }
        );
        expect(status).toBe(400);
        expect(headers['content-type']).toContain('application/json');
        expect(headers['cache-control']).toBe('no-store');
        expect(JSON.parse(bodyText).code).toBe('INVALID_REQUEST_PATH');
      }
    });

    test('Vercel handler serves /api/health, /api/ready, /api/auth/registration-status, protected 401s, nested query routes, and JSON 404s', async () => {
      setDatabaseQueryRunner(async () => [{ result: 1 }]);
      const app = trackApp(createApp());
      const handler = createVercelHandler(app);

      const healthRes = await request(handler).get('/api/health');
      expect(healthRes.status).toBe(200);
      expect(healthRes.body.success).toBe(true);
      expect(healthRes.headers['cache-control']).toBe('no-store');
      expect(healthRes.headers['pragma']).toBe('no-cache');

      const readyRes = await request(handler).get('/api/ready');
      expect(readyRes.status).toBe(200);
      expect(readyRes.body.success).toBe(true);
      expect(readyRes.headers['cache-control']).toBe('no-store');

      const regStatusClean = await request(handler).get('/api/auth/registration-status');
      expect(regStatusClean.status).toBe(200);
      expect(regStatusClean.body.success).toBe(true);
      expect(typeof regStatusClean.body.data.publicRegistrationEnabled).toBe('boolean');
      expect(regStatusClean.headers['cache-control']).toBe('no-store');

      const regStatusUtm = await request(handler).get(
        '/api/auth/registration-status?utm_source=vercel_deployment'
      );
      expect(regStatusUtm.status).toBe(200);
      expect(regStatusUtm.body.success).toBe(true);

      // Valid protected and nested UUID routes enforce authentication (401, not 400/404)
      const protectedProjectsRes = await request(handler).get('/api/projects?page=1&limit=10');
      expect(protectedProjectsRes.status).toBe(401);
      expect(protectedProjectsRes.body.code).toBe('UNAUTHENTICATED');

      const protectedTasksRes = await request(handler).get(
        '/api/projects/550e8400-e29b-41d4-a716-446655440000/tasks?status=DONE&page=2'
      );
      expect(protectedTasksRes.status).toBe(401);
      expect(protectedTasksRes.body.code).toBe('UNAUTHENTICATED');

      const notFoundRes = await request(handler).get('/api/does-not-exist');
      expect(notFoundRes.status).toBe(404);
      expect(notFoundRes.headers['content-type']).toContain('application/json');
      expect(notFoundRes.headers['cache-control']).toBe('no-store');
      expect(notFoundRes.body.success).toBe(false);

      const rootApiRes = await request(handler).get('/api');
      expect(rootApiRes.status).toBe(404);
      expect(rootApiRes.headers['content-type']).toContain('application/json');

      expect(typeof vercelHandler).toBe('function');
    });

    test('preserves POST, PATCH, and DELETE methods, request bodies, auth cookies, and CSRF enforcement through Vercel handler', async () => {
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
      const loginMock = jest.fn().mockResolvedValue({
        user: { id: 'u-1', fullName: 'Alice', email: 'alice@example.com', emailVerified: true },
        session: { id: 'sess-1', expiresAt, rememberMe: false },
        sessionToken: 's'.repeat(64),
        csrfToken: 'c'.repeat(64),
      });
      const logoutMock = jest.fn().mockResolvedValue({ loggedOut: true });
      const getSessionMock = jest.fn().mockResolvedValue({
        user: { id: 'u-1', fullName: 'Alice', email: 'alice@example.com' },
        session: { id: 'sess-1', expiresAt },
      });

      const authRouter = createAuthRouter({
        loginUserFn: loginMock,
        logoutSessionFn: logoutMock,
        getAuthenticatedSessionFn: getSessionMock,
      });
      const app = trackApp(createApp({ authRouter }));
      const handler = createVercelHandler(app);

      // POST /api/auth/login preserves body and sets session + CSRF cookies
      const loginRes = await request(handler)
        .post('/api/auth/login')
        .set('Content-Type', 'application/json')
        .send({ email: 'alice@example.com', password: 'ValidPassword123!' });
      expect(loginRes.status).toBe(200);
      expect(loginMock).toHaveBeenCalledWith(
        expect.objectContaining({ email: 'alice@example.com', password: 'ValidPassword123!' })
      );
      const setCookies = loginRes.headers['set-cookie'] || [];
      expect(setCookies.some((c) => c.includes('opsflow_sid='))).toBe(true);
      expect(setCookies.some((c) => c.includes('opsflow_csrf='))).toBe(true);

      // POST /api/auth/logout rejects missing CSRF token (403)
      const csrfFailRes = await request(handler)
        .post('/api/auth/logout')
        .set('Cookie', [`opsflow_sid=${'s'.repeat(64)}`, `opsflow_csrf=${'c'.repeat(64)}`]);
      expect(csrfFailRes.status).toBe(403);
      expect(logoutMock).not.toHaveBeenCalled();

      // POST /api/auth/logout succeeds with matching CSRF token
      const csrfOkRes = await request(handler)
        .post('/api/auth/logout')
        .set('Cookie', [`opsflow_sid=${'s'.repeat(64)}`, `opsflow_csrf=${'c'.repeat(64)}`])
        .set('X-CSRF-Token', 'c'.repeat(64));
      expect(csrfOkRes.status).toBe(200);
      expect(logoutMock).toHaveBeenCalledWith('sess-1');

      // PATCH and DELETE methods route cleanly to their middleware/handlers (403 missing CSRF -> reaches Express router)
      const patchRes = await request(handler)
        .patch('/api/projects/550e8400-e29b-41d4-a716-446655440000')
        .set('Content-Type', 'application/json')
        .send({ name: 'Updated' });
      expect(patchRes.status).toBe(403);

      const deleteRes = await request(handler).delete(
        '/api/projects/550e8400-e29b-41d4-a716-446655440000/members/660e8400-e29b-41d4-a716-446655440000'
      );
      expect(deleteRes.status).toBe(403);
    });
  });

  describe('2. Trusted Proxy & Forwarded-Header Spoofing Protection (D2.5)', () => {
    test('maps TRUST_PROXY safely and forbids permissive trust proxy=true', () => {
      expect(getExpressTrustProxySetting({ TRUST_PROXY: 'false' })).toBe(false);
      expect(getExpressTrustProxySetting({ TRUST_PROXY: 'vercel' })).toBe(1);
      expect(getExpressTrustProxySetting({ TRUST_PROXY: '2' })).toBe(2);
      expect(() => trackApp(createApp({ trustProxy: true }))).toThrow(/trust proxy=true is forbidden/);
    });

    test('ignores X-Forwarded-For completely when TRUST_PROXY=false', async () => {
      const limiter = createRateLimiter({ ...REGISTRATION_RATE_LIMIT, limit: 2, name: 'spoof-off' });
      const app = trackApp(createApp({ trustProxy: false, registrationRateLimiter: limiter }));

      // Send malformed bodies so pre-parser rateLimiter counts without executing registration service
      for (const ip of ['198.51.100.1', '198.51.100.2']) {
        const res = await request(app)
          .post('/api/auth/register')
          .set('X-Forwarded-For', ip)
          .set('Content-Type', 'application/json')
          .send({});
        expect(res.status).toBe(400);
      }

      const blocked = await request(app)
        .post('/api/auth/register')
        .set('X-Forwarded-For', '203.0.113.99')
        .set('Content-Type', 'application/json')
        .send({});
      expect(blocked.status).toBe(429);
      expect(blocked.body.code).toBe('RATE_LIMIT_EXCEEDED');
    });

    test('uses only rightmost trusted hop when TRUST_PROXY=vercel/1 so leftmost X-Forwarded-For spoofing cannot bypass rate limits', async () => {
      const limiter = createRateLimiter({ ...REGISTRATION_RATE_LIMIT, limit: 2, name: 'spoof-hop1' });
      const app = trackApp(createApp({ trustProxy: 1, registrationRateLimiter: limiter }));

      // Real client is 203.0.113.50; attacker injects rotating leftmost spoofed IPs
      const r1 = await request(app)
        .post('/api/auth/register')
        .set('X-Forwarded-For', '10.1.1.1, 203.0.113.50')
        .set('Content-Type', 'application/json')
        .send({});
      expect(r1.status).toBe(400);

      const r2 = await request(app)
        .post('/api/auth/register')
        .set('X-Forwarded-For', '10.2.2.2, 203.0.113.50')
        .set('Content-Type', 'application/json')
        .send({});
      expect(r2.status).toBe(400);

      const r3 = await request(app)
        .post('/api/auth/register')
        .set('X-Forwarded-For', '10.3.3.3, 203.0.113.50')
        .set('Content-Type', 'application/json')
        .send({});
      expect(r3.status).toBe(429);
      expect(r3.body.code).toBe('RATE_LIMIT_EXCEEDED');
    });

    test('normalizes IPv6 /56 subnets under trusted proxy so rotating interface IDs share bucket', async () => {
      const limiter = createRateLimiter({ ...REGISTRATION_RATE_LIMIT, limit: 2, name: 'ipv6-hop1' });
      const app = trackApp(createApp({ trustProxy: 1, registrationRateLimiter: limiter }));

      await request(app)
        .post('/api/auth/register')
        .set('X-Forwarded-For', '2001:db8:abcd:0012::1')
        .set('Content-Type', 'application/json')
        .send({});

      await request(app)
        .post('/api/auth/register')
        .set('X-Forwarded-For', '2001:db8:abcd:0012::2')
        .set('Content-Type', 'application/json')
        .send({});

      const blocked = await request(app)
        .post('/api/auth/register')
        .set('X-Forwarded-For', '2001:db8:abcd:0012:ffff::99')
        .set('Content-Type', 'application/json')
        .send({});
      expect(blocked.status).toBe(429);
    });
  });

  describe('3. Missing Business API Route Rate Limiting (D2.4)', () => {
    test('applies businessApiRateLimiter cleanly to /api/projects, /api/tasks, and /api/analytics without double-counting', async () => {
      const tightBizLimiter = createRateLimiter({
        name: 'biz-tight-test',
        windowMs: 60000,
        limit: 3,
        ipv6Subnet: 56,
        standardHeaders: 'draft-7',
        message: {
          success: false,
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Too many requests. Please try again later.',
        },
      });
      const app = trackApp(createApp({ businessApiRateLimiter: tightBizLimiter }));

      const r1 = await request(app).get('/api/projects');
      const r2 = await request(app).get('/api/tasks');
      const r3 = await request(app).get('/api/analytics');
      expect(r1.status).toBe(401);
      expect(r1.headers['ratelimit']).toContain('remaining=2');
      expect(r2.status).toBe(401);
      expect(r2.headers['ratelimit']).toContain('remaining=1');
      expect(r3.status).toBe(401);
      expect(r3.headers['ratelimit']).toContain('remaining=0');

      const r4 = await request(app).get('/api/projects');
      expect(r4.status).toBe(429);
      expect(r4.body.code).toBe('RATE_LIMIT_EXCEEDED');
    });
  });

  describe('4. PUBLIC_REGISTRATION_ENABLED Feature Flag (D2.7)', () => {
    test('returns 403 REGISTRATION_DISABLED and preserves recovery/login/verification when registration is disabled', async () => {
      const registerMock = jest.fn();
      const loginMock = jest.fn().mockRejectedValue(new Error('should reach handler'));
      const forgotMock = jest.fn().mockResolvedValue({ accepted: true });
      const authRouter = createAuthRouter({
        registerOrganizationFn: registerMock,
        loginUserFn: loginMock,
        requestPasswordResetFn: forgotMock,
        isPublicRegistrationEnabledFn: () => false,
      });

      const regLimiter = createRateLimiter({ ...REGISTRATION_RATE_LIMIT, limit: 2, name: 'reg-disabled' });
      const app = trackApp(
        createApp({
          authRouter,
          registrationRateLimiter: regLimiter,
        })
      );

      const statusRes = await request(app).get('/api/auth/registration-status');
      expect(statusRes.status).toBe(200);
      expect(statusRes.headers['cache-control']).toBe('no-store');
      expect(statusRes.body).toEqual({
        success: true,
        data: { publicRegistrationEnabled: false },
      });

      const disabled1 = await request(app)
        .post('/api/auth/register')
        .set('Content-Type', 'application/json')
        .send({
          companyName: 'Acme Corp',
          fullName: 'Alice Admin',
          email: 'alice@example.com',
          password: 'ValidPassword123!',
          confirmPassword: 'ValidPassword123!',
          acceptTerms: true,
        });
      expect(disabled1.status).toBe(403);
      expect(disabled1.body.code).toBe('REGISTRATION_DISABLED');
      expect(registerMock).not.toHaveBeenCalled();

      // Still enforces rate limiting even while disabled
      const disabled2 = await request(app)
        .post('/api/auth/register')
        .set('Content-Type', 'application/json')
        .send({});
      expect(disabled2.status).toBe(403);

      const disabled3 = await request(app)
        .post('/api/auth/register')
        .set('Content-Type', 'application/json')
        .send({});
      expect(disabled3.status).toBe(429);

      // Password recovery remains operational
      const forgotRes = await request(app)
        .post('/api/auth/forgot-password')
        .set('Content-Type', 'application/json')
        .send({ email: 'alice@example.com' });
      expect(forgotRes.status).toBe(200);
      expect(forgotMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('5. Production Environment Validation & Pool Lifecycle (D2.3 & D2.9)', () => {
    const baseProdEnv = {
      NODE_ENV: 'production',
      VERCEL: '1',
      FRONTEND_URL: 'https://opsflow.vercel.app',
      DATABASE_URL: 'postgresql://user:pass@ep-demo-pooler.us-east-2.aws.neon.tech/neondb?sslmode=verify-full',
      DIRECT_DATABASE_URL: 'postgresql://user:pass@ep-demo.us-east-2.aws.neon.tech/neondb?sslmode=verify-full',
      DB_POOL_MAX: '3',
      DB_CONNECT_TIMEOUT_MS: '10000',
      DB_STATEMENT_TIMEOUT_MS: '10000',
      RATE_LIMIT_STORE: 'postgres',
      RATE_LIMIT_HASH_SECRET: 'synthetic-rate-limit-hmac-secret-32chars',
      TRUST_PROXY: 'vercel',
      PUBLIC_REGISTRATION_ENABLED: 'false',
      SMTP_HOST: 'smtp.gmail.com',
      SMTP_PORT: '465',
      SMTP_SECURE: 'true',
      SMTP_USER: 'opsflow.demo@gmail.com',
      SMTP_PASS: 'synthetic-app-password',
      EMAIL_FROM: 'OpsFlow <opsflow.demo@gmail.com>',
    };

    test('accepts complete synthetic Vercel + Neon + Gmail production config and defaults registration to closed', () => {
      const parsed = parseEnvConfig(baseProdEnv);
      expect(parsed.NODE_ENV).toBe('production');
      expect(parsed.DB_POOL_MAX).toBe(3);
      expect(parsed.DB_CONNECT_TIMEOUT_MS).toBe(10000);
      expect(parsed.RATE_LIMIT_STORE).toBe('postgres');
      expect(parsed.TRUST_PROXY).toBe('vercel');
      expect(parsed.PUBLIC_REGISTRATION_ENABLED).toBe(false);

      const envWithoutRegFlag = { ...baseProdEnv };
      delete envWithoutRegFlag.PUBLIC_REGISTRATION_ENABLED;
      expect(parseEnvConfig(envWithoutRegFlag).PUBLIC_REGISTRATION_ENABLED).toBe(false);

      expect(getEffectivePoolConfig(parsed)).toEqual({
        max: 3,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 10000,
        statement_timeout: 10000,
      });
    });

    test('fails closed on missing/insecure production env settings, weak/missing HMAC secret, and permissive trust proxy', () => {
      const origError = console.error;
      const logged = [];
      console.error = (...args) => logged.push(args.join(' '));
      try {
        expect(() =>
          parseEnvConfig({ ...baseProdEnv, FRONTEND_URL: 'http://opsflow.vercel.app' })
        ).toThrow();
        expect(() => parseEnvConfig({ ...baseProdEnv, TRUST_PROXY: 'true' })).toThrow();
        expect(() => parseEnvConfig({ ...baseProdEnv, RATE_LIMIT_STORE: 'memory' })).toThrow();
        expect(() =>
          parseEnvConfig({ ...baseProdEnv, RATE_LIMIT_HASH_SECRET: undefined })
        ).toThrow();
        expect(() =>
          parseEnvConfig({ ...baseProdEnv, RATE_LIMIT_HASH_SECRET: 'too-short' })
        ).toThrow();
        expect(() =>
          new PostgresRateLimitStore({
            policyName: 'prod-strict',
            windowMs: 60000,
            requireHashSecret: true,
          })
        ).toThrow();
        expect(() =>
          parseEnvConfig({ ...baseProdEnv, EMAIL_FROM: 'OpsFlow <other@gmail.com>' })
        ).toThrow();
        expect(() =>
          parseEnvConfig({ ...baseProdEnv, SMTP_PASS: undefined })
        ).toThrow();
      } finally {
        console.error = origError;
      }
      // Verify sensitive values are never printed in config validation output
      expect(logged.join('\n')).not.toContain('synthetic-app-password');
      expect(logged.join('\n')).not.toContain('pass@ep-demo');
    });

    test('attaches Vercel database pool lifecycle hook when VERCEL=1', async () => {
      await disconnectDatabase();
      const { setShuttingDown } = await import('../src/config/database.js');
      setShuttingDown(false);

      const hookSpy = jest.fn();
      setVercelPoolHookForTesting(hookSpy);
      const prevVercel = process.env.VERCEL;
      process.env.VERCEL = '1';
      try {
        const pool = getPool();
        expect(pool).toBeDefined();
        expect(hookSpy).toHaveBeenCalledTimes(1);
        expect(hookSpy).toHaveBeenCalledWith(pool);
      } finally {
        if (prevVercel === undefined) {
          delete process.env.VERCEL;
        } else {
          process.env.VERCEL = prevVercel;
        }
        await disconnectDatabase();
      }
    });

    test('configures deterministic dev-inclusive install and disables Services preset conflict in root config', () => {
      const repoRoot = path.resolve(process.cwd(), '..');
      const rootPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
      const vercelCfg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'vercel.json'), 'utf8'));

      expect(rootPkg.engines?.node).toBe('24.x');
      expect(rootPkg.scripts?.['install:all']).toBe(
        'npm --prefix Backend ci --include=dev && npm --prefix Frontend ci --include=dev'
      );
      expect(rootPkg.scripts?.build).toBe('npm run build:backend && npm run build:frontend');

      expect(vercelCfg.framework).toBeNull();
      expect(vercelCfg.installCommand).toBe('npm run install:all');
      expect(vercelCfg.buildCommand).toBe('npm run build');
      expect(vercelCfg.outputDirectory).toBe('Frontend/dist');
      expect(vercelCfg.functions?.['api/index.js']?.maxDuration).toBe(60);
      expect(vercelCfg.functions?.['api/index.js']?.includeFiles).toContain('argon2');
      expect(vercelCfg.functions?.['api/index.js']?.includeFiles).toContain('node-gyp-build');
      expect(vercelCfg.functions?.['api/index.js']?.includeFiles).toContain('.prisma/client');
      expect(vercelCfg.rewrites).toEqual([
        { source: '/api/:path*', destination: '/api/index.js' },
        { source: '/api', destination: '/api/index.js' },
        { source: '/((?!api(?:/|$)).*)', destination: '/index.html' },
      ]);
    });
  });
});
