import { jest } from '@jest/globals';
import crypto from 'node:crypto';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import {
  createGoogleOidcService,
  evaluateGoogleEmailAuthority,
  GOOGLE_OIDC_ERROR_CODES,
} from '../src/services/googleOidc.service.js';
import {
  createGoogleAuthService,
  GOOGLE_AUTH_ERROR_CODES,
  RECENT_REAUTH_MAX_AGE_MS,
} from '../src/services/googleAuth.service.js';
import { createAuthService, AUTH_ERROR_CODES } from '../src/services/auth.service.js';
import { parseEnvConfig } from '../src/config/env.js';

const USER_1 = '11111111-1111-4111-8111-111111111111';
const USER_2 = '22222222-2222-4222-8222-222222222222';
const SESSION_1 = '33333333-3333-4333-8333-333333333333';
const SESSION_2 = '44444444-4444-4444-8444-444444444444';
const ORG_1 = '55555555-5555-4555-8555-555555555555';
const INV_1 = '66666666-6666-4666-8666-666666666666';

function sha256(val) {
  return crypto.createHash('sha256').update(val, 'utf8').digest('hex');
}

function makeGoogleEnv(overrides = {}) {
  return {
    NODE_ENV: 'production',
    FRONTEND_URL: 'https://opsflow-virid-phi.vercel.app',
    GOOGLE_CLIENT_ID: '1234567890-opsflow.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'google-client-secret-test-value',
    GOOGLE_REDIRECT_URI: 'https://opsflow-virid-phi.vercel.app/api/auth/google/callback',
    PUBLIC_REGISTRATION_ENABLED: true,
    ...overrides,
  };
}

function createGooglePrismaDouble(seed = {}) {
  const state = {
    users: new Map(seed.users || []),
    organizations: new Map(seed.organizations || []),
    memberships: new Map(seed.memberships || []),
    sessions: new Map(seed.sessions || []),
    authTokens: new Map(seed.authTokens || []),
    invitations: new Map(seed.invitations || []),
    externalIdentities: new Map(seed.externalIdentities || []),
    oauthChallenges: new Map(seed.oauthChallenges || []),
    activityLogs: [],
    notifications: [],
  };

  let idSeq = 1;
  const nextUuid = () => {
    const hex = String(idSeq++).padStart(12, '0');
    return `aaaaaaaa-aaaa-4aaa-8aaa-${hex}`;
  };

  const db = {
    $queryRaw: jest.fn().mockResolvedValue([{ id: USER_1 }]),
    user: {
      findUnique: jest.fn(async ({ where }) => {
        for (const u of state.users.values()) {
          if ((where.id && u.id === where.id) || (where.email && u.email === where.email)) {
            return {
              ...u,
              externalIdentities: Array.from(state.externalIdentities.values()).filter(
                (ei) => ei.userId === u.id
              ),
            };
          }
        }
        return null;
      }),
      create: jest.fn(async ({ data }) => {
        for (const existing of state.users.values()) {
          if (existing.email === data.email) {
            const err = new Error('Unique violation');
            err.code = 'P2002';
            throw err;
          }
        }
        const id = nextUuid();
        const row = { id, createdAt: new Date(), updatedAt: new Date(), ...data };
        state.users.set(id, row);
        return { ...row };
      }),
      update: jest.fn(async ({ where, data }) => {
        const u = state.users.get(where.id);
        if (!u) return null;
        Object.assign(u, data);
        return { ...u };
      }),
    },
    organization: {
      create: jest.fn(async ({ data }) => {
        for (const org of state.organizations.values()) {
          if (org.slug === data.slug) {
            const err = new Error('Slug conflict');
            err.code = 'P2002';
            err.meta = { driverAdapterError: { cause: { constraint: { index: 'uq_organizations_slug' } } } };
            throw err;
          }
        }
        const id = nextUuid();
        const row = { id, ...data };
        state.organizations.set(id, row);
        return { ...row };
      }),
    },
    membership: {
      findUnique: jest.fn(async ({ where }) => {
        if (where.userId_organizationId) {
          for (const m of state.memberships.values()) {
            if (
              m.userId === where.userId_organizationId.userId &&
              m.organizationId === where.userId_organizationId.organizationId
            ) {
              return { ...m };
            }
          }
        }
        return null;
      }),
      create: jest.fn(async ({ data }) => {
        const id = nextUuid();
        const row = { id, ...data };
        state.memberships.set(id, row);
        return { ...row };
      }),
    },
    session: {
      findUnique: jest.fn(async ({ where }) => {
        const s = state.sessions.get(where.id);
        if (!s) return null;
        const u = state.users.get(s.userId) || null;
        return {
          ...s,
          user: u
            ? {
                ...u,
                externalIdentities: Array.from(state.externalIdentities.values()).filter(
                  (ei) => ei.userId === u.id
                ),
              }
            : null,
        };
      }),
      create: jest.fn(async ({ data }) => {
        const id = nextUuid();
        const row = { id, revokedAt: null, ...data };
        state.sessions.set(id, row);
        return { ...row };
      }),
      update: jest.fn(async ({ where, data }) => {
        const s = state.sessions.get(where.id);
        if (!s) return null;
        Object.assign(s, data);
        return { ...s };
      }),
      updateMany: jest.fn(async () => ({ count: 0 })),
    },
    authToken: {
      updateMany: jest.fn(async ({ where, data }) => {
        let count = 0;
        for (const t of state.authTokens.values()) {
          if (
            t.userId === where.userId &&
            t.type === where.type &&
            t.usedAt === null &&
            t.revokedAt === null
          ) {
            t.revokedAt = data.revokedAt;
            count += 1;
          }
        }
        return { count };
      }),
    },
    invitation: {
      findUnique: jest.fn(async ({ where }) => {
        for (const inv of state.invitations.values()) {
          if ((where.id && inv.id === where.id) || (where.tokenHash && inv.tokenHash === where.tokenHash)) {
            return { ...inv };
          }
        }
        return null;
      }),
      updateMany: jest.fn(async ({ where, data }) => {
        const inv = state.invitations.get(where.id);
        if (
          !inv ||
          inv.status !== where.status ||
          !(inv.expiresAt instanceof Date) ||
          inv.expiresAt.getTime() <= where.expiresAt.gt.getTime()
        ) {
          return { count: 0 };
        }
        Object.assign(inv, data);
        return { count: 1 };
      }),
    },
    externalIdentity: {
      findUnique: jest.fn(async ({ where }) => {
        if (where.provider_providerSubject) {
          for (const ei of state.externalIdentities.values()) {
            if (
              ei.provider === where.provider_providerSubject.provider &&
              ei.providerSubject === where.provider_providerSubject.providerSubject
            ) {
              return { ...ei };
            }
          }
        }
        if (where.userId_provider) {
          for (const ei of state.externalIdentities.values()) {
            if (
              ei.userId === where.userId_provider.userId &&
              ei.provider === where.userId_provider.provider
            ) {
              return { ...ei };
            }
          }
        }
        return null;
      }),
      create: jest.fn(async ({ data }) => {
        for (const ei of state.externalIdentities.values()) {
          if (
            (ei.provider === data.provider && ei.providerSubject === data.providerSubject) ||
            (ei.userId === data.userId && ei.provider === data.provider)
          ) {
            const err = new Error('Duplicate external identity');
            err.code = 'P2002';
            throw err;
          }
        }
        const id = nextUuid();
        const row = { id, ...data };
        state.externalIdentities.set(id, row);
        return { ...row };
      }),
      update: jest.fn(async ({ where, data }) => {
        const ei = state.externalIdentities.get(where.id);
        if (!ei) return null;
        Object.assign(ei, data);
        return { ...ei };
      }),
      deleteMany: jest.fn(async ({ where }) => {
        let count = 0;
        for (const [k, ei] of state.externalIdentities.entries()) {
          if (ei.userId === where.userId && ei.provider === where.provider) {
            state.externalIdentities.delete(k);
            count += 1;
          }
        }
        return { count };
      }),
    },
    oAuthChallenge: {
      findMany: jest.fn(async () => []),
      deleteMany: jest.fn(async () => ({ count: 0 })),
      findUnique: jest.fn(async ({ where }) => {
        for (const ch of state.oauthChallenges.values()) {
          if (ch.tokenHash === where.tokenHash) {
            return {
              ...ch,
              targetUser: ch.targetUserId ? state.users.get(ch.targetUserId) || null : null,
              invitation: ch.invitationId ? state.invitations.get(ch.invitationId) || null : null,
            };
          }
        }
        return null;
      }),
      create: jest.fn(async ({ data }) => {
        const id = nextUuid();
        const row = { id, usedAt: null, ...data };
        state.oauthChallenges.set(id, row);
        return { ...row };
      }),
      updateMany: jest.fn(async ({ where, data }) => {
        let count = 0;
        for (const ch of state.oauthChallenges.values()) {
          if (
            (where.id === undefined || ch.id === where.id) &&
            (where.tokenHash === undefined || ch.tokenHash === where.tokenHash) &&
            (where.browserNonceHash === undefined || ch.browserNonceHash === where.browserNonceHash) &&
            (where.usedAt === undefined || ch.usedAt === where.usedAt) &&
            (!where.expiresAt?.gt || ch.expiresAt.getTime() > where.expiresAt.gt.getTime())
          ) {
            Object.assign(ch, data);
            count += 1;
          }
        }
        return { count };
      }),
    },
    activityLog: {
      create: jest.fn(async ({ data }) => {
        state.activityLogs.push(data);
        return data;
      }),
    },
    notification: {
      create: jest.fn(async ({ data }) => {
        state.notifications.push(data);
        return data;
      }),
    },
    $transaction: jest.fn(async (cb) => cb(db)),
  };

  return { prisma: db, state };
}

describe('OpsFlow v1.2.0 — Google OIDC & Auth Service Unit Tests', () => {
  test('env validation supports optional Google OAuth, rejects partial config, and restricts redirect URI', () => {
    const baseEnv = {
      NODE_ENV: 'production',
      FRONTEND_URL: 'https://opsflow-virid-phi.vercel.app',
      DATABASE_URL: 'postgresql://opsflow_app:pw@db.example:5432/opsflow_prod?sslmode=verify-full',
      RATE_LIMIT_HASH_SECRET: 'a'.repeat(32),
      SMTP_HOST: 'smtp.gmail.com',
      SMTP_PORT: '465',
      SMTP_SECURE: 'true',
      SMTP_USER: 'opsflow0433@gmail.com',
      SMTP_PASS: 'abcdabcdabcdabcd',
      EMAIL_FROM: 'OpsFlow <opsflow0433@gmail.com>',
    };

    const disabled = parseEnvConfig(baseEnv);
    expect(disabled.GOOGLE_CLIENT_ID).toBeUndefined();

    expect(() =>
      parseEnvConfig({ ...baseEnv, GOOGLE_CLIENT_ID: 'only-id' })
    ).toThrow(/Environment configuration validation failed/);

    expect(() =>
      parseEnvConfig({
        ...baseEnv,
        GOOGLE_CLIENT_ID: 'id',
        GOOGLE_CLIENT_SECRET: 'secret',
        GOOGLE_REDIRECT_URI: 'https://evil.example/api/auth/google/callback',
      })
    ).toThrow(/Environment configuration validation failed/);

    const enabled = parseEnvConfig({
      ...baseEnv,
      GOOGLE_CLIENT_ID: 'id',
      GOOGLE_CLIENT_SECRET: 'secret',
      GOOGLE_REDIRECT_URI: 'https://opsflow-virid-phi.vercel.app/api/auth/google/callback',
      EMAIL_REPLY_TO: 'OpsFlow Support <opsflow0433@gmail.com>',
    });
    expect(enabled.GOOGLE_CLIENT_ID).toBe('id');
    expect(enabled.EMAIL_REPLY_TO).toBe('OpsFlow Support <opsflow0433@gmail.com>');
  });

  test('googleOidc.service verifies real RS256 ID tokens, distinguishes email authority, and rejects forged/replayed tokens', async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = await exportJWK(publicKey);
    jwk.kid = 'test-google-kid';
    jwk.alg = 'RS256';
    jwk.use = 'sig';

    const localJwks = createLocalJWKSet({ keys: [jwk] });
    const now = new Date('2026-12-18T12:00:00.000Z');
    const envConfig = makeGoogleEnv();
    const rawNonce = 'n'.repeat(64);
    const expectedNonceHash = sha256(rawNonce);

    const oidc = createGoogleOidcService({
      envConfig,
      jwksResolver: localJwks,
      nowFn: () => now,
      fetchFn: jest.fn(async (_url, opts) => {
        expect(String(opts.body)).toContain('grant_type=authorization_code');
        const jwt = await new SignJWT({
          nonce: rawNonce,
          email: 'Alice.Smith@gmail.com',
          email_verified: true,
          name: 'Alice Smith',
          azp: envConfig.GOOGLE_CLIENT_ID,
        })
          .setProtectedHeader({ alg: 'RS256', kid: 'test-google-kid' })
          .setIssuer('https://accounts.google.com')
          .setAudience(envConfig.GOOGLE_CLIENT_ID)
          .setSubject('google-sub-123')
          .setIssuedAt(Math.floor(now.getTime() / 1000))
          .setExpirationTime(Math.floor(now.getTime() / 1000) + 300)
          .sign(privateKey);
        return {
          ok: true,
          async json() {
            return { id_token: jwt, access_token: 'never-retained', refresh_token: 'never-retained' };
          },
        };
      }),
    });

    const authUrl = new URL(
      oidc.buildAuthorizationUrl({
        state: 's'.repeat(64),
        nonce: rawNonce,
        codeChallenge: 'pkce-challenge',
      })
    );
    expect(authUrl.searchParams.get('scope')).toBe('openid email profile');
    expect(authUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(authUrl.searchParams.get('redirect_uri')).toBe(
      'https://opsflow-virid-phi.vercel.app/api/auth/google/callback'
    );

    const identity = await oidc.exchangeCodeAndVerify({
      code: 'auth-code-1',
      codeVerifier: 'verifier-1',
      expectedNonceHash,
    });
    expect(identity).toEqual({
      subject: 'google-sub-123',
      email: 'alice.smith@gmail.com',
      emailVerified: true,
      emailAuthority: true,
      hostedDomain: null,
      fullName: 'Alice Smith',
    });

    // Authoritative Workspace vs third-party external domain checks
    expect(
      evaluateGoogleEmailAuthority({
        email: 'user@acme.com',
        email_verified: true,
        hd: 'acme.com',
      }).emailAuthority
    ).toBe(true);
    expect(
      evaluateGoogleEmailAuthority({
        email: 'external@outlook.com',
        email_verified: true,
      }).emailAuthority
    ).toBe(false);
    expect(
      evaluateGoogleEmailAuthority({
        email: 'spoof@other.com',
        email_verified: true,
        hd: 'acme.com',
      }).emailAuthority
    ).toBe(false);

    // Wrong nonce rejected fail-closed
    const wrongNonceJwt = await new SignJWT({
      nonce: 'wrong-nonce',
      email: 'alice@gmail.com',
      email_verified: true,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-google-kid' })
      .setIssuer('https://accounts.google.com')
      .setAudience(envConfig.GOOGLE_CLIENT_ID)
      .setSubject('google-sub-123')
      .setIssuedAt(Math.floor(now.getTime() / 1000))
      .setExpirationTime(Math.floor(now.getTime() / 1000) + 300)
      .sign(privateKey);

    await expect(
      oidc.verifyIdToken(wrongNonceJwt, { expectedNonceHash })
    ).rejects.toMatchObject({ code: GOOGLE_OIDC_ERROR_CODES.NONCE_MISMATCH });
  });

  test('auth.service rejects password login uniformly when user.passwordHash is null (Google-only)', async () => {
    const verifyPasswordFn = jest.fn().mockResolvedValue(false);
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: USER_1,
          fullName: 'Google Only',
          email: 'googleonly@gmail.com',
          passwordHash: null,
          emailVerifiedAt: new Date(),
        }),
      },
    };
    const authService = createAuthService({ prisma, verifyPasswordFn });

    await expect(
      authService.loginUser({ email: 'googleonly@gmail.com', password: 'AnyPassword123' })
    ).rejects.toMatchObject({
      code: AUTH_ERROR_CODES.INVALID_CREDENTIALS,
      statusCode: 401,
    });
    expect(verifyPasswordFn).toHaveBeenCalledTimes(1);
    expect(verifyPasswordFn.mock.calls[0][0]).toMatch(/^\$argon2id\$/);
  });

  test('first-time account linking requires current OpsFlow password and applies Decision 3 authority rules', async () => {
    const fixedNow = new Date('2026-12-18T12:00:00.000Z');
    const tokens = Array.from({ length: 20 }, (_, i) => String(i + 1).padStart(2, '0').repeat(32));
    let tIdx = 0;

    // 1. Unverified existing account + authoritative Gmail => password verifies account & revokes pending verification tokens
    const { prisma: prismaAuth, state: stateAuth } = createGooglePrismaDouble({
      users: [
        [
          USER_1,
          {
            id: USER_1,
            fullName: 'Unverified Alice',
            email: 'alice@gmail.com',
            passwordHash: '$argon2id$valid',
            emailVerifiedAt: null,
          },
        ],
      ],
      authTokens: [
        [
          'tok-1',
          {
            id: 'tok-1',
            userId: USER_1,
            type: 'EMAIL_VERIFICATION',
            usedAt: null,
            revokedAt: null,
          },
        ],
      ],
    });

    const authSvc = createGoogleAuthService({
      prisma: prismaAuth,
      envConfig: makeGoogleEnv(),
      oidcService: {
        isConfigured: () => true,
        buildAuthorizationUrl: () => 'https://accounts.google.com/o/oauth2/v2/auth?state=x',
        exchangeCodeAndVerify: async () => ({
          subject: 'google-sub-alice',
          email: 'alice@gmail.com',
          emailVerified: true,
          emailAuthority: true,
          fullName: 'Alice Gmail',
        }),
      },
      generateTokenFn: () => tokens[tIdx++],
      hashTokenFn: sha256,
      verifyPasswordFn: jest.fn(async (_hash, pw) => pw === 'CorrectPassword123'),
      nowFn: () => fixedNow,
    });

    const started = await authSvc.startOAuthFlow({ intent: 'login' });
    const rawState = tokens[0];
    const cb = await authSvc.handleOAuthCallback({
      code: 'google-code',
      state: rawState,
      browserNonce: started.browserNonce,
    });
    expect(cb.action).toBe('pending_redirect');
    expect(cb.redirectTo).toBe('/login?googleAction=link');

    // Replay of the same OAuth state/code is blocked atomically
    const replayCb = await authSvc.handleOAuthCallback({
      code: 'google-code',
      state: rawState,
      browserNonce: started.browserNonce,
    });
    expect(replayCb.action).toBe('error_redirect');
    expect(replayCb.redirectTo).toContain('challenge_invalid');

    // Wrong password rejects without burning linking challenge
    await expect(
      authSvc.completeExistingAccountLink({
        rawPendingCookie: cb.pendingCookieValue,
        password: 'WrongPassword',
      })
    ).rejects.toMatchObject({ code: GOOGLE_AUTH_ERROR_CODES.INVALID_CREDENTIALS, statusCode: 401 });

    // Correct password links, verifies unverified Gmail user, revokes outstanding verification token, and issues session
    const linked = await authSvc.completeExistingAccountLink({
      rawPendingCookie: cb.pendingCookieValue,
      password: 'CorrectPassword123',
    });
    expect(linked.linked).toBe(true);
    expect(linked.emailVerified).toBe(true);
    expect(linked.sessionToken).toBeDefined();
    expect(stateAuth.users.get(USER_1).emailVerifiedAt).toEqual(fixedNow);
    expect(stateAuth.authTokens.get('tok-1').revokedAt).toEqual(fixedNow);
    expect(stateAuth.externalIdentities.size).toBe(1);

    // 2. Unverified existing account + NON-authoritative third-party email => links but retains unverified status
    const { prisma: prismaExt, state: stateExt } = createGooglePrismaDouble({
      users: [
        [
          USER_2,
          {
            id: USER_2,
            fullName: 'External User',
            email: 'bob@external.org',
            passwordHash: '$argon2id$valid',
            emailVerifiedAt: null,
          },
        ],
      ],
      authTokens: [
        [
          'tok-ext',
          {
            id: 'tok-ext',
            userId: USER_2,
            type: 'EMAIL_VERIFICATION',
            usedAt: null,
            revokedAt: null,
          },
        ],
      ],
    });
    let idx2 = 0;
    const toks2 = Array.from({ length: 12 }, (_, i) => String(i + 20).padStart(2, '0').repeat(32));
    const nonAuthSvc = createGoogleAuthService({
      prisma: prismaExt,
      envConfig: makeGoogleEnv(),
      oidcService: {
        isConfigured: () => true,
        buildAuthorizationUrl: () => 'https://accounts.google.com/o/oauth2/v2/auth',
        exchangeCodeAndVerify: async () => ({
          subject: 'google-sub-bob',
          email: 'bob@external.org',
          emailVerified: true,
          emailAuthority: false,
          fullName: 'Bob External',
        }),
      },
      generateTokenFn: () => toks2[idx2++],
      hashTokenFn: sha256,
      verifyPasswordFn: async () => true,
      nowFn: () => fixedNow,
    });

    const st2 = await nonAuthSvc.startOAuthFlow({ intent: 'login' });
    const cb2 = await nonAuthSvc.handleOAuthCallback({
      code: 'c2',
      state: toks2[0],
      browserNonce: st2.browserNonce,
    });
    const res2 = await nonAuthSvc.completeExistingAccountLink({
      rawPendingCookie: cb2.pendingCookieValue,
      password: 'Any',
    });
    expect(res2.linked).toBe(true);
    expect(res2.requiresEmailVerification).toBe(true);
    expect(res2.sessionToken).toBeUndefined();
    expect(stateExt.users.get(USER_2).emailVerifiedAt).toBeNull();
    expect(stateExt.authTokens.get('tok-ext').revokedAt).toBeNull();
  });

  test('authenticated linking binds user/session, enforces recent reauth, and blocks unlinking last auth method', async () => {
    const now = new Date('2026-12-18T12:00:00.000Z');
    const staleTime = new Date(now.getTime() - RECENT_REAUTH_MAX_AGE_MS - 5000);
    let tokN = 0;
    const toks = Array.from({ length: 12 }, (_, i) => String(i + 40).padStart(2, '0').repeat(32));

    const { prisma, state } = createGooglePrismaDouble({
      users: [
        [
          USER_1,
          {
            id: USER_1,
            fullName: 'Google Only',
            email: 'owner@gmail.com',
            passwordHash: null,
            emailVerifiedAt: now,
          },
        ],
      ],
      sessions: [
        [
          SESSION_1,
          {
            id: SESSION_1,
            userId: USER_1,
            revokedAt: null,
            expiresAt: new Date(now.getTime() + 3600_000),
            reauthenticatedAt: staleTime,
          },
        ],
        [
          SESSION_2,
          {
            id: SESSION_2,
            userId: USER_2,
            revokedAt: null,
            expiresAt: new Date(now.getTime() + 3600_000),
            reauthenticatedAt: now,
          },
        ],
      ],
      externalIdentities: [
        [
          'ext-1',
          {
            id: 'ext-1',
            userId: USER_1,
            provider: 'GOOGLE',
            providerSubject: 'google-owner-sub',
            email: 'owner@gmail.com',
            emailAuthority: true,
            lastUsedAt: now,
          },
        ],
      ],
    });

    const svc = createGoogleAuthService({
      prisma,
      envConfig: makeGoogleEnv(),
      oidcService: {
        isConfigured: () => true,
        buildAuthorizationUrl: () => 'https://accounts.google.com/o/oauth2/v2/auth',
        exchangeCodeAndVerify: async () => ({
          subject: 'google-owner-sub',
          email: 'owner@gmail.com',
          emailVerified: true,
          emailAuthority: true,
          fullName: 'Google Owner',
        }),
      },
      generateTokenFn: () => toks[tokN++],
      hashTokenFn: sha256,
      hashPasswordFn: async () => '$argon2id$newhash',
      nowFn: () => now,
    });

    // Stale session cannot set initial password or unlink without reauth
    await expect(
      svc.setInitialPassword({
        authContext: { user: { id: USER_1 }, session: { id: SESSION_1 } },
        newPassword: 'StrongPassword123',
      })
    ).rejects.toMatchObject({ code: GOOGLE_AUTH_ERROR_CODES.REAUTH_REQUIRED, statusCode: 403 });

    // Reauth challenge bound to SESSION_1 rejects completion under SESSION_2
    const reauthStart = await svc.startOAuthFlow({
      intent: 'reauth',
      authContext: { user: { id: USER_1 }, session: { id: SESSION_1 } },
    });
    const wrongSessionCb = await svc.handleOAuthCallback({
      code: 'reauth-code',
      state: toks[0],
      browserNonce: reauthStart.browserNonce,
      authContext: { user: { id: USER_2 }, session: { id: SESSION_2 } },
    });
    expect(wrongSessionCb.action).toBe('error_redirect');
    expect(wrongSessionCb.redirectTo).toContain('session_mismatch');

    // Valid reauth refreshes reauthenticatedAt
    const reauthStart2 = await svc.startOAuthFlow({
      intent: 'reauth',
      authContext: { user: { id: USER_1 }, session: { id: SESSION_1 } },
    });
    const okReauthCb = await svc.handleOAuthCallback({
      code: 'reauth-code-2',
      state: toks[3],
      browserNonce: reauthStart2.browserNonce,
      authContext: { user: { id: USER_1 }, session: { id: SESSION_1 } },
    });
    expect(okReauthCb.action).toBe('redirect');
    expect(state.sessions.get(SESSION_1).reauthenticatedAt).toEqual(now);

    // Cannot unlink Google while passwordHash is still null (prevents account lockout)
    await expect(
      svc.unlinkGoogleAccount({ authContext: { user: { id: USER_1 }, session: { id: SESSION_1 } } })
    ).rejects.toMatchObject({ code: GOOGLE_AUTH_ERROR_CODES.LAST_AUTH_METHOD, statusCode: 400 });

    // Set initial password succeeds after fresh Google reauth; then unlink succeeds
    await expect(
      svc.setInitialPassword({
        authContext: { user: { id: USER_1 }, session: { id: SESSION_1 } },
        newPassword: 'StrongPassword123',
      })
    ).resolves.toEqual({ hasPassword: true });

    await expect(
      svc.unlinkGoogleAccount({ authContext: { user: { id: USER_1 }, session: { id: SESSION_1 } } })
    ).resolves.toEqual({ unlinked: true });
    expect(state.externalIdentities.size).toBe(0);
  });

  test('invitation flow binds invitationId (never exposing raw token), blocks email mismatch, and enforces registration flag', async () => {
    const now = new Date('2026-12-18T12:00:00.000Z');
    const rawInviteToken = 'f'.repeat(64);
    let tokN = 0;
    const toks = Array.from({ length: 12 }, (_, i) => String(i + 60).padStart(2, '0').repeat(32));

    const { prisma, state } = createGooglePrismaDouble({
      invitations: [
        [
          INV_1,
          {
            id: INV_1,
            organizationId: ORG_1,
            email: 'invited.dev@gmail.com',
            role: 'DEVELOPER',
            tokenHash: sha256(rawInviteToken),
            status: 'PENDING',
            createdAt: new Date(now.getTime() - 10000),
            expiresAt: new Date(now.getTime() + 3600_000),
            organization: { id: ORG_1, name: 'OpsFlow Org', slug: 'opsflow-org' },
          },
        ],
      ],
    });

    const oidcMock = {
      isConfigured: () => true,
      buildAuthorizationUrl: () => 'https://accounts.google.com/o/oauth2/v2/auth',
      exchangeCodeAndVerify: jest.fn(),
    };

    const svc = createGoogleAuthService({
      prisma,
      envConfig: makeGoogleEnv({ PUBLIC_REGISTRATION_ENABLED: false }),
      oidcService: oidcMock,
      generateTokenFn: () => toks[tokN++],
      hashTokenFn: sha256,
      nowFn: () => now,
    });

    // Disabled registration rejected fail-closed at initiation
    await expect(svc.startOAuthFlow({ intent: 'register' })).rejects.toMatchObject({
      code: GOOGLE_AUTH_ERROR_CODES.REGISTRATION_DISABLED,
      statusCode: 403,
    });

    // Invitation starts WITHOUT storing or exposing raw invitation token
    const invStart = await svc.startOAuthFlow({
      intent: 'invitation',
      invitationToken: rawInviteToken,
    });
    expect(invStart.authorizationUrl).not.toContain(rawInviteToken);

    // Email mismatch rejects without consuming invitation
    oidcMock.exchangeCodeAndVerify.mockResolvedValueOnce({
      subject: 'wrong-sub',
      email: 'attacker@gmail.com',
      emailVerified: true,
      emailAuthority: true,
      fullName: 'Attacker',
    });
    const mismatchCb = await svc.handleOAuthCallback({
      code: 'c-mismatch',
      state: toks[0],
      browserNonce: invStart.browserNonce,
    });
    expect(mismatchCb.redirectTo).toContain('invite_email_mismatch');
    expect(state.invitations.get(INV_1).status).toBe('PENDING');

    // Matching invited Google user completes onboarding cleanly without password
    const invStart2 = await svc.startOAuthFlow({
      intent: 'invitation',
      invitationToken: rawInviteToken,
    });
    oidcMock.exchangeCodeAndVerify.mockResolvedValueOnce({
      subject: 'sub-invited-dev',
      email: 'invited.dev@gmail.com',
      emailVerified: true,
      emailAuthority: true,
      fullName: 'Invited Dev',
    });
    const matchCb = await svc.handleOAuthCallback({
      code: 'c-match',
      state: toks[3],
      browserNonce: invStart2.browserNonce,
    });
    expect(matchCb.action).toBe('pending_redirect');
    expect(matchCb.redirectTo).toBe('/accept-invitation?google=complete');

    const accepted = await svc.completeGoogleInviteNewUser({
      rawPendingCookie: matchCb.pendingCookieValue,
      fullName: 'Invited Dev',
    });
    expect(accepted.accepted).toBe(true);
    expect(accepted.requiresEmailVerification).toBe(false);
    expect(accepted.membership.role).toBe('DEVELOPER');
    expect(accepted.sessionToken).toBeDefined();
    expect(state.invitations.get(INV_1).status).toBe('ACCEPTED');
  });

  test('OIDC rejects wrong issuer, audience, authorized party, HS256 alg, expired token, and unverified Google email', async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = await exportJWK(publicKey);
    jwk.kid = 'kid-sec-1';
    jwk.alg = 'RS256';
    jwk.use = 'sig';

    const localJwks = createLocalJWKSet({ keys: [jwk] });
    const now = new Date('2026-12-18T12:00:00.000Z');
    const envConfig = makeGoogleEnv();
    const rawNonce = 'n'.repeat(64);
    const expectedNonceHash = sha256(rawNonce);
    const oidc = createGoogleOidcService({ envConfig, jwksResolver: localJwks, nowFn: () => now });

    const signToken = (claims, opts = {}) =>
      new SignJWT({
        nonce: rawNonce,
        email: 'alice@gmail.com',
        email_verified: true,
        ...claims,
      })
        .setProtectedHeader({ alg: 'RS256', kid: 'kid-sec-1' })
        .setIssuer(opts.issuer || 'https://accounts.google.com')
        .setAudience(opts.audience || envConfig.GOOGLE_CLIENT_ID)
        .setSubject('sub-1')
        .setIssuedAt(opts.iat ?? Math.floor(now.getTime() / 1000))
        .setExpirationTime(opts.exp ?? Math.floor(now.getTime() / 1000) + 300)
        .sign(privateKey);

    await expect(
      oidc.verifyIdToken(await signToken({}, { issuer: 'https://evil.issuer.example' }), { expectedNonceHash })
    ).rejects.toMatchObject({ code: GOOGLE_OIDC_ERROR_CODES.INVALID_ID_TOKEN });

    await expect(
      oidc.verifyIdToken(await signToken({}, { audience: 'other-client-id' }), { expectedNonceHash })
    ).rejects.toMatchObject({ code: GOOGLE_OIDC_ERROR_CODES.INVALID_ID_TOKEN });

    await expect(
      oidc.verifyIdToken(await signToken({ azp: 'spoofed-azp' }), { expectedNonceHash })
    ).rejects.toMatchObject({ code: GOOGLE_OIDC_ERROR_CODES.INVALID_ID_TOKEN });

    await expect(
      oidc.verifyIdToken(
        await signToken({}, { exp: Math.floor(now.getTime() / 1000) - 120 }),
        { expectedNonceHash }
      )
    ).rejects.toMatchObject({ code: GOOGLE_OIDC_ERROR_CODES.INVALID_ID_TOKEN });

    await expect(
      oidc.verifyIdToken(await signToken({ email_verified: false }), { expectedNonceHash })
    ).rejects.toMatchObject({ code: GOOGLE_OIDC_ERROR_CODES.EMAIL_NOT_VERIFIED, statusCode: 403 });

    const hsSecret = crypto.createSecretKey(Buffer.from('0'.repeat(32)));
    const hsJwt = await new SignJWT({ nonce: rawNonce, email: 'alice@gmail.com', email_verified: true })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer('https://accounts.google.com')
      .setAudience(envConfig.GOOGLE_CLIENT_ID)
      .setSubject('sub-1')
      .setIssuedAt(Math.floor(now.getTime() / 1000))
      .setExpirationTime(Math.floor(now.getTime() / 1000) + 300)
      .sign(hsSecret);
    await expect(
      oidc.verifyIdToken(hsJwt, { expectedNonceHash })
    ).rejects.toMatchObject({ code: GOOGLE_OIDC_ERROR_CODES.INVALID_ID_TOKEN });
  });

  test('enforces browserNonce binding, registration-disabled during login callback, non-authoritative verification, and pending challenge replay safety', async () => {
    const now = new Date('2026-12-18T12:00:00.000Z');
    let tokN = 0;
    const toks = Array.from({ length: 30 }, (_, i) => String(i + 1).padStart(2, '0').repeat(32));
    const { prisma, state } = createGooglePrismaDouble();
    const sendVerificationForUserFn = jest.fn().mockResolvedValue({ delivered: true });

    let registrationEnabled = false;
    const oidcMock = {
      isConfigured: () => true,
      buildAuthorizationUrl: ({ state: s }) => `https://accounts.google.com/o/oauth2/v2/auth?state=${s}`,
      exchangeCodeAndVerify: jest.fn(),
    };

    const svc = createGoogleAuthService({
      prisma,
      envConfig: makeGoogleEnv(),
      oidcService: oidcMock,
      generateTokenFn: () => toks[tokN++],
      hashTokenFn: sha256,
      sendVerificationForUserFn,
      isPublicRegistrationEnabledFn: () => registrationEnabled,
      nowFn: () => now,
    });

    // Missing/mismatched browserNonce rejected fail-closed before calling exchangeCodeAndVerify
    const st1 = await svc.startOAuthFlow({ intent: 'login' });
    const badNonceCb = await svc.handleOAuthCallback({
      code: 'c1',
      state: toks[0],
      browserNonce: 'z'.repeat(64),
    });
    expect(badNonceCb.redirectTo).toContain('challenge_invalid');
    expect(oidcMock.exchangeCodeAndVerify).not.toHaveBeenCalled();

    // New user signing in via intent=login while registration is disabled is rejected fail-closed
    const st2 = await svc.startOAuthFlow({ intent: 'login' });
    oidcMock.exchangeCodeAndVerify.mockResolvedValueOnce({
      subject: 'brand-new-sub',
      email: 'newuser@gmail.com',
      emailVerified: true,
      emailAuthority: true,
      fullName: 'New User',
    });
    const regBlockedCb = await svc.handleOAuthCallback({
      code: 'c2',
      state: toks[3],
      browserNonce: st2.browserNonce,
    });
    expect(regBlockedCb).toEqual({
      action: 'error_redirect',
      redirectTo: '/register?googleError=registration_disabled',
    });
    expect(state.users.size).toBe(0);

    // Enable registration and sign up with non-authoritative external Google email (@outlook.com)
    registrationEnabled = true;
    const st3 = await svc.startOAuthFlow({ intent: 'register' });
    oidcMock.exchangeCodeAndVerify.mockResolvedValueOnce({
      subject: 'external-sub',
      email: 'owner@outlook.com',
      emailVerified: true,
      emailAuthority: false,
      fullName: 'External Owner',
    });
    const extCb = await svc.handleOAuthCallback({
      code: 'c3',
      state: toks[6],
      browserNonce: st3.browserNonce,
    });
    expect(extCb.action).toBe('pending_redirect');

    // Tampered browserNonce inside pending cookie is rejected
    const [pTok] = extCb.pendingCookieValue.split('.');
    await expect(svc.getPendingChallenge(`${pTok}.${'f'.repeat(64)}`)).rejects.toMatchObject({
      code: GOOGLE_AUTH_ERROR_CODES.CHALLENGE_INVALID,
    });

    // If registration is turned off mid-flight, completion still fails closed
    registrationEnabled = false;
    await expect(
      svc.completeGoogleRegistration({
        rawPendingCookie: extCb.pendingCookieValue,
        companyName: 'External Org',
        fullName: 'External Owner',
      })
    ).rejects.toMatchObject({ code: GOOGLE_AUTH_ERROR_CODES.REGISTRATION_DISABLED, statusCode: 403 });

    // Re-enable registration -> non-authoritative external email requires email verification & issues NO session
    registrationEnabled = true;
    const regExt = await svc.completeGoogleRegistration({
      rawPendingCookie: extCb.pendingCookieValue,
      companyName: 'External Org',
      fullName: 'External Owner',
    });
    expect(regExt.requiresEmailVerification).toBe(true);
    expect(regExt.verificationEmailSent).toBe(true);
    expect(regExt.sessionToken).toBeUndefined();
    expect(state.users.get(regExt.user.id).emailVerifiedAt).toBeNull();
    expect(sendVerificationForUserFn).toHaveBeenCalledTimes(1);

    // Replaying the same pending cookie fails atomically
    await expect(
      svc.completeGoogleRegistration({
        rawPendingCookie: extCb.pendingCookieValue,
        companyName: 'Duplicate Org',
        fullName: 'External Owner',
      })
    ).rejects.toMatchObject({ code: GOOGLE_AUTH_ERROR_CODES.CHALLENGE_INVALID, statusCode: 400 });
  });

  test('authenticated linking enforces matching email, session binding, reauth, and duplicate-identity conflict prevention; reauth password checks work', async () => {
    const now = new Date('2026-12-18T12:00:00.000Z');
    let tokN = 0;
    const toks = Array.from({ length: 30 }, (_, i) => String(i + 1).padStart(2, '0').repeat(32));

    const { prisma, state } = createGooglePrismaDouble({
      users: [
        [
          USER_1,
          {
            id: USER_1,
            fullName: 'Alice Password',
            email: 'alice@gmail.com',
            passwordHash: '$argon2id$alicehash',
            emailVerifiedAt: now,
          },
        ],
        [
          USER_2,
          {
            id: USER_2,
            fullName: 'Bob Other',
            email: 'bob@gmail.com',
            passwordHash: '$argon2id$bobhash',
            emailVerifiedAt: now,
          },
        ],
      ],
      sessions: [
        [
          SESSION_1,
          {
            id: SESSION_1,
            userId: USER_1,
            revokedAt: null,
            expiresAt: new Date(now.getTime() + 3600_000),
            reauthenticatedAt: now,
          },
        ],
      ],
      externalIdentities: [
        [
          'ext-bob',
          {
            id: 'ext-bob',
            userId: USER_2,
            provider: 'GOOGLE',
            providerSubject: 'bobs-google-sub',
            email: 'bob@gmail.com',
            emailAuthority: true,
            lastUsedAt: now,
          },
        ],
      ],
    });

    const oidcMock = {
      isConfigured: () => true,
      buildAuthorizationUrl: ({ state: s }) => `https://accounts.google.com/o/oauth2/v2/auth?state=${s}`,
      exchangeCodeAndVerify: jest.fn(),
    };

    const svc = createGoogleAuthService({
      prisma,
      envConfig: makeGoogleEnv(),
      oidcService: oidcMock,
      generateTokenFn: () => toks[tokN++],
      hashTokenFn: sha256,
      verifyPasswordFn: jest.fn(async (_h, pw) => pw === 'AlicePass123'),
      nowFn: () => now,
    });

    // Wrong password on reauthenticateWithPassword rejects 401
    await expect(
      svc.reauthenticateWithPassword({
        authContext: { user: { id: USER_1 }, session: { id: SESSION_1 } },
        password: 'WrongPassword',
      })
    ).rejects.toMatchObject({ code: GOOGLE_AUTH_ERROR_CODES.INVALID_CREDENTIALS, statusCode: 401 });

    // Correct password refreshes reauthenticatedAt
    await expect(
      svc.reauthenticateWithPassword({
        authContext: { user: { id: USER_1 }, session: { id: SESSION_1 } },
        password: 'AlicePass123',
      })
    ).resolves.toEqual({ reauthenticated: true });

    // Cross-session completion of OAUTH_LINK_AUTHENTICATED is rejected
    const lStart1 = await svc.startOAuthFlow({
      intent: 'link_authenticated',
      authContext: { user: { id: USER_1 }, session: { id: SESSION_1 } },
    });
    oidcMock.exchangeCodeAndVerify.mockResolvedValueOnce({
      subject: 'alice-sub',
      email: 'alice@gmail.com',
      emailVerified: true,
      emailAuthority: true,
      fullName: 'Alice',
    });
    const wrongSessLink = await svc.handleOAuthCallback({
      code: 'c1',
      state: toks[0],
      browserNonce: lStart1.browserNonce,
      authContext: { user: { id: USER_2 }, session: { id: SESSION_2 } },
    });
    expect(wrongSessLink.redirectTo).toBe('/account?googleError=session_mismatch');

    // Mismatched email in authenticated link rejected without creating link
    const lStart2 = await svc.startOAuthFlow({
      intent: 'link_authenticated',
      authContext: { user: { id: USER_1 }, session: { id: SESSION_1 } },
    });
    oidcMock.exchangeCodeAndVerify.mockResolvedValueOnce({
      subject: 'someone-else-sub',
      email: 'other@gmail.com',
      emailVerified: true,
      emailAuthority: true,
      fullName: 'Other',
    });
    const mismatchLink = await svc.handleOAuthCallback({
      code: 'c2',
      state: toks[3],
      browserNonce: lStart2.browserNonce,
      authContext: { user: { id: USER_1 }, session: { id: SESSION_1 } },
    });
    expect(mismatchLink.redirectTo).toBe('/account?googleError=email_mismatch');
    expect(state.externalIdentities.size).toBe(1);

    // Sub belonging to another user rejected cleanly
    const lStart3 = await svc.startOAuthFlow({
      intent: 'link_authenticated',
      authContext: { user: { id: USER_1 }, session: { id: SESSION_1 } },
    });
    oidcMock.exchangeCodeAndVerify.mockResolvedValueOnce({
      subject: 'bobs-google-sub',
      email: 'alice@gmail.com',
      emailVerified: true,
      emailAuthority: true,
      fullName: 'Alice',
    });
    const dupSubLink = await svc.handleOAuthCallback({
      code: 'c3',
      state: toks[6],
      browserNonce: lStart3.browserNonce,
      authContext: { user: { id: USER_1 }, session: { id: SESSION_1 } },
    });
    expect(dupSubLink.redirectTo).toBe('/account?googleError=already_linked');

    // Matching Alice Google identity links cleanly
    const lStart4 = await svc.startOAuthFlow({
      intent: 'link_authenticated',
      authContext: { user: { id: USER_1 }, session: { id: SESSION_1 } },
    });
    oidcMock.exchangeCodeAndVerify.mockResolvedValueOnce({
      subject: 'alice-sub',
      email: 'alice@gmail.com',
      emailVerified: true,
      emailAuthority: true,
      fullName: 'Alice',
    });
    const okLink = await svc.handleOAuthCallback({
      code: 'c4',
      state: toks[9],
      browserNonce: lStart4.browserNonce,
      authContext: { user: { id: USER_1 }, session: { id: SESSION_1 } },
    });
    expect(okLink.redirectTo).toBe('/account?googleStatus=linked');
    expect(state.externalIdentities.size).toBe(2);
  });

  test('existing-user invitation Google linking (PENDING_LINK_FOR_INVITE) verifies password & Decision 3 authority and accepts atomically', async () => {
    const now = new Date('2026-12-18T12:00:00.000Z');
    const rawInviteToken = 'e'.repeat(64);
    let tokN = 0;
    const toks = Array.from({ length: 20 }, (_, i) => String(i + 80).padStart(2, '0').repeat(32));

    const { prisma, state } = createGooglePrismaDouble({
      users: [
        [
          USER_1,
          {
            id: USER_1,
            fullName: 'Existing Unverified Alice',
            email: 'alice@gmail.com',
            passwordHash: '$argon2id$valid',
            emailVerifiedAt: null,
          },
        ],
      ],
      invitations: [
        [
          INV_1,
          {
            id: INV_1,
            organizationId: ORG_1,
            email: 'alice@gmail.com',
            role: 'PROJECT_MANAGER',
            tokenHash: sha256(rawInviteToken),
            status: 'PENDING',
            createdAt: new Date(now.getTime() - 10000),
            expiresAt: new Date(now.getTime() + 3600_000),
            organization: { id: ORG_1, name: 'OpsFlow Org', slug: 'opsflow-org' },
          },
        ],
      ],
      authTokens: [
        [
          'verify-tok-1',
          {
            id: 'verify-tok-1',
            userId: USER_1,
            type: 'EMAIL_VERIFICATION',
            usedAt: null,
            revokedAt: null,
          },
        ],
      ],
    });

    const svc = createGoogleAuthService({
      prisma,
      envConfig: makeGoogleEnv(),
      oidcService: {
        isConfigured: () => true,
        buildAuthorizationUrl: ({ state: s }) => `https://accounts.google.com/o/oauth2/v2/auth?state=${s}`,
        exchangeCodeAndVerify: async () => ({
          subject: 'alice-invite-sub',
          email: 'alice@gmail.com',
          emailVerified: true,
          emailAuthority: true,
          fullName: 'Alice Gmail',
        }),
      },
      generateTokenFn: () => toks[tokN++],
      hashTokenFn: sha256,
      verifyPasswordFn: jest.fn(async (_h, pw) => pw === 'AliceCurrentPw1'),
      nowFn: () => now,
    });

    const start = await svc.startOAuthFlow({ intent: 'invitation', invitationToken: rawInviteToken });
    const cb = await svc.handleOAuthCallback({
      code: 'c-inv-link',
      state: toks[0],
      browserNonce: start.browserNonce,
    });
    expect(cb.action).toBe('pending_redirect');
    expect(cb.redirectTo).toBe('/accept-invitation?googleAction=link');

    // Wrong password rejects without burning challenge or accepting invite
    await expect(
      svc.completeGoogleInviteLinkAndAccept({
        rawPendingCookie: cb.pendingCookieValue,
        password: 'WrongPassword',
      })
    ).rejects.toMatchObject({ code: GOOGLE_AUTH_ERROR_CODES.INVALID_CREDENTIALS, statusCode: 401 });
    expect(state.invitations.get(INV_1).status).toBe('PENDING');

    // Correct password links Google, verifies unverified Gmail user (Decision 3), revokes verify tokens, and accepts invite
    const res = await svc.completeGoogleInviteLinkAndAccept({
      rawPendingCookie: cb.pendingCookieValue,
      password: 'AliceCurrentPw1',
    });
    expect(res.accepted).toBe(true);
    expect(res.membership.role).toBe('PROJECT_MANAGER');
    expect(res.sessionToken).toBeDefined();
    expect(state.users.get(USER_1).emailVerifiedAt).toEqual(now);
    expect(state.authTokens.get('verify-tok-1').revokedAt).toEqual(now);
    expect(state.externalIdentities.size).toBe(1);
    expect(state.invitations.get(INV_1).status).toBe('ACCEPTED');
  });
});
