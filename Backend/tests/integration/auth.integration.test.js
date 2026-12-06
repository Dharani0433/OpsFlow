import crypto from 'crypto';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { createRateLimiter } from '../../src/middleware/rateLimiter.js';
import { disconnectDatabase } from '../../src/config/database.js';
import { setupTestDatabase, disconnectTestDatabase } from './helpers/testDatabase.js';
import {
  cleanTrackedRecords,
  verifyNoUnexpectedPreExistingRecords,
  verifyAllTablesEmpty,
  trackRecord,
} from './helpers/cleanup.js';
import { createVerificationService } from '../../src/services/verification.service.js';
import { registerOrganization } from '../../src/services/registration.service.js';
import {
  createAuthService,
  AUTH_ERROR_CODES,
  SESSION_DURATION_MS,
} from '../../src/services/auth.service.js';
import { revokeAllUserSessions, lockUserRowForAuth } from '../../src/services/session.service.js';
import { hashPassword } from '../../src/utils/password.js';
import { generateToken, hashToken } from '../../src/utils/token.js';
import { SESSION_COOKIE_NAME, CSRF_COOKIE_NAME } from '../../src/middleware/auth.middleware.js';

function uniqueTag() {
  return crypto.randomBytes(4).toString('hex').toLowerCase();
}

function getCookie(setCookieHeaders, name) {
  for (const h of setCookieHeaders || []) {
    if (h.startsWith(`${name}=`)) {
      return h.split(';')[0].slice(name.length + 1);
    }
  }
  return null;
}

describe('Login, Session & CSRF PostgreSQL Integration Tests (B6)', () => {
  let prisma;
  let app;
  let limiters = [];

  beforeAll(async () => {
    prisma = await setupTestDatabase();
    await verifyNoUnexpectedPreExistingRecords(prisma);

    const regLimiter = createRateLimiter({ name: 'int-auth-reg', windowMs: 60000, limit: 50 });
    const verifyLimiter = createRateLimiter({ name: 'int-auth-ver', windowMs: 60000, limit: 50 });
    const resendLimiter = createRateLimiter({ name: 'int-auth-res', windowMs: 60000, limit: 50 });
    const loginLimiter = createRateLimiter({ name: 'int-auth-log', windowMs: 60000, limit: 50 });
    const logoutLimiter = createRateLimiter({ name: 'int-auth-out', windowMs: 60000, limit: 50 });
    limiters = [regLimiter, verifyLimiter, resendLimiter, loginLimiter, logoutLimiter];

    app = createApp({
      registrationRateLimiter: regLimiter,
      verifyEmailRateLimiter: verifyLimiter,
      resendVerificationRateLimiter: resendLimiter,
      loginRateLimiter: loginLimiter,
      logoutRateLimiter: logoutLimiter,
    });
  });

  afterEach(async () => {
    await cleanTrackedRecords(prisma);
  });

  afterAll(async () => {
    for (const limiter of limiters) {
      limiter?.shutdown?.();
    }
    await cleanTrackedRecords(prisma);
    await verifyAllTablesEmpty(prisma);
    await disconnectDatabase();
    await disconnectTestDatabase();
  });

  async function registerAndOptionallyVerify({ tag, verify = true }) {
    const email = `auth.${tag}@example.test`;
    const password = `  OpsFlow-Auth-${tag}!  `;

    const reg = await registerOrganization({
      companyName: `Auth Org ${tag}`,
      fullName: `Auth User ${tag}`,
      email,
      password,
      confirmPassword: password,
      acceptTerms: true,
    });

    trackRecord('users', reg.user.id);
    trackRecord('organizations', reg.organization.id);
    const membership = await prisma.membership.findUnique({
      where: {
        userId_organizationId: { userId: reg.user.id, organizationId: reg.organization.id },
      },
    });
    if (membership) trackRecord('memberships', membership.id);

    if (verify) {
      let capturedUrl = '';
      const verifier = createVerificationService({
        prisma,
        sendVerificationEmailFn: async ({ verificationUrl }) => {
          capturedUrl = verificationUrl;
          return { delivered: true, messageId: 'm1', transportMode: 'spy' };
        },
      });
      await verifier.resendVerificationEmail(email);
      const token = new URL(capturedUrl).searchParams.get('token');
      await verifier.verifyEmailToken(token);
    }

    return { user: reg.user, email, password };
  }

  test('full auth journey: unverified rejection, verified login (24h & 30d), /me, CSRF-enforced logout, and cross-user isolation', async () => {
    const tagA = uniqueTag();
    const { user: userA, email: emailA, password: passwordA } = await registerAndOptionallyVerify({
      tag: tagA,
      verify: false,
    });

    // 1. Unverified user: wrong password -> 401; right password -> 403 EMAIL_NOT_VERIFIED
    const wrongUnverified = await request(app)
      .post('/api/auth/login')
      .send({ email: emailA, password: 'WrongPassword!' });
    expect(wrongUnverified.status).toBe(401);
    expect(wrongUnverified.body.code).toBe('INVALID_CREDENTIALS');

    const rightUnverified = await request(app)
      .post('/api/auth/login')
      .send({ email: emailA, password: passwordA });
    expect(rightUnverified.status).toBe(403);
    expect(rightUnverified.body.code).toBe('EMAIL_NOT_VERIFIED');
    expect(await prisma.session.count({ where: { userId: userA.id } })).toBe(0);

    // Verify User A now
    let capturedUrl = '';
    const verifier = createVerificationService({
      prisma,
      sendVerificationEmailFn: async ({ verificationUrl }) => {
        capturedUrl = verificationUrl;
        return { delivered: true, messageId: 'm2', transportMode: 'spy' };
      },
    });
    await verifier.resendVerificationEmail(emailA);
    await verifier.verifyEmailToken(new URL(capturedUrl).searchParams.get('token'));

    // 2. Login User A with rememberMe: false (24h) and verify hashed session storage
    const loginA = await request(app)
      .post('/api/auth/login')
      .send({ email: emailA.toUpperCase(), password: passwordA, rememberMe: false });
    expect(loginA.status).toBe(200);
    const sidA = getCookie(loginA.headers['set-cookie'], SESSION_COOKIE_NAME);
    const csrfA = getCookie(loginA.headers['set-cookie'], CSRF_COOKIE_NAME);
    expect(sidA).toMatch(/^[a-f0-9]{64}$/);
    expect(csrfA).toMatch(/^[a-f0-9]{64}$/);

    const dbSessionA = await prisma.session.findUnique({
      where: { tokenHash: hashToken(sidA) },
    });
    expect(dbSessionA).not.toBeNull();
    trackRecord('sessions', dbSessionA.id);
    const ttlA = dbSessionA.expiresAt.getTime() - dbSessionA.createdAt.getTime();
    expect(ttlA).toBe(SESSION_DURATION_MS.standard);

    // 3. Login User B with rememberMe: true (30d) for cross-user session isolation
    const { user: userB, email: emailB, password: passwordB } = await registerAndOptionallyVerify({
      tag: uniqueTag(),
      verify: true,
    });
    const loginB = await request(app)
      .post('/api/auth/login')
      .send({ email: emailB, password: passwordB, rememberMe: true });
    expect(loginB.status).toBe(200);
    const sidB = getCookie(loginB.headers['set-cookie'], SESSION_COOKIE_NAME);
    const dbSessionB = await prisma.session.findUnique({
      where: { tokenHash: hashToken(sidB) },
    });
    trackRecord('sessions', dbSessionB.id);
    expect(dbSessionB.expiresAt.getTime() - dbSessionB.createdAt.getTime()).toBe(
      SESSION_DURATION_MS.rememberMe
    );

    // 4. GET /api/auth/me works for User A
    const meA = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [`${SESSION_COOKIE_NAME}=${sidA}`]);
    expect(meA.status).toBe(200);
    expect(meA.body.data.user.id).toBe(userA.id);

    // 5. Logout User A requires CSRF and revokes ONLY User A's session
    const logoutBlocked = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', [`${SESSION_COOKIE_NAME}=${sidA}; ${CSRF_COOKIE_NAME}=${csrfA}`]);
    expect(logoutBlocked.status).toBe(403);

    const logoutOk = await request(app)
      .post('/api/auth/logout')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [`${SESSION_COOKIE_NAME}=${sidA}; ${CSRF_COOKIE_NAME}=${csrfA}`])
      .set('X-CSRF-Token', csrfA);
    expect(logoutOk.status).toBe(200);

    // Revoked session rejected across /me and /logout, while User B remains unaffected
    const meAAfter = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [`${SESSION_COOKIE_NAME}=${sidA}`]);
    expect(meAAfter.status).toBe(401);

    const logoutAAfter = await request(app)
      .post('/api/auth/logout')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', [`${SESSION_COOKIE_NAME}=${sidA}; ${CSRF_COOKIE_NAME}=${csrfA}`])
      .set('X-CSRF-Token', csrfA);
    expect(logoutAAfter.status).toBe(401);

    const meBStillActive = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [`${SESSION_COOKIE_NAME}=${sidB}`]);
    expect(meBStillActive.status).toBe(200);
    expect(meBStillActive.body.data.user.id).toBe(userB.id);
  });

  test('exact session expiry boundary (now >= expiresAt) is rejected and concurrent password-reset revokes/blocks stale sessions', async () => {
    const tag = uniqueTag();
    const { user, email, password } = await registerAndOptionallyVerify({ tag, verify: true });

    // Expiry boundary test
    const createdAt = new Date('2026-12-06T00:00:00.000Z');
    const expiresAt = new Date('2026-12-07T00:00:00.000Z');
    const rawExpiredToken = generateToken();
    const expiredSession = await prisma.session.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(rawExpiredToken),
        createdAt,
        expiresAt,
      },
    });
    trackRecord('sessions', expiredSession.id);

    const authSvcAtBoundary = createAuthService({ prisma, nowFn: () => expiresAt });
    await expect(authSvcAtBoundary.getAuthenticatedSession(rawExpiredToken)).rejects.toMatchObject({
      code: AUTH_ERROR_CODES.UNAUTHENTICATED,
      statusCode: 401,
    });

    // Concurrency coordination between login and password reset using lockUserRowForAuth + revokeAllUserSessions
    const authSvc = createAuthService({ prisma });
    const newHash = await hashPassword(`NewPass-${tag}!`);

    const [loginOutcome, resetOutcome] = await Promise.allSettled([
      authSvc.loginUser({ email, password, rememberMe: false }),
      prisma.$transaction(async (tx) => {
        await lockUserRowForAuth(tx, user.id);
        await tx.user.update({ where: { id: user.id }, data: { passwordHash: newHash } });
        return revokeAllUserSessions(user.id, { tx });
      }),
    ]);

    expect(resetOutcome.status).toBe('fulfilled');

    // Track any created sessions so cleanup leaves 0 rows
    const userSessions = await prisma.session.findMany({ where: { userId: user.id } });
    for (const s of userSessions) trackRecord('sessions', s.id);

    // No unrevoked session created from the old password can remain valid after password reset finishes
    const activeSessions = await prisma.session.findMany({
      where: { userId: user.id, revokedAt: null },
    });
    if (loginOutcome.status === 'fulfilled') {
      // Login committed first -> password reset acquired row lock next and revoked the newly issued session
      expect(activeSessions).toHaveLength(0);
    } else {
      // Password reset committed first -> login saw changed passwordHash under lock and refused to issue a session
      expect(loginOutcome.reason.code).toBe(AUTH_ERROR_CODES.INVALID_CREDENTIALS);
      expect(activeSessions).toHaveLength(0);
    }

    // Unknown user login triggers dummy Argon2id hash cleanly and returns uniform 401
    const unknownLoginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: `nonexistent.${tag}@example.test`, password: 'SomePassword123!' });
    expect(unknownLoginRes.status).toBe(401);
    expect(unknownLoginRes.body.code).toBe('INVALID_CREDENTIALS');
  });
});
