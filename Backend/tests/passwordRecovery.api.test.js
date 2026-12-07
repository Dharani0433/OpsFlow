import { jest } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createAuthRouter } from '../src/routes/auth.routes.js';
import {
  InvalidResetTokenError,
  PasswordRecoveryError,
  PASSWORD_RECOVERY_ERROR_CODES,
} from '../src/services/passwordRecovery.service.js';

const VALID_TOKEN = 'a'.repeat(64);
const TRUSTED_ORIGIN = 'http://localhost:5173';

describe('B7 Password Recovery HTTP API Tests (/api/auth/forgot-password & /reset-password)', () => {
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

  test('POST /api/auth/forgot-password enforces JSON content-type, origin protection, strict validation, no-store headers, and uniform response', async () => {
    const requestPasswordResetFn = jest.fn(async () => ({ accepted: true }));
    const app = track(
      createApp({
        authRouter: createAuthRouter({ requestPasswordResetFn }),
      })
    );

    const unsupportedType = await request(app)
      .post('/api/auth/forgot-password')
      .set('Content-Type', 'text/plain')
      .send('email=alice@example.com');
    expect(unsupportedType.status).toBe(415);

    const untrustedOrigin = await request(app)
      .post('/api/auth/forgot-password')
      .set('Origin', 'https://evil.example')
      .send({ email: 'alice@example.com' });
    expect(untrustedOrigin.status).toBe(403);

    const extraField = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'alice@example.com', forceReset: true });
    expect(extraField.status).toBe(400);
    expect(requestPasswordResetFn).not.toHaveBeenCalled();

    const valid = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: '  Alice@Example.com ' });
    expect(valid.status).toBe(200);
    expect(valid.headers['cache-control']).toBe('no-store');
    expect(valid.headers.pragma).toBe('no-cache');
    expect(valid.body.success).toBe(true);
    expect(valid.body.data.accepted).toBe(true);
    expect(requestPasswordResetFn).toHaveBeenCalledWith('alice@example.com');
  });

  test('POST /api/auth/reset-password enforces strict AUTH-TOKEN-001 validation, maps InvalidResetTokenError to 400, and returns clean success without setting session cookies', async () => {
    const resetPasswordFn = jest.fn(async ({ token }) => {
      if (token === VALID_TOKEN) {
        return { reset: true, revokedSessionsCount: 2 };
      }
      throw new InvalidResetTokenError();
    });

    const app = track(
      createApp({
        authRouter: createAuthRouter({ resetPasswordFn }),
      })
    );

    // Malformed token rejected at validator layer before hitting service
    const badFormat = await request(app)
      .post('/api/auth/reset-password')
      .send({
        token: 'NOT_HEX_TOKEN',
        newPassword: 'Correct Horse Staple 99',
      });
    expect(badFormat.status).toBe(400);
    expect(resetPasswordFn).not.toHaveBeenCalled();

    // Valid hex format but consumed/unknown token -> 400 via InvalidResetTokenError
    const staleToken = await request(app)
      .post('/api/auth/reset-password')
      .send({
        token: 'b'.repeat(64),
        newPassword: 'Correct Horse Staple 99',
      });
    expect(staleToken.status).toBe(400);
    expect(staleToken.body.code).toBe('INVALID_RESET_TOKEN');

    // Service DB failure maps safely without leaking details
    resetPasswordFn.mockRejectedValueOnce(
      new PasswordRecoveryError(PASSWORD_RECOVERY_ERROR_CODES.DATABASE_ERROR, 'Database failure', 500)
    );
    const dbError = await request(app)
      .post('/api/auth/reset-password')
      .send({
        token: VALID_TOKEN,
        newPassword: 'Correct Horse Staple 99',
      });
    expect(dbError.status).toBe(500);

    // Successful reset -> 200, no-store headers, ZERO Set-Cookie (no auto-login)
    const ok = await request(app)
      .post('/api/auth/reset-password')
      .send({
        token: VALID_TOKEN,
        newPassword: 'Correct Horse Staple 99',
        confirmPassword: 'Correct Horse Staple 99',
      });
    expect(ok.status).toBe(200);
    expect(ok.headers['cache-control']).toBe('no-store');
    expect(ok.headers['set-cookie']).toBeUndefined();
    expect(ok.body.success).toBe(true);
    expect(ok.body.data.reset).toBe(true);
  });

  test('Forgot-password endpoint rate limiter triggers 429 on abuse', async () => {
    const requestPasswordResetFn = jest.fn(async () => ({ accepted: true }));
    const app = track(
      createApp({
        authRouter: createAuthRouter({ requestPasswordResetFn }),
      })
    );

    let got429 = false;
    for (let i = 0; i < 12; i += 1) {
      const res = await request(app)
        .post('/api/auth/forgot-password')
        .set('X-Forwarded-For', '203.0.113.45')
        .send({ email: 'abuse@example.com' });
      if (res.status === 429) {
        got429 = true;
        break;
      }
    }
    expect(got429).toBe(true);
  });
});
