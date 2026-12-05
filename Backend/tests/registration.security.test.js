import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createAuthRouter } from '../src/routes/auth.routes.js';
import { createRateLimiter } from '../src/middleware/rateLimiter.js';

function buildValidRegistrationBody(overrides = {}) {
  return {
    companyName: 'TechNova Security Ltd',
    fullName: 'Alice Security',
    email: 'alice.security@technova.example',
    password: '  Valid Passphrase 123!  ',
    confirmPassword: '  Valid Passphrase 123!  ',
    acceptTerms: true,
    ...overrides,
  };
}

function buildFakeServiceResult(email = 'alice.security@technova.example') {
  return {
    user: {
      id: '11111111-1111-4111-8111-111111111111',
      fullName: 'Alice Security',
      email,
      emailVerified: false,
    },
    organization: {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'TechNova Security Ltd',
      slug: 'technova-security-ltd',
    },
    membership: {
      role: 'OWNER',
      status: 'ACTIVE',
    },
    nextAction: 'VERIFY_EMAIL',
  };
}

describe('OpsFlow Registration Security Hardening Tests (Milestone B4.8)', () => {
  const appsToCleanup = [];

  function trackApp(app) {
    appsToCleanup.push(app);
    return app;
  }

  afterEach(() => {
    while (appsToCleanup.length > 0) {
      const app = appsToCleanup.pop();
      app?.locals?.registrationRateLimiter?.shutdown?.();
    }
  });

  test('default REGISTRATION_RATE_LIMIT allows first 5 requests and blocks 6th with exact 429 + Retry-After + standard headers', async () => {
    const mockRegisterOrganization = jest.fn().mockResolvedValue(buildFakeServiceResult());
    const app = trackApp(
      createApp({
        authRouter: createAuthRouter({ registerOrganizationFn: mockRegisterOrganization }),
      })
    );

    for (let i = 1; i <= 5; i += 1) {
      const res = await request(app)
        .post('/api/auth/register')
        .set('Content-Type', 'application/json')
        .send(buildValidRegistrationBody())
        .expect(201);

      expect(res.headers['ratelimit']).toBeDefined();
      expect(res.headers['ratelimit-policy']).toBe('5;w=900');
      expect(res.headers['x-ratelimit-limit']).toBeUndefined();
    }

    // 6th request with malformed JSON or oversized payload must STILL be blocked at rate-limiter BEFORE body parser
    const blockedRes = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send('{"malformed": ')
      .expect('Content-Type', /json/)
      .expect(429);

    expect(mockRegisterOrganization).toHaveBeenCalledTimes(5);
    expect(blockedRes.body).toEqual({
      success: false,
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many requests. Please try again later.',
    });
    const retryAfter = Number(blockedRes.headers['retry-after']);
    expect(Number.isFinite(retryAfter)).toBe(true);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(900);
    expect(blockedRes.headers['ratelimit']).toBeDefined();
    expect(blockedRes.headers['ratelimit-policy']).toBe('5;w=900');
    expect(blockedRes.headers['x-ratelimit-limit']).toBeUndefined();
  });

  test.each([
    [
      'invalid registration fields (400)',
      () => ({
        contentType: 'application/json',
        body: buildValidRegistrationBody({ email: 'bad-email' }),
        expectedStatus: 400,
      }),
    ],
    [
      'malformed JSON (400)',
      () => ({
        contentType: 'application/json',
        body: '{"companyName": broken}',
        expectedStatus: 400,
      }),
    ],
    [
      'oversized >100kb JSON (413)',
      () => ({
        contentType: 'application/json',
        body: JSON.stringify(buildValidRegistrationBody({ companyName: 'A'.repeat(130 * 1024) })),
        expectedStatus: 413,
      }),
    ],
    [
      'unsupported Content-Type (415)',
      () => ({
        contentType: 'text/plain',
        body: 'plain text payload',
        expectedStatus: 415,
      }),
    ],
  ])(
    '%s consume registration rate-limit budget and block the 6th request with 429',
    async (_label, buildReqCase) => {
      const mockRegisterOrganization = jest.fn().mockResolvedValue(buildFakeServiceResult());
      const app = trackApp(
        createApp({
          authRouter: createAuthRouter({ registerOrganizationFn: mockRegisterOrganization }),
        })
      );

      for (let i = 1; i <= 5; i += 1) {
        const { contentType, body, expectedStatus } = buildReqCase();
        await request(app)
          .post('/api/auth/register')
          .set('Content-Type', contentType)
          .send(body)
          .expect(expectedStatus);
      }

      const blocked = await request(app)
        .post('/api/auth/register')
        .set('Content-Type', 'application/json')
        .send(buildValidRegistrationBody())
        .expect(429);

      expect(blocked.body).toEqual({
        success: false,
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests. Please try again later.',
      });
      expect(mockRegisterOrganization).not.toHaveBeenCalled();
    }
  );

  test('route case variants, trailing slashes, query strings, and spoofed X-Forwarded-For headers cannot bypass limits', async () => {
    const mockRegisterOrganization = jest.fn().mockResolvedValue(buildFakeServiceResult());
    const app = trackApp(
      createApp({
        authRouter: createAuthRouter({ registerOrganizationFn: mockRegisterOrganization }),
      })
    );

    const routeVariants = [
      ['/api/auth/register', '203.0.113.1'],
      ['/api/auth/register/', '203.0.113.2'],
      ['/API/AUTH/REGISTER', '203.0.113.3'],
      ['/API/Auth/Register/', '203.0.113.4'],
      ['/api/auth/register?attempt=5', '203.0.113.5'],
    ];

    for (const [variantPath, spoofedIp] of routeVariants) {
      await request(app)
        .post(variantPath)
        .set('X-Forwarded-For', spoofedIp)
        .set('Content-Type', 'application/json')
        .send(buildValidRegistrationBody())
        .expect(201);
    }

    const blocked = await request(app)
      .post('/API/Auth/Register/')
      .set('X-Forwarded-For', '198.51.100.99')
      .set('Content-Type', 'application/json')
      .send(buildValidRegistrationBody())
      .expect(429);

    expect(blocked.body.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(mockRegisterOrganization).toHaveBeenCalledTimes(5);
  });

  test('exhausting registration rate limit does NOT affect /api/health, 404 routes, or unrelated routes/urlencoded parsers', async () => {
    const extraRouter = express.Router();
    extraRouter.post('/urlencoded-feature', (req, res) => {
      res.status(200).json({ parsedField: req.body?.sample || null });
    });

    const mockRegisterOrganization = jest.fn().mockResolvedValue(buildFakeServiceResult());
    const app = trackApp(
      createApp({
        authRouter: (() => {
          const r = createAuthRouter({ registerOrganizationFn: mockRegisterOrganization });
          r.use(extraRouter);
          return r;
        })(),
      })
    );

    // Exhaust registration limit
    for (let i = 1; i <= 5; i += 1) {
      await request(app)
        .post('/api/auth/register')
        .set('Content-Type', 'application/json')
        .send(buildValidRegistrationBody())
        .expect(201);
    }
    await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send(buildValidRegistrationBody())
      .expect(429);

    // Health, unknown routes, and unrelated urlencoded routes still function normally
    await request(app).get('/api/health').expect(200);
    await request(app).get('/api/auth/register').expect(404);
    await request(app).post('/api/auth/unknown-route').send({}).expect(404);

    const urlencodedRes = await request(app)
      .post('/api/auth/urlencoded-feature')
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .send('sample=preservedValue')
      .expect(200);
    expect(urlencodedRes.body).toEqual({ parsedField: 'preservedValue' });
  });

  test('enforces JSON Content-Type strictly (415) while accepting charset=utf-8 and handling bad charset/encoding', async () => {
    const mockRegisterOrganization = jest.fn().mockResolvedValue(buildFakeServiceResult());
    const highQuotaLimiter = createRateLimiter({
      name: 'ct-test',
      windowMs: 60000,
      limit: 30,
    });
    const app = trackApp(
      createApp({
        authRouter: createAuthRouter({ registerOrganizationFn: mockRegisterOrganization }),
        registrationRateLimiter: highQuotaLimiter,
      })
    );

    // Accepts application/json and application/json; charset=utf-8
    await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send(buildValidRegistrationBody())
      .expect(201);

    await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json; charset=utf-8')
      .send(buildValidRegistrationBody())
      .expect(201);

    // F03: Empty JSON body with Content-Type: application/json must pass media-type guard and return 400 (NOT 415)
    const emptyJsonRes = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .expect(400);
    expect(emptyJsonRes.body).toEqual({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Please check your registration details.',
      errors: [
        { field: 'companyName', message: 'Company name is required.' },
        { field: 'fullName', message: 'Full name is required.' },
        { field: 'email', message: 'Email address is required.' },
        { field: 'password', message: 'Password is required.' },
        { field: 'confirmPassword', message: 'Password confirmation is required.' },
        { field: 'acceptTerms', message: 'You must accept the terms of service to register.' },
      ],
    });

    // Rejects malformed Content-Type parameter/media-type syntax with 415
    for (const malformedCt of ['invalid/media/type', 'application/']) {
      const malformedCtRes = await request(app)
        .post('/api/auth/register')
        .set('Content-Type', malformedCt)
        .send('{}')
        .expect(415);
      expect(malformedCtRes.body).toEqual({
        success: false,
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'Content-Type must be application/json.',
      });
    }

    // Rejects missing Content-Type, text/plain, application/x-www-form-urlencoded, application/problem+json
    const missingCtRes = await request(app).post('/api/auth/register').expect(415);
    expect(missingCtRes.body).toEqual({
      success: false,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'Content-Type must be application/json.',
    });

    for (const badCt of [
      'text/plain',
      'application/x-www-form-urlencoded',
      'application/problem+json',
    ]) {
      const res = await request(app)
        .post('/api/auth/register')
        .set('Content-Type', badCt)
        .send('payload')
        .expect(415);

      expect(res.body).toEqual({
        success: false,
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'Content-Type must be application/json.',
      });
    }

    // Genuine unsupported charset (iso-8859-1) triggers parser 415 without hitting service
    const badCharsetRes = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json; charset=iso-8859-1')
      .send('{"companyName":"Test"}')
      .expect(415);
    expect(badCharsetRes.body).toEqual({
      success: false,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'Unsupported request content encoding or charset',
    });

    // Genuine unsupported Content-Encoding triggers parser 415 without hitting service
    const badEncodingRes = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .set('Content-Encoding', 'unsupported-encoding')
      .send('{"companyName":"Test"}')
      .expect(415);
    expect(badEncodingRes.body).toEqual({
      success: false,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'Unsupported request content encoding or charset',
    });

    expect(mockRegisterOrganization).toHaveBeenCalledTimes(2);
  });

  test('fails closed with sanitized HTTP 500 when registration rate-limiter store throws', async () => {
    const brokenStore = {
      async increment() {
        throw new Error('Store outage password=topsecret');
      },
      async decrement() {},
      async resetKey() {},
    };
    const mockRegisterOrganization = jest.fn();
    const brokenLimiter = createRateLimiter(
      { name: 'broken-reg-store', windowMs: 60000, limit: 5 },
      { store: brokenStore, logger: { error: jest.fn(), warn: jest.fn() } }
    );

    const app = trackApp(
      createApp({
        authRouter: createAuthRouter({ registerOrganizationFn: mockRegisterOrganization }),
        registrationRateLimiter: brokenLimiter,
      })
    );

    const res = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send(buildValidRegistrationBody())
      .expect(500);

    expect(mockRegisterOrganization).not.toHaveBeenCalled();
    expect(res.body).toEqual({
      success: false,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected internal error occurred',
    });
    expect(JSON.stringify(res.body)).not.toContain('topsecret');
  });
});