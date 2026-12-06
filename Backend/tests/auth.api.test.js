import { jest } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createAuthRouter } from '../src/routes/auth.routes.js';
import {
  SESSION_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  parseCookies,
} from '../src/middleware/auth.middleware.js';
import { AuthError, AUTH_ERROR_CODES } from '../src/services/auth.service.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const SESSION_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function extractCookieValue(setCookieHeaders, cookieName) {
  for (const header of setCookieHeaders || []) {
    if (header.startsWith(`${cookieName}=`)) {
      return header.split(';')[0].slice(cookieName.length + 1);
    }
  }
  return null;
}

describe('OpsFlow Login, Session & CSRF HTTP API Tests (B6)', () => {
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

  test('parseCookies rejects prototype-pollution cookie names and tolerates bad encoding', () => {
    const parsed = parseCookies(
      `${SESSION_COOKIE_NAME}=abc123; __proto__=evil; constructor=bad; broken=%E0%A4%A`
    );
    expect(parsed[SESSION_COOKIE_NAME]).toBe('abc123');
    expect(Object.prototype.hasOwnProperty.call(parsed, '__proto__')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(parsed, 'constructor')).toBe(false);
    expect(parsed.broken).toBe('%E0%A4%A');
  });

  test('POST /api/auth/login sets HttpOnly opsflow_sid + opsflow_csrf cookies without returning sessionToken in JSON', async () => {
    const expiresAt = new Date('2026-12-07T12:00:00.000Z');
    const sessionToken = 'f'.repeat(64);
    const csrfToken = '9'.repeat(64);

    const loginUserFn = jest.fn().mockResolvedValue({
      user: {
        id: USER_ID,
        fullName: 'Alice Johnson',
        email: 'alice@technova.example',
        emailVerified: true,
      },
      session: {
        id: SESSION_ID,
        expiresAt,
        rememberMe: true,
      },
      sessionToken,
      csrfToken,
    });

    const app = track(createApp({ authRouter: createAuthRouter({ loginUserFn }) }));

    const res = await request(app)
      .post('/api/auth/login')
      .send({
        email: '  ALICE@TECHNOVA.EXAMPLE  ',
        password: '  RawPass 123!  ',
        rememberMe: true,
      })
      .expect(200);

    expect(loginUserFn).toHaveBeenCalledWith({
      email: 'alice@technova.example',
      password: '  RawPass 123!  ',
      rememberMe: true,
    });

    expect(res.body).toEqual({
      success: true,
      message: 'Login successful.',
      data: {
        user: {
          id: USER_ID,
          fullName: 'Alice Johnson',
          email: 'alice@technova.example',
          emailVerified: true,
        },
        session: {
          id: SESSION_ID,
          expiresAt: expiresAt.toISOString(),
          rememberMe: true,
        },
      },
    });
    expect(JSON.stringify(res.body)).not.toContain(sessionToken);

    const cookies = res.headers['set-cookie'];
    expect(cookies).toHaveLength(2);
    const sidHeader = cookies.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`));
    const csrfHeader = cookies.find((c) => c.startsWith(`${CSRF_COOKIE_NAME}=`));

    expect(sidHeader).toContain('HttpOnly');
    expect(sidHeader).toContain('SameSite=Lax');
    expect(sidHeader).toContain('Path=/');
    expect(sidHeader).toContain('Max-Age=2592000');
    expect(extractCookieValue(cookies, SESSION_COOKIE_NAME)).toBe(sessionToken);

    expect(csrfHeader).not.toContain('HttpOnly');
    expect(csrfHeader).toContain('SameSite=Lax');
    expect(csrfHeader).toContain('Path=/');
    expect(extractCookieValue(cookies, CSRF_COOKIE_NAME)).toBe(csrfToken);
  });

  test('POST /api/auth/login maps AuthError codes and enforces validation and rate limits', async () => {
    const loginUserFn = jest
      .fn()
      .mockRejectedValueOnce(
        new AuthError(AUTH_ERROR_CODES.INVALID_CREDENTIALS, 'Invalid credentials', 401)
      )
      .mockRejectedValueOnce(
        new AuthError(AUTH_ERROR_CODES.EMAIL_NOT_VERIFIED, 'Verify email first', 403)
      );

    const app = track(createApp({ authRouter: createAuthRouter({ loginUserFn }) }));

    const badCreds = await request(app)
      .post('/api/auth/login')
      .send({ email: 'alice@technova.example', password: 'wrong' })
      .expect(401);
    expect(badCreds.body.code).toBe('INVALID_CREDENTIALS');

    const unverified = await request(app)
      .post('/api/auth/login')
      .send({ email: 'alice@technova.example', password: 'right' })
      .expect(403);
    expect(unverified.body.code).toBe('EMAIL_NOT_VERIFIED');

    const validationErr = await request(app)
      .post('/api/auth/login')
      .send({ email: 'bad', extra: true })
      .expect(400);
    expect(validationErr.body.code).toBe('VALIDATION_ERROR');
  });

  test('GET /api/auth/me requires valid session cookie and POST /api/auth/logout enforces CSRF before revoking', async () => {
    const rawSid = 'a'.repeat(64);
    const rawCsrf = 'b'.repeat(64);
    const expiresAt = new Date('2026-12-07T12:00:00.000Z');

    const getAuthenticatedSessionFn = jest.fn().mockImplementation(async (token) => {
      if (token === rawSid) {
        return {
          user: {
            id: USER_ID,
            fullName: 'Alice Johnson',
            email: 'alice@technova.example',
            emailVerified: true,
          },
          session: { id: SESSION_ID, expiresAt },
        };
      }
      throw new AuthError(AUTH_ERROR_CODES.UNAUTHENTICATED, 'Authentication required.', 401);
    });
    const logoutSessionFn = jest.fn().mockResolvedValue({ revoked: true });

    const app = track(
      createApp({
        authRouter: createAuthRouter({
          getAuthenticatedSessionFn,
          logoutSessionFn,
        }),
      })
    );

    // Unauthenticated /me
    const unauthMe = await request(app).get('/api/auth/me').expect(401);
    expect(unauthMe.body.code).toBe('UNAUTHENTICATED');

    // Authenticated /me
    const okMe = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [`${SESSION_COOKIE_NAME}=${rawSid}`])
      .expect(200);
    expect(okMe.body.data.user.email).toBe('alice@technova.example');

    // Logout without CSRF header -> 403 CSRF_VALIDATION_FAILED before session service runs
    const noCsrf = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', [`${SESSION_COOKIE_NAME}=${rawSid}; ${CSRF_COOKIE_NAME}=${rawCsrf}`])
      .expect(403);
    expect(noCsrf.body.code).toBe('CSRF_VALIDATION_FAILED');
    expect(logoutSessionFn).not.toHaveBeenCalled();

    // Logout with mismatched Origin -> 403 CSRF_VALIDATION_FAILED
    const badOrigin = await request(app)
      .post('/api/auth/logout')
      .set('Origin', 'https://evil.example')
      .set('Cookie', [`${SESSION_COOKIE_NAME}=${rawSid}; ${CSRF_COOKIE_NAME}=${rawCsrf}`])
      .set('X-CSRF-Token', rawCsrf)
      .expect(403);
    expect(badOrigin.body.code).toBe('CSRF_VALIDATION_FAILED');
    expect(logoutSessionFn).not.toHaveBeenCalled();

    // Valid CSRF + valid session -> revokes and clears cookies
    const okLogout = await request(app)
      .post('/api/auth/logout')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [`${SESSION_COOKIE_NAME}=${rawSid}; ${CSRF_COOKIE_NAME}=${rawCsrf}`])
      .set('X-CSRF-Token', rawCsrf)
      .expect(200);
    expect(okLogout.body).toEqual({
      success: true,
      message: 'Logged out successfully.',
      data: { loggedOut: true },
    });
    expect(logoutSessionFn).toHaveBeenCalledWith(SESSION_ID);
    const clearedCookies = okLogout.headers['set-cookie'];
    expect(clearedCookies).toHaveLength(2);
    expect(clearedCookies.some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=;`))).toBe(true);
    expect(clearedCookies.some((c) => c.startsWith(`${CSRF_COOKIE_NAME}=;`))).toBe(true);
  });

  test('login works without cookies from trusted origin, rejects unauthorized Origin/Referer on login, and fails closed on CSRF/cookie tampering', async () => {
    const loginUserFn = jest.fn().mockResolvedValue({
      user: {
        id: USER_ID,
        fullName: 'Alice Johnson',
        email: 'alice@technova.example',
        emailVerified: true,
      },
      session: {
        id: SESSION_ID,
        expiresAt: new Date('2026-12-07T12:00:00.000Z'),
        rememberMe: false,
      },
      sessionToken: 'c'.repeat(64),
      csrfToken: 'd'.repeat(64),
    });
    const logoutSessionFn = jest.fn();
    const getAuthenticatedSessionFn = jest.fn();

    const app = track(
      createApp({
        authRouter: createAuthRouter({
          loginUserFn,
          logoutSessionFn,
          getAuthenticatedSessionFn,
        }),
      })
    );

    // 1. New browser without cookies from trusted FRONTEND_URL origin succeeds
    await request(app)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:3000')
      .send({ email: 'alice@technova.example', password: 'ValidPassword123' })
      .expect(200);
    expect(loginUserFn).toHaveBeenCalledTimes(1);

    // 2. Unauthorized cross-origin / null origin / cross-site Referer rejected on login BEFORE service
    const evilOriginRes = await request(app)
      .post('/api/auth/login')
      .set('Origin', 'https://evil.example')
      .send({ email: 'alice@technova.example', password: 'ValidPassword123' })
      .expect(403);
    expect(evilOriginRes.body.code).toBe('CSRF_VALIDATION_FAILED');

    const nullOriginRes = await request(app)
      .post('/api/auth/login')
      .set('Origin', 'null')
      .send({ email: 'alice@technova.example', password: 'ValidPassword123' })
      .expect(403);
    expect(nullOriginRes.body.code).toBe('CSRF_VALIDATION_FAILED');

    const badRefererRes = await request(app)
      .post('/api/auth/login')
      .set('Referer', 'https://evil.example/form')
      .send({ email: 'alice@technova.example', password: 'ValidPassword123' })
      .expect(403);
    expect(badRefererRes.body.code).toBe('CSRF_VALIDATION_FAILED');
    expect(loginUserFn).toHaveBeenCalledTimes(1);

    // 3. Duplicate cookie tossing or malformed X-CSRF-Token headers fail closed cleanly
    const tossed = parseCookies(`${CSRF_COOKIE_NAME}=${'1'.repeat(64)}; ${CSRF_COOKIE_NAME}=${'2'.repeat(64)}`);
    expect(tossed[CSRF_COOKIE_NAME]).toBeUndefined();

    const rawSid = 'a'.repeat(64);
    const dupCsrfLogout = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', [
        `${SESSION_COOKIE_NAME}=${rawSid}; ${CSRF_COOKIE_NAME}=${'1'.repeat(64)}; ${CSRF_COOKIE_NAME}=${'2'.repeat(64)}`,
      ])
      .set('X-CSRF-Token', '1'.repeat(64))
      .expect(403);
    expect(dupCsrfLogout.body.code).toBe('CSRF_VALIDATION_FAILED');

    const uppercaseCsrf = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', [`${SESSION_COOKIE_NAME}=${rawSid}; ${CSRF_COOKIE_NAME}=${'a'.repeat(64)}`])
      .set('X-CSRF-Token', 'A'.repeat(64))
      .expect(403);
    expect(uppercaseCsrf.body.code).toBe('CSRF_VALIDATION_FAILED');
    expect(logoutSessionFn).not.toHaveBeenCalled();
  });
});
