import { jest } from '@jest/globals';
import crypto from 'node:crypto';
import request from 'supertest';
import {
  setupTestDatabase,
  disconnectTestDatabase,
  getTestPrismaClient,
} from './helpers/testDatabase.js';
import {
  trackRecord,
  verifyNoUnexpectedPreExistingRecords,
  cleanTrackedRecords,
  verifyAllTablesEmpty,
} from './helpers/cleanup.js';
import { createAuthService } from '../../src/services/auth.service.js';
import { createWorkspaceService } from '../../src/services/workspace.service.js';
import { setWorkspaceMembershipResolver } from '../../src/contracts/workspaceAuth.contract.js';
import { createGoogleAuthService, GOOGLE_AUTH_ERROR_CODES } from '../../src/services/googleAuth.service.js';
import { createApp } from '../../src/app.js';
import { createAuthRouter } from '../../src/routes/auth.routes.js';
import { SESSION_COOKIE_NAME, CSRF_COOKIE_NAME } from '../../src/middleware/auth.middleware.js';
import { generateToken, hashToken } from '../../src/utils/token.js';

describe('OpsFlow v1.2.0 — Google Auth & Nullable Password PostgreSQL Integration Tests', () => {
  let prisma;
  const apps = [];

  beforeAll(async () => {
    prisma = await setupTestDatabase();
    await verifyNoUnexpectedPreExistingRecords(prisma);
  });

  afterEach(async () => {
    while (apps.length > 0) {
      apps.pop()?.locals?.shutdownRateLimiters?.();
    }
    await cleanTrackedRecords(prisma);
  });

  afterAll(async () => {
    await verifyAllTablesEmpty(prisma);
    await disconnectTestDatabase();
  });

  test('Google-only registration, replay race protection, nullable password login rejection, initial password setup, unlink guard, and tenant-isolated workspaces', async () => {
    const fixedNow = new Date();
    const oidcIdentity = {
      subject: `google-sub-${crypto.randomBytes(6).toString('hex')}`,
      email: 'google.owner.int@gmail.com',
      emailVerified: true,
      emailAuthority: true,
      fullName: 'Google Integration Owner',
    };

    const oidcMock = {
      isConfigured: () => true,
      buildAuthorizationUrl: ({ state }) =>
        `https://accounts.google.com/o/oauth2/v2/auth?state=${state}`,
      exchangeCodeAndVerify: jest.fn().mockResolvedValue(oidcIdentity),
    };

    const googleEnv = {
      NODE_ENV: 'test',
      FRONTEND_URL: 'http://localhost:3000',
      GOOGLE_CLIENT_ID: 'int-client-id',
      GOOGLE_CLIENT_SECRET: 'int-client-secret',
      GOOGLE_REDIRECT_URI: 'http://localhost:3000/api/auth/google/callback',
      PUBLIC_REGISTRATION_ENABLED: true,
    };

    const gSvc = createGoogleAuthService({
      prisma,
      envConfig: googleEnv,
      oidcService: oidcMock,
      nowFn: () => new Date(),
    });

    // 1. Start OAuth flow -> challenge stored in PostgreSQL oauth_challenges
    const started = await gSvc.startOAuthFlow({ intent: 'register' });
    const stateParam = new URL(started.authorizationUrl).searchParams.get('state');
    const createdChallenge = await prisma.oAuthChallenge.findUnique({
      where: { tokenHash: hashToken(stateParam) },
    });
    expect(createdChallenge).toBeTruthy();
    expect(createdChallenge.codeVerifier).toBeTruthy();
    trackRecord('oAuthChallenges', createdChallenge.id);

    // 2. Concurrent /callback replay protection in real PostgreSQL
    const [r1, r2] = await Promise.all([
      gSvc.handleOAuthCallback({
        code: 'google-code-once',
        state: stateParam,
        browserNonce: started.browserNonce,
      }),
      gSvc.handleOAuthCallback({
        code: 'google-code-once',
        state: stateParam,
        browserNonce: started.browserNonce,
      }),
    ]);

    const actions = [r1.action, r2.action].sort();
    expect(actions).toEqual(['error_redirect', 'pending_redirect']);
    const pendingRes = r1.action === 'pending_redirect' ? r1 : r2;

    const consumedChallenge = await prisma.oAuthChallenge.findUnique({
      where: { id: createdChallenge.id },
    });
    expect(consumedChallenge.codeVerifier).toBeNull();
    expect(consumedChallenge.usedAt).toBeInstanceOf(Date);

    // Track newly created pending challenge
    const [pendingTok] = pendingRes.pendingCookieValue.split('.');
    const pendingDbRow = await prisma.oAuthChallenge.findUnique({
      where: { tokenHash: hashToken(pendingTok) },
    });
    trackRecord('oAuthChallenges', pendingDbRow.id);

    // 3. Complete Google-only organization registration in PostgreSQL (passwordHash = null, emailVerifiedAt != null)
    const regOut = await gSvc.completeGoogleRegistration({
      rawPendingCookie: pendingRes.pendingCookieValue,
      companyName: 'Google Int Labs',
      fullName: 'Google Integration Owner',
    });

    trackRecord('users', regOut.user.id);
    trackRecord('organizations', regOut.organization.id);
    trackRecord('memberships', regOut.membership.id);
    trackRecord('sessions', regOut.session.id);

    const extId = await prisma.externalIdentity.findUnique({
      where: {
        userId_provider: { userId: regOut.user.id, provider: 'GOOGLE' },
      },
    });
    trackRecord('externalIdentities', extId.id);

    const dbUser = await prisma.user.findUnique({ where: { id: regOut.user.id } });
    expect(dbUser.passwordHash).toBeNull();
    expect(dbUser.emailVerifiedAt).toBeInstanceOf(Date);

    // 4. Attempting password login as Google-only user fails uniformly (401, no 500)
    const authService = createAuthService({ prisma });
    await expect(
      authService.loginUser({ email: dbUser.email, password: 'WrongPassword123' })
    ).rejects.toMatchObject({ statusCode: 401, code: 'INVALID_CREDENTIALS' });

    // 5. Workspace authorization works cleanly for Google-authenticated session (and fails closed if suspended)
    const wsService = createWorkspaceService({ prisma });
    setWorkspaceMembershipResolver(wsService.resolveWorkspaceMembership);

    const authRouter = createAuthRouter({
      googleAuthService: gSvc,
      getAuthenticatedSessionFn: authService.getAuthenticatedSession,
      isGoogleAuthEnabledFn: () => true,
      isPublicRegistrationEnabledFn: () => true,
    });
    const app = createApp({
      authRouter,
      getAuthenticatedSessionFn: authService.getAuthenticatedSession,
      resolveMembershipFn: wsService.resolveWorkspaceMembership,
    });
    apps.push(app);

    const cookieHeader = `${SESSION_COOKIE_NAME}=${regOut.sessionToken}; ${CSRF_COOKIE_NAME}=${regOut.csrfToken}`;

    const wsListRes = await request(app)
      .get('/api/workspaces')
      .set('Cookie', cookieHeader)
      .expect(200);
    expect(wsListRes.body.data.workspaces).toHaveLength(1);
    expect(wsListRes.body.data.workspaces[0].organization.id).toBe(regOut.organization.id);

    // Unlinking Google before setting password is rejected (LAST_AUTH_METHOD)
    await request(app)
      .delete('/api/auth/google/link')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', regOut.csrfToken)
      .expect(400);

    // Setting initial OpsFlow password succeeds with recent Google reauth + CSRF
    await request(app)
      .post('/api/auth/account/password')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', regOut.csrfToken)
      .set('Content-Type', 'application/json')
      .send({ newPassword: 'OpsFlowPassword123!', confirmPassword: 'OpsFlowPassword123!' })
      .expect(200);

    // Password login now succeeds alongside Google
    const pwLogin = await authService.loginUser({
      email: dbUser.email,
      password: 'OpsFlowPassword123!',
    });
    trackRecord('sessions', pwLogin.session.id);

    // Now disconnecting Google succeeds because user has password
    await request(app)
      .delete('/api/auth/google/link')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', regOut.csrfToken)
      .expect(200);

    const afterUnlinkExt = await prisma.externalIdentity.findUnique({
      where: { userId_provider: { userId: regOut.user.id, provider: 'GOOGLE' } },
    });
    expect(afterUnlinkExt).toBeNull();

    // Suspend membership -> workspace access rejected 403
    await prisma.membership.update({
      where: { id: regOut.membership.id },
      data: { status: 'SUSPENDED' },
    });
    await request(app)
      .get('/api/workspaces/current')
      .set('Cookie', cookieHeader)
      .set('X-Organization-Id', regOut.organization.id)
      .expect(403);

    // Suspended user accepting an invitation to the same org via OAuth callback fails closed without restoring or escalating
    const rawSusInviteToken = generateToken();
    const invStart = await prisma.invitation.create({
      data: {
        organizationId: regOut.organization.id,
        invitedByMembershipId: regOut.membership.id,
        email: dbUser.email,
        role: 'DEVELOPER',
        tokenHash: hashToken(rawSusInviteToken),
        status: 'PENDING',
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });
    trackRecord('invitations', invStart.id);

    const susInvStart = await gSvc.startOAuthFlow({
      intent: 'invitation',
      invitationToken: rawSusInviteToken,
    });
    const susInvState = new URL(susInvStart.authorizationUrl).searchParams.get('state');
    const susChallengeRow = await prisma.oAuthChallenge.findUnique({
      where: { tokenHash: hashToken(susInvState) },
    });
    trackRecord('oAuthChallenges', susChallengeRow.id);

    const susInvOutcome = await gSvc.handleOAuthCallback({
      code: 'google-code-suspended',
      state: susInvState,
      browserNonce: susInvStart.browserNonce,
    });
    expect(susInvOutcome.action).toBe('pending_redirect');
    expect(susInvOutcome.redirectTo).toBe('/accept-invitation?googleAction=link');
    const [susPendingTok] = susInvOutcome.pendingCookieValue.split('.');
    const susPendingRow = await prisma.oAuthChallenge.findUnique({
      where: { tokenHash: hashToken(susPendingTok) },
    });
    trackRecord('oAuthChallenges', susPendingRow.id);

    await expect(
      gSvc.completeGoogleInviteLinkAndAccept({
        rawPendingCookie: susInvOutcome.pendingCookieValue,
        password: 'OpsFlowPassword123!',
      })
    ).rejects.toMatchObject({ code: GOOGLE_AUTH_ERROR_CODES.CONFLICT, statusCode: 409 });
    const freshInvite = await prisma.invitation.findUnique({ where: { id: invStart.id } });
    expect(freshInvite.status).toBe('PENDING');

    // Google-authenticated session logout revokes session in PostgreSQL and rejects subsequent protected calls
    await request(app)
      .post('/api/auth/logout')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', regOut.csrfToken)
      .set('Content-Type', 'application/json')
      .send({})
      .expect(200);

    const revokedSessionRow = await prisma.session.findUnique({ where: { id: regOut.session.id } });
    expect(revokedSessionRow.revokedAt).toBeInstanceOf(Date);

    await request(app).get('/api/auth/account/methods').set('Cookie', cookieHeader).expect(401);
    await request(app).get('/api/workspaces').set('Cookie', cookieHeader).expect(401);

    const staleExpiredChallenge = await prisma.oAuthChallenge.create({
      data: {
        tokenHash: hashToken(generateToken()),
        browserNonceHash: hashToken(generateToken()),
        purpose: 'OAUTH_LOGIN',
        createdAt: new Date(Date.now() - 120_000),
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    // cleanupStaleChallenges runs cleanly during startOAuthFlow and removes expired challenges
    const nextStart = await gSvc.startOAuthFlow({ intent: 'login' });
    const nextState = new URL(nextStart.authorizationUrl).searchParams.get('state');
    const nextChallengeRow = await prisma.oAuthChallenge.findUnique({
      where: { tokenHash: hashToken(nextState) },
    });
    trackRecord('oAuthChallenges', nextChallengeRow.id);
    const goneExpired = await prisma.oAuthChallenge.findUnique({
      where: { id: staleExpiredChallenge.id },
    });
    expect(goneExpired).toBeNull();

    // Ensure suspended membership stayed SUSPENDED and role remained OWNER
    const freshMembership = await prisma.membership.findUnique({
      where: { id: regOut.membership.id },
    });
    expect(freshMembership.status).toBe('SUSPENDED');
    expect(freshMembership.role).toBe('OWNER');
  });

  test('concurrent account linking race condition is prevented atomically and duplicate Google subject across users fails closed', async () => {
    const now = new Date();
    const sharedSub = `google-race-${crypto.randomBytes(6).toString('hex')}`;
    const userA = await prisma.user.create({
      data: {
        fullName: 'Race Alice',
        email: 'race.alice@gmail.com',
        passwordHash: '$argon2id$v=19$m=65536,t=3,p=4$dGVzdHNhbHR0ZXN0c2FsdA$hashhashhash',
        emailVerifiedAt: now,
      },
    });
    trackRecord('users', userA.id);

    const userB = await prisma.user.create({
      data: {
        fullName: 'Race Bob',
        email: 'race.bob@gmail.com',
        passwordHash: '$argon2id$v=19$m=65536,t=3,p=4$dGVzdHNhbHR0ZXN0c2FsdA$hashhashhash',
        emailVerifiedAt: now,
      },
    });
    trackRecord('users', userB.id);

    const challengeA = generateToken();
    const nonceA = generateToken();
    const pendingRowA = await prisma.oAuthChallenge.create({
      data: {
        tokenHash: hashToken(challengeA),
        browserNonceHash: hashToken(nonceA),
        purpose: 'PENDING_LINK_EXISTING_ACCOUNT',
        targetUserId: userA.id,
        googleSubject: sharedSub,
        googleEmail: userA.email,
        emailAuthority: true,
        createdAt: now,
        expiresAt: new Date(now.getTime() + 600_000),
      },
    });
    trackRecord('oAuthChallenges', pendingRowA.id);

    const gRaceSvc = createGoogleAuthService({
      prisma,
      envConfig: {
        NODE_ENV: 'test',
        FRONTEND_URL: 'http://localhost:3000',
        GOOGLE_CLIENT_ID: 'race-client',
        GOOGLE_CLIENT_SECRET: 'race-secret',
        GOOGLE_REDIRECT_URI: 'http://localhost:3000/api/auth/google/callback',
        PUBLIC_REGISTRATION_ENABLED: true,
      },
      oidcService: { isConfigured: () => true },
      verifyPasswordFn: async () => true,
      nowFn: () => new Date(),
    });

    const cookieA = `${challengeA}.${nonceA}`;
    const settled = await Promise.allSettled([
      gRaceSvc.completeExistingAccountLink({ rawPendingCookie: cookieA, password: 'ValidPassword1' }),
      gRaceSvc.completeExistingAccountLink({ rawPendingCookie: cookieA, password: 'ValidPassword1' }),
    ]);

    const fulfilled = settled.filter((s) => s.status === 'fulfilled');
    const rejected = settled.filter((s) => s.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    trackRecord('sessions', fulfilled[0].value.session.id);

    const extA = await prisma.externalIdentity.findUnique({
      where: { userId_provider: { userId: userA.id, provider: 'GOOGLE' } },
    });
    expect(extA).toBeTruthy();
    trackRecord('externalIdentities', extA.id);

    // Second user attempting to link the same Google subject fails closed with CONFLICT
    const challengeB = generateToken();
    const nonceB = generateToken();
    const pendingRowB = await prisma.oAuthChallenge.create({
      data: {
        tokenHash: hashToken(challengeB),
        browserNonceHash: hashToken(nonceB),
        purpose: 'PENDING_LINK_EXISTING_ACCOUNT',
        targetUserId: userB.id,
        googleSubject: sharedSub,
        googleEmail: userB.email,
        emailAuthority: true,
        createdAt: now,
        expiresAt: new Date(now.getTime() + 600_000),
      },
    });
    trackRecord('oAuthChallenges', pendingRowB.id);

    await expect(
      gRaceSvc.completeExistingAccountLink({
        rawPendingCookie: `${challengeB}.${nonceB}`,
        password: 'ValidPassword1',
      })
    ).rejects.toMatchObject({ code: GOOGLE_AUTH_ERROR_CODES.CONFLICT, statusCode: 409 });
  });
});
