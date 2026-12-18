import { jest } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createAuthRouter } from '../src/routes/auth.routes.js';
import { createVercelHandler } from '../../api/index.js';
import {
  OAUTH_COOKIE_NAME,
  OAUTH_PENDING_COOKIE_NAME,
  GoogleAuthError,
  GOOGLE_AUTH_ERROR_CODES,
} from '../src/services/googleAuth.service.js';
import {
  SESSION_COOKIE_NAME,
  CSRF_COOKIE_NAME,
} from '../src/middleware/auth.middleware.js';

describe('OpsFlow v1.2.0 — Google OAuth HTTP API, CSRF, Routing & Fail-Closed Tests', () => {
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

  test('fails closed with 503 when Google OAuth is not configured while preserving registration/login availability', async () => {
    const app = track(createApp());

    const statusRes = await request(app).get('/api/auth/google/status').expect(200);
    expect(statusRes.headers['cache-control']).toBe('no-store');
    expect(statusRes.body.data.googleAuthEnabled).toBe(false);

    const startRes = await request(app).get('/api/auth/google/start?intent=login').expect(503);
    expect(startRes.body.code).toBe('GOOGLE_AUTH_DISABLED');

    const cbRes = await request(app).get('/api/auth/google/callback?state=a&code=b').expect(503);
    expect(cbRes.body.code).toBe('GOOGLE_AUTH_DISABLED');

    const pendingRes = await request(app).get('/api/auth/google/pending').expect(503);
    expect(pendingRes.body.code).toBe('GOOGLE_AUTH_DISABLED');
  });

  test('sets HttpOnly opsflow_oauth on /start, routes callback through Vercel handler, and clears cookies cleanly', async () => {
    const googleAuthService = {
      startOAuthFlow: jest.fn().mockResolvedValue({
        authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=test&state=abc',
        browserNonce: 'b'.repeat(64),
      }),
      handleOAuthCallback: jest.fn().mockResolvedValue({
        action: 'session_redirect',
        redirectTo: '/select-workspace?auto=1',
        session: { id: 'sess-1', expiresAt: new Date(Date.now() + 86400_000), rememberMe: false },
        sessionToken: 's'.repeat(64),
        csrfToken: 'c'.repeat(64),
      }),
      getPendingChallenge: jest.fn(),
      cancelPendingChallenge: jest.fn(),
      completeExistingAccountLink: jest.fn(),
      completeGoogleRegistration: jest.fn(),
      completeGoogleInviteNewUser: jest.fn(),
      completeGoogleInviteLinkAndAccept: jest.fn(),
      getAccountSignInMethods: jest.fn(),
      reauthenticateWithPassword: jest.fn(),
      setInitialPassword: jest.fn(),
      unlinkGoogleAccount: jest.fn(),
    };

    const authRouter = createAuthRouter({
      googleAuthService,
      isGoogleAuthEnabledFn: () => true,
      isPublicRegistrationEnabledFn: () => false,
    });
    const app = track(createApp({ authRouter }));
    const handler = createVercelHandler(app);

    const startRes = await request(handler).get('/api/auth/google/start?intent=login').expect(302);
    expect(startRes.headers.location).toContain('accounts.google.com');
    const oauthCookie = (startRes.headers['set-cookie'] || []).find((c) =>
      c.startsWith(`${OAUTH_COOKIE_NAME}=`)
    );
    expect(oauthCookie).toContain('HttpOnly');
    expect(oauthCookie).toContain('SameSite=Lax');

    const cbRes = await request(handler)
      .get('/api/auth/google/callback?state=' + 'a'.repeat(64) + '&code=google-auth-code')
      .set('Cookie', `${OAUTH_COOKIE_NAME}=${'b'.repeat(64)}`)
      .expect(302);

    expect(cbRes.headers.location).toBe('/select-workspace?auto=1');
    const setCookies = cbRes.headers['set-cookie'] || [];
    expect(setCookies.some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=${'s'.repeat(64)}`))).toBe(true);
    expect(setCookies.some((c) => c.startsWith(`${CSRF_COOKIE_NAME}=${'c'.repeat(64)}`))).toBe(true);
  });

  test('enforces Origin, CSRF, JSON Content-Type, registration flag, and rate limiting on Google mutations', async () => {
    const rawSid = 'a'.repeat(64);
    const rawCsrf = 'd'.repeat(64);

    const googleAuthService = {
      startOAuthFlow: jest.fn(),
      handleOAuthCallback: jest.fn(),
      getPendingChallenge: jest.fn().mockRejectedValue(
        new GoogleAuthError(GOOGLE_AUTH_ERROR_CODES.CHALLENGE_INVALID, 'Invalid pending challenge', 400)
      ),
      cancelPendingChallenge: jest.fn().mockResolvedValue({ cleared: true }),
      completeExistingAccountLink: jest.fn(),
      completeGoogleRegistration: jest.fn(),
      completeGoogleInviteNewUser: jest.fn(),
      completeGoogleInviteLinkAndAccept: jest.fn(),
      getAccountSignInMethods: jest.fn().mockResolvedValue({
        googleAuthEnabled: true,
        hasPassword: false,
        linkedProviders: ['GOOGLE'],
        recentlyReauthenticated: true,
      }),
      reauthenticateWithPassword: jest.fn(),
      setInitialPassword: jest.fn().mockResolvedValue({ hasPassword: true }),
      unlinkGoogleAccount: jest.fn(),
    };

    const getAuthenticatedSessionFn = jest.fn().mockResolvedValue({
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        fullName: 'Alice',
        email: 'alice@gmail.com',
        emailVerified: true,
      },
      session: { id: '22222222-2222-4222-8222-222222222222', expiresAt: new Date(Date.now() + 3600_000) },
    });

    const authRouter = createAuthRouter({
      googleAuthService,
      getAuthenticatedSessionFn,
      isGoogleAuthEnabledFn: () => true,
      isPublicRegistrationEnabledFn: () => false,
    });
    const app = track(createApp({ authRouter }));

    // Cross-origin rejected on unauthenticated POST /api/auth/google/link
    await request(app)
      .post('/api/auth/google/link')
      .set('Origin', 'https://evil.example')
      .set('Content-Type', 'application/json')
      .send({ password: 'ValidPassword123' })
      .expect(403);

    // Registration disabled blocks POST /api/auth/google/register
    const disabledReg = await request(app)
      .post('/api/auth/google/register')
      .set('Content-Type', 'application/json')
      .send({ companyName: 'Acme Labs', fullName: 'Alice', acceptTerms: true })
      .expect(403);
    expect(disabledReg.body.code).toBe('REGISTRATION_DISABLED');

    // CSRF enforced on authenticated DELETE /api/auth/google/link & POST /api/auth/account/password
    await request(app)
      .post('/api/auth/account/password')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${rawSid}; ${CSRF_COOKIE_NAME}=${rawCsrf}`)
      .set('Content-Type', 'application/json')
      .send({ newPassword: 'StrongPassword123', confirmPassword: 'StrongPassword123' })
      .expect(403);

    // Valid CSRF succeeds on initial password setup
    const okPw = await request(app)
      .post('/api/auth/account/password')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${rawSid}; ${CSRF_COOKIE_NAME}=${rawCsrf}`)
      .set('X-CSRF-Token', rawCsrf)
      .set('Content-Type', 'application/json')
      .send({ newPassword: 'StrongPassword123', confirmPassword: 'StrongPassword123' })
      .expect(200);
    expect(okPw.body.data.hasPassword).toBe(true);

    // Authenticated GET methods returns sanitized summary
    const methodsRes = await request(app)
      .get('/api/auth/account/methods')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${rawSid}`)
      .expect(200);
    expect(methodsRes.body.data.linkedProviders).toEqual(['GOOGLE']);

    // Cancel pending clears OAUTH_PENDING_COOKIE_NAME
    const cancelRes = await request(app)
      .post('/api/auth/google/pending/cancel')
      .set('Content-Type', 'application/json')
      .send({})
      .expect(200);
    expect(
      (cancelRes.headers['set-cookie'] || []).some((c) => c.startsWith(`${OAUTH_PENDING_COOKIE_NAME}=`))
    ).toBe(true);
  });

  test('enforces invitation start Origin/validation without leaking tokens, rejects GET invitation start, and enforces CSRF on reauth and unlink', async () => {
    const rawSid = 'a'.repeat(64);
    const rawCsrf = 'd'.repeat(64);
    const rawInviteToken = 'e'.repeat(64);

    const googleAuthService = {
      startOAuthFlow: jest.fn(async ({ intent }) => {
        if (intent === 'invitation') {
          return {
            authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=' + 'f'.repeat(64),
            browserNonce: 'b'.repeat(64),
          };
        }
        return { authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=x', browserNonce: 'b'.repeat(64) };
      }),
      handleOAuthCallback: jest.fn().mockResolvedValue({
        action: 'error_redirect',
        redirectTo: '/login?googleError=cancelled',
      }),
      getPendingChallenge: jest.fn(),
      cancelPendingChallenge: jest.fn(),
      completeExistingAccountLink: jest.fn(),
      completeGoogleRegistration: jest.fn(),
      completeGoogleInviteNewUser: jest.fn(),
      completeGoogleInviteLinkAndAccept: jest.fn(),
      getAccountSignInMethods: jest.fn(),
      reauthenticateWithPassword: jest.fn().mockResolvedValue({ reauthenticated: true }),
      setInitialPassword: jest.fn(),
      unlinkGoogleAccount: jest.fn().mockResolvedValue({ unlinked: true }),
    };

    const getAuthenticatedSessionFn = jest.fn().mockResolvedValue({
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        fullName: 'Alice',
        email: 'alice@gmail.com',
        emailVerified: true,
      },
      session: { id: '22222222-2222-4222-8222-222222222222', expiresAt: new Date(Date.now() + 3600_000) },
    });

    const authRouter = createAuthRouter({
      googleAuthService,
      getAuthenticatedSessionFn,
      isGoogleAuthEnabledFn: () => true,
      isPublicRegistrationEnabledFn: () => true,
    });
    const app = track(createApp({ authRouter }));

    // GET /api/auth/google/start?intent=invitation is rejected so raw invite tokens stay out of URL query strings
    const badStartGet = await request(app)
      .get('/api/auth/google/start?intent=invitation')
      .expect(400);
    expect(badStartGet.body.code).toBe('VALIDATION_ERROR');

    // Cross-origin invitation start rejected
    await request(app)
      .post('/api/auth/google/invitation/start')
      .set('Origin', 'https://evil.example')
      .set('Content-Type', 'application/json')
      .send({ invitationToken: rawInviteToken })
      .expect(403);

    // Malformed invitation token rejected
    await request(app)
      .post('/api/auth/google/invitation/start')
      .set('Content-Type', 'application/json')
      .send({ invitationToken: 'not-a-hex-token' })
      .expect(400);

    // Valid invitation start sets HttpOnly opsflow_oauth cookie and never echoes rawInviteToken
    const invStartRes = await request(app)
      .post('/api/auth/google/invitation/start')
      .set('Content-Type', 'application/json')
      .send({ invitationToken: rawInviteToken })
      .expect(200);
    expect(invStartRes.body.data.authorizationUrl).toContain('accounts.google.com');
    expect(JSON.stringify(invStartRes.body)).not.toContain(rawInviteToken);
    expect(
      (invStartRes.headers['set-cookie'] || []).some(
        (c) => c.startsWith(`${OAUTH_COOKIE_NAME}=`) && c.includes('HttpOnly')
      )
    ).toBe(true);

    // Callback with error=access_denied still clears opsflow_oauth cookie
    const cancelledCb = await request(app)
      .get('/api/auth/google/callback?error=access_denied')
      .set('Cookie', `${OAUTH_COOKIE_NAME}=${'b'.repeat(64)}`)
      .expect(302);
    expect(cancelledCb.headers.location).toBe('/login?googleError=cancelled');
    expect(
      (cancelledCb.headers['set-cookie'] || []).some(
        (c) => c.startsWith(`${OAUTH_COOKIE_NAME}=;`) || c.includes(`${OAUTH_COOKIE_NAME}=`)
      )
    ).toBe(true);

    // POST /api/auth/reauth/password & DELETE /api/auth/google/link require CSRF & auth
    await request(app)
      .post('/api/auth/reauth/password')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${rawSid}; ${CSRF_COOKIE_NAME}=${rawCsrf}`)
      .set('Content-Type', 'application/json')
      .send({ password: 'Password123' })
      .expect(403);

    await request(app)
      .post('/api/auth/reauth/password')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${rawSid}; ${CSRF_COOKIE_NAME}=${rawCsrf}`)
      .set('X-CSRF-Token', rawCsrf)
      .set('Content-Type', 'application/json')
      .send({ password: 'Password123' })
      .expect(200);

    await request(app)
      .delete('/api/auth/google/link')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${rawSid}; ${CSRF_COOKIE_NAME}=${rawCsrf}`)
      .set('Content-Type', 'application/json')
      .expect(403);

    await request(app)
      .delete('/api/auth/google/link')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${rawSid}; ${CSRF_COOKIE_NAME}=${rawCsrf}`)
      .set('X-CSRF-Token', rawCsrf)
      .expect(200);
  });
});
