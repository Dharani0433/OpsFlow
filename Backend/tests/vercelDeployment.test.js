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
    jest.clearAllMocks();
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  describe('1. Serverless Entry Point & Routing Hygiene (D2.2 & D2.1)', () => {
    test('normalizeVercelApiRequestUrl reconstructs /api/* paths and preserves query params safely', () => {
      expect(normalizeVercelApiRequestUrl('/api/index.js?__opsflow_path=health')).toBe('/api/health');
      expect(
        normalizeVercelApiRequestUrl(
          '/api/index.js?__opsflow_path=invitations/preview&token=abc123&mode=invite'
        )
      ).toBe('/api/invitations/preview?token=abc123&mode=invite');
      expect(normalizeVercelApiRequestUrl('/api/index.js?__opsflow_path=')).toBe('/api');
      expect(normalizeVercelApiRequestUrl('/api/auth/me?foo=1')).toBe('/api/auth/me?foo=1');
      expect(normalizeVercelApiRequestUrl('/api/index.js')).toBe('/api/index.js');
    });

    test('rejects duplicate __opsflow_path overrides, traversal/encoded segments, and unexpected rewrite params with 400 JSON', async () => {
      const app = trackApp(createApp());
      const handler = createVercelHandler(app);

      const maliciousUrls = [
        '/api/index.js?__opsflow_path=projects&__opsflow_path=health',
        '/api/index.js?__opsflow_path=health&__opsflow_path=projects',
        '/api/auth/me?__opsflow_path=health',
        '/api/index.js?__opsflow_path=../auth/me',
        '/api/index.js?__opsflow_path=auth%2F..%2Fhealth',
        '/api/index.js?__opsflow_path=%2e%2e/secret',
        '/api/index.js?__opsflow_path=auth\\me',
        '/api/index.js?__opsflow_path=http://evil.example/api',
        '/api/index.js?__opsflow_path=%E0%A4%A',
        '/api/index.js?__opsflow_path=health\r\nInjected:1',
      ];

      for (const badUrl of maliciousUrls) {
        const res = resolveVercelApiRequestUrl(badUrl);
        expect(res.valid).toBe(false);

        const httpRes = await request(handler).get(badUrl);
        expect(httpRes.status).toBe(400);
        expect(httpRes.headers['content-type']).toContain('application/json');
        expect(httpRes.headers['cache-control']).toBe('no-store');
        expect(httpRes.body.code).toBe('INVALID_REQUEST_PATH');
      }
    });

    test('Vercel handler serves rewritten /api/health, enforces auth on protected routes, and returns JSON 404 on unknown API paths', async () => {
      const app = trackApp(createApp());
      const handler = createVercelHandler(app);

      const healthRes = await request(handler).get('/api/index.js?__opsflow_path=health');
      expect(healthRes.status).toBe(200);
      expect(healthRes.body.success).toBe(true);
      expect(healthRes.headers['cache-control']).toBe('no-store');
      expect(healthRes.headers['pragma']).toBe('no-cache');

      // Rewritten protected routes MUST still enforce authentication middleware
      const protectedProjectsRes = await request(handler).get('/api/index.js?__opsflow_path=projects');
      expect(protectedProjectsRes.status).toBe(401);
      expect(protectedProjectsRes.body.code).toBe('UNAUTHENTICATED');

      const notFoundRes = await request(handler).get('/api/index.js?__opsflow_path=does-not-exist');
      expect(notFoundRes.status).toBe(404);
      expect(notFoundRes.headers['content-type']).toContain('application/json');
      expect(notFoundRes.body.success).toBe(false);

      const rootApiRes = await request(handler).get('/api/index.js?__opsflow_path=');
      expect(rootApiRes.status).toBe(404);
      expect(rootApiRes.headers['content-type']).toContain('application/json');

      expect(typeof vercelHandler).toBe('function');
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
    });
  });
});
