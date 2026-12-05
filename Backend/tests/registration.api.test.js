import { jest } from '@jest/globals';
import request from 'supertest';
import defaultApp, { createApp } from '../src/app.js';
import { createAuthRouter } from '../src/routes/auth.routes.js';
import {
  RegistrationError,
  REGISTRATION_ERROR_CODES,
} from '../src/services/registration.service.js';

function buildHttpPayload(overrides = {}) {
  return {
    companyName: '  TechNova Solutions  ',
    fullName: '  Alice Johnson  ',
    email: '  Alice@TechNova.Example  ',
    password: '  Valid Passphrase 123  ',
    confirmPassword: '  Valid Passphrase 123  ',
    acceptTerms: true,
    ...overrides,
  };
}

describe('OpsFlow Registration HTTP API Tests (Milestone B4.7)', () => {
  const createdApps = [];

  function trackApp(app) {
    createdApps.push(app);
    return app;
  }

  afterEach(() => {
    while (createdApps.length > 0) {
      const app = createdApps.pop();
      app?.locals?.registrationRateLimiter?.shutdown?.();
    }
  });

  test('POST /api/auth/register returns HTTP 201 with exact success envelope and normalized data via controlled service double', async () => {
    const fakeServiceResult = {
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        fullName: 'Alice Johnson',
        email: 'alice@technova.example',
        emailVerified: false,
      },
      organization: {
        id: '22222222-2222-4222-8222-222222222222',
        name: 'TechNova Solutions',
        slug: 'technova-solutions',
      },
      membership: {
        role: 'OWNER',
        status: 'ACTIVE',
      },
      nextAction: 'VERIFY_EMAIL',
    };

    const mockRegisterOrganization = jest.fn().mockResolvedValue(fakeServiceResult);
    const app = trackApp(
      createApp({
        authRouter: createAuthRouter({ registerOrganizationFn: mockRegisterOrganization }),
      })
    );

    const res = await request(app)
      .post('/api/auth/register')
      .send(buildHttpPayload())
      .expect('Content-Type', /json/)
      .expect(201);

    expect(mockRegisterOrganization).toHaveBeenCalledTimes(1);
    expect(mockRegisterOrganization).toHaveBeenCalledWith({
      companyName: 'TechNova Solutions',
      fullName: 'Alice Johnson',
      email: 'alice@technova.example',
      password: '  Valid Passphrase 123  ',
      confirmPassword: '  Valid Passphrase 123  ',
      acceptTerms: true,
    });

    expect(res.body).toEqual({
      success: true,
      message: 'Registration successful.',
      data: fakeServiceResult,
    });
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  test('invalid requests return HTTP 400 VALIDATION_ERROR without reaching service, hashing, or DB', async () => {
    const mockRegisterOrganization = jest.fn();
    const app = trackApp(
      createApp({
        authRouter: createAuthRouter({ registerOrganizationFn: mockRegisterOrganization }),
      })
    );

    const res = await request(app)
      .post('/api/auth/register')
      .send(
        buildHttpPayload({
          companyName: 'X',
          email: 'invalid-email',
          confirmPassword: 'mismatch-password',
          acceptTerms: false,
          role: 'OWNER',
        })
      )
      .expect('Content-Type', /json/)
      .expect(400);

    expect(mockRegisterOrganization).not.toHaveBeenCalled();
    expect(res.body.success).toBe(false);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.message).toBe('Please check your registration details.');
    expect(res.body.errors).toEqual(
      expect.arrayContaining([
        { field: 'email', message: 'Please provide a valid email address.' },
        { field: 'body', message: 'Unexpected fields are not allowed.' },
      ])
    );
    expect(res.body.stack).toBeUndefined();

    // Attacker-supplied key name "role" must not be echoed in validation errors
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain('"role"');
    expect(serialized).not.toContain('Valid Passphrase 123');
    expect(serialized).not.toContain('mismatch-password');
  });

  test('returns exact B4.3 validation error response contract for single invalid email field', async () => {
    const mockRegisterOrganization = jest.fn();
    const app = trackApp(
      createApp({
        authRouter: createAuthRouter({ registerOrganizationFn: mockRegisterOrganization }),
      })
    );

    const res = await request(app)
      .post('/api/auth/register')
      .send(buildHttpPayload({ email: 'not-an-email' }))
      .expect('Content-Type', /json/)
      .expect(400);

    expect(mockRegisterOrganization).not.toHaveBeenCalled();
    expect(res.body).toEqual({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Please check your registration details.',
      errors: [
        {
          field: 'email',
          message: 'Please provide a valid email address.',
        },
      ],
    });
  });

  test('rejects raw JSON special own properties (__proto__, constructor, prototype) without polluting Object.prototype', async () => {
    const mockRegisterOrganization = jest.fn();
    const app = trackApp(
      createApp({
        authRouter: createAuthRouter({ registerOrganizationFn: mockRegisterOrganization }),
      })
    );

    const rawBody =
      '{"companyName":"TechNova Solutions","fullName":"Alice Johnson","email":"alice@technova.example","password":"  Valid Passphrase 123  ","confirmPassword":"  Valid Passphrase 123  ","acceptTerms":true,"__proto__":{"pollutedHttp":true},"constructor":"bad","prototype":"bad"}';

    const res = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send(rawBody)
      .expect('Content-Type', /json/)
      .expect(400);

    expect(mockRegisterOrganization).not.toHaveBeenCalled();
    expect(res.body).toEqual({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Please check your registration details.',
      errors: [
        {
          field: 'body',
          message: 'Unexpected fields are not allowed.',
        },
      ],
    });
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain('__proto__');
    expect(serialized).not.toContain('constructor');
    expect(serialized).not.toContain('prototype');
    expect(({}).pollutedHttp).toBeUndefined();
  });

  test('duplicate conflicts (REGISTRATION_CONFLICT) return HTTP 409 with generic conflict message and no stack', async () => {
    const mockRegisterOrganization = jest.fn().mockRejectedValue(
      new RegistrationError(
        REGISTRATION_ERROR_CODES.REGISTRATION_CONFLICT,
        'Detailed internal email@secret uq_users_email text',
        409
      )
    );
    const app = trackApp(
      createApp({
        authRouter: createAuthRouter({ registerOrganizationFn: mockRegisterOrganization }),
      })
    );

    const res = await request(app)
      .post('/api/auth/register')
      .send(buildHttpPayload())
      .expect('Content-Type', /json/)
      .expect(409);

    expect(res.body).toEqual({
      success: false,
      code: 'REGISTRATION_CONFLICT',
      message: 'Unable to complete registration.',
    });
    expect(res.body.stack).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain('uq_users_email');
    expect(JSON.stringify(res.body)).not.toContain('email@secret');
  });

  test('unexpected internal failures return sanitized HTTP 500 without SQL, credentials, or stack traces', async () => {
    const mockRegisterOrganization = jest.fn().mockRejectedValue(
      new Error('postgresql://opsflow_app:Secret123@localhost:5432/opsflow_dev SELECT * FROM users')
    );
    const app = trackApp(
      createApp({
        authRouter: createAuthRouter({ registerOrganizationFn: mockRegisterOrganization }),
      })
    );

    const res = await request(app)
      .post('/api/auth/register')
      .send(buildHttpPayload())
      .expect('Content-Type', /json/)
      .expect(500);

    expect(res.body).toEqual({
      success: false,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected internal error occurred',
    });
    expect(res.body.stack).toBeUndefined();
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain('Secret123');
    expect(serialized).not.toContain('opsflow_dev');
    expect(serialized).not.toContain('SELECT');
  });

  test('does NOT trust arbitrary error objects solely because they have statusCode or code properties', async () => {
    const spoofedError = {
      statusCode: 403,
      status: 403,
      code: 'SPOOFED_CLIENT_CODE',
      message: 'Attacker spoofed internal error message',
      stack: 'Error: fake stack',
    };
    const mockRegisterOrganization = jest.fn().mockRejectedValue(spoofedError);
    const app = trackApp(
      createApp({
        authRouter: createAuthRouter({ registerOrganizationFn: mockRegisterOrganization }),
      })
    );

    const res = await request(app)
      .post('/api/auth/register')
      .send(buildHttpPayload())
      .expect('Content-Type', /json/)
      .expect(500);

    expect(res.body).toEqual({
      success: false,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected internal error occurred',
    });
    expect(res.body.stack).toBeUndefined();
  });

  test('handles malformed JSON cleanly with HTTP 400 on /api/auth/register', async () => {
    const res = await request(defaultApp)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send('{"companyName": invalidJson}')
      .expect('Content-Type', /json/)
      .expect(400);

    expect(res.body).toEqual({
      success: false,
      message: 'Malformed JSON payload in request body',
    });
  });

  test('enforces existing 100kb JSON size limit (413) and rejects urlencoded registration with 415', async () => {
    const hugeCompanyName = 'A'.repeat(150 * 1024);
    const jsonRes = await request(defaultApp)
      .post('/api/auth/register')
      .send(buildHttpPayload({ companyName: hugeCompanyName }))
      .expect('Content-Type', /json/)
      .expect(413);

    expect(jsonRes.body).toEqual({
      success: false,
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Request payload exceeds size limit',
    });

    const formRes = await request(defaultApp)
      .post('/api/auth/register')
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .send(`companyName=${hugeCompanyName}`)
      .expect('Content-Type', /json/)
      .expect(415);

    expect(formRes.body).toEqual({
      success: false,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'Content-Type must be application/json.',
    });
  });

  test('returns sanitized HTTP 500 for spoofed Prisma and spoofed body-parser errors', async () => {
    const spoofCases = [
      { name: 'PrismaClientKnownRequestError', code: 'P2002', message: 'Spoofed DB secret' },
      { type: 'entity.too.large', status: 413, statusCode: 413, message: 'Spoofed size error' },
    ];

    for (const spoofErr of spoofCases) {
      const app = trackApp(
        createApp({
          authRouter: createAuthRouter({
            registerOrganizationFn: jest.fn().mockRejectedValue(spoofErr),
          }),
        })
      );

      const res = await request(app)
        .post('/api/auth/register')
        .send(buildHttpPayload())
        .expect(500);

      expect(res.body).toEqual({
        success: false,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected internal error occurred',
      });
    }
  });

  test('returns 404 JSON for unsupported methods and unknown /api/auth routes', async () => {
    const getRes = await request(defaultApp)
      .get('/api/auth/register')
      .expect('Content-Type', /json/)
      .expect(404);
    expect(getRes.body).toEqual({
      success: false,
      message: 'Resource not found: GET /api/auth/register',
    });

    const unknownRes = await request(defaultApp)
      .post('/api/auth/nonexistent')
      .send({})
      .expect('Content-Type', /json/)
      .expect(404);
    expect(unknownRes.body).toEqual({
      success: false,
      message: 'Resource not found: POST /api/auth/nonexistent',
    });
  });

  test('preserves existing /api/health endpoint, CORS, and Helmet security headers', async () => {
    const res = await request(defaultApp)
      .get('/api/health')
      .set('Origin', 'http://localhost:3000')
      .expect('Content-Type', /json/)
      .expect(200);

    expect(res.body).toHaveProperty('success', true);
    expect(res.body).toHaveProperty('message', 'OpsFlow API is running');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
  });
});
