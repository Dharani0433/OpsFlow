import { jest } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createAuthRouter } from '../src/routes/auth.routes.js';
import {
  VerificationError,
  VERIFICATION_ERROR_CODES,
} from '../src/services/verification.service.js';
import { EmailDeliveryError, EMAIL_ERROR_CODES } from '../src/services/email.service.js';

function buildIsolatedApp(dependencies = {}, limiterOverrides = {}) {
  return createApp({
    authRouter: createAuthRouter(dependencies),
    ...limiterOverrides,
  });
}

function shutdownAppLimiters(app) {
  app?.locals?.registrationRateLimiter?.shutdown?.();
  app?.locals?.verifyEmailRateLimiter?.shutdown?.();
  app?.locals?.resendVerificationRateLimiter?.shutdown?.();
}

describe('OpsFlow Verification HTTP API Tests (B5)', () => {
  const apps = [];

  function track(app) {
    apps.push(app);
    return app;
  }

  afterEach(() => {
    while (apps.length > 0) {
      shutdownAppLimiters(apps.pop());
    }
  });

  test('POST /api/auth/verify-email verifies token and handles invalid/expired token cleanly', async () => {
    const validToken = 'c'.repeat(64);
    const verifyEmailTokenFn = jest
      .fn()
      .mockResolvedValueOnce({ verified: true })
      .mockRejectedValueOnce(
        new VerificationError(
          VERIFICATION_ERROR_CODES.INVALID_OR_EXPIRED_TOKEN,
          'Verification link is invalid or has expired.',
          400
        )
      );

    const app = track(buildIsolatedApp({ verifyEmailTokenFn }));

    const okRes = await request(app)
      .post('/api/auth/verify-email')
      .send({ token: `  ${validToken}  ` })
      .expect(200);

    expect(verifyEmailTokenFn).toHaveBeenCalledWith(validToken);
    expect(okRes.body).toEqual({
      success: true,
      message: 'Email verified successfully. You can now log in.',
      data: { verified: true },
    });

    const badRes = await request(app)
      .post('/api/auth/verify-email')
      .send({ token: 'd'.repeat(64) })
      .expect(400);

    expect(badRes.body).toEqual({
      success: false,
      code: 'INVALID_OR_EXPIRED_TOKEN',
      message: 'Verification link is invalid or has expired.',
    });
  });

  test('POST /api/auth/verify-email enforces validation, JSON content-type, and unexpected fields', async () => {
    const verifyEmailTokenFn = jest.fn();
    const app = track(buildIsolatedApp({ verifyEmailTokenFn }));

    await request(app)
      .post('/api/auth/verify-email')
      .set('Content-Type', 'text/plain')
      .send('token=abc')
      .expect(415);

    const missingRes = await request(app)
      .post('/api/auth/verify-email')
      .send({ extraField: true })
      .expect(400);

    expect(missingRes.body.code).toBe('VALIDATION_ERROR');
    expect(verifyEmailTokenFn).not.toHaveBeenCalled();
  });

  test('POST /api/auth/resend-verification returns generic non-enumerating 200 and sanitized 503 on email failure', async () => {
    const resendVerificationEmailFn = jest
      .fn()
      .mockResolvedValueOnce({ accepted: true })
      .mockRejectedValueOnce(
        new EmailDeliveryError(EMAIL_ERROR_CODES.DELIVERY_FAILED, 'Internal secret failure', 503)
      );

    const app = track(buildIsolatedApp({ resendVerificationEmailFn }));

    const okRes = await request(app)
      .post('/api/auth/resend-verification')
      .send({ email: '  ALICE@TECHNOVA.EXAMPLE  ' })
      .expect(200);

    expect(resendVerificationEmailFn).toHaveBeenCalledWith('alice@technova.example');
    expect(okRes.body).toEqual({
      success: true,
      message: 'If an unverified account exists for that email, a verification link has been sent.',
      data: { accepted: true },
    });

    const failRes = await request(app)
      .post('/api/auth/resend-verification')
      .send({ email: 'alice@technova.example' })
      .expect(503);

    expect(failRes.body).toEqual({
      success: false,
      code: 'EMAIL_DELIVERY_FAILED',
      message: 'Unable to send email at this time. Please try again later.',
    });
    expect(JSON.stringify(failRes.body)).not.toContain('Internal secret failure');
  });

  test('POST /api/auth/resend-verification enforces rate limit before validation/service execution', async () => {
    const resendVerificationEmailFn = jest.fn().mockResolvedValue({ accepted: true });
    const app = track(buildIsolatedApp({ resendVerificationEmailFn }));

    for (let i = 0; i < 5; i += 1) {
      await request(app)
        .post('/api/auth/resend-verification')
        .send({ email: 'alice@technova.example' })
        .expect(200);
    }

    const limitedRes = await request(app)
      .post('/api/auth/resend-verification')
      .send({ email: 'not-an-email' })
      .expect(429);

    expect(limitedRes.body).toEqual({
      success: false,
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many requests. Please try again later.',
    });
    expect(resendVerificationEmailFn).toHaveBeenCalledTimes(5);
  });
});
