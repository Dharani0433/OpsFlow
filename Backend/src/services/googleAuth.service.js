import crypto from 'node:crypto';
import {
  ActivityEntityType,
  AuthTokenType,
  InvitationStatus,
  MembershipRole,
  MembershipStatus,
  NotificationType,
  OAuthChallengePurpose,
  OAuthProvider,
} from '@prisma/client';
import { prisma as defaultPrisma } from '../config/database.js';
import { env, isGoogleAuthConfigured } from '../config/env.js';
import { generateToken as defaultGenerateToken, hashToken as defaultHashToken } from '../utils/token.js';
import {
  hashPassword as defaultHashPassword,
  verifyPassword as defaultVerifyPassword,
  PasswordError,
  PASSWORD_ERROR_CODES,
} from '../utils/password.js';
import {
  generateBaseSlug as defaultGenerateBaseSlug,
  generateSlugCandidate as defaultGenerateSlugCandidate,
  isValidSlug as defaultIsValidSlug,
} from '../utils/slug.js';
import { lockUserRowForAuth as defaultLockUserRowForAuth } from './session.service.js';
import { SESSION_DURATION_MS } from './auth.service.js';
import { sendVerificationForUser as defaultSendVerificationForUser } from './verification.service.js';
import defaultGoogleOidcService, { GoogleOidcError, GOOGLE_OIDC_ERROR_CODES } from './googleOidc.service.js';

export const OAUTH_COOKIE_NAME = 'opsflow_oauth';
export const OAUTH_PENDING_COOKIE_NAME = 'opsflow_oauth_pending';
export const OAUTH_CHALLENGE_TTL_MS = 10 * 60 * 1000;
export const RECENT_REAUTH_MAX_AGE_MS = 10 * 60 * 1000;
export const CLEANUP_CONSUMED_GRACE_MS = 60 * 60 * 1000;
export const CHALLENGE_CLEANUP_BATCH_LIMIT = 100;
export const MAX_GOOGLE_REGISTER_SLUG_ATTEMPTS = 10;

const HEX_64_REGEX = /^[a-f0-9]{64}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const INITIATION_PURPOSES = new Set([
  OAuthChallengePurpose.OAUTH_LOGIN,
  OAuthChallengePurpose.OAUTH_REGISTER,
  OAuthChallengePurpose.OAUTH_INVITATION,
  OAuthChallengePurpose.OAUTH_LINK_AUTHENTICATED,
  OAuthChallengePurpose.OAUTH_REAUTH,
]);

const PENDING_PURPOSES = new Set([
  OAuthChallengePurpose.PENDING_LINK_EXISTING_ACCOUNT,
  OAuthChallengePurpose.PENDING_REGISTER_ORG,
  OAuthChallengePurpose.PENDING_ACCEPT_INVITE_NEW_USER,
  OAuthChallengePurpose.PENDING_LINK_FOR_INVITE,
]);

export const GOOGLE_AUTH_ERROR_CODES = Object.freeze({
  DISABLED: 'GOOGLE_AUTH_DISABLED',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  REAUTH_REQUIRED: 'REAUTH_REQUIRED',
  CHALLENGE_INVALID: 'OAUTH_CHALLENGE_INVALID',
  REGISTRATION_DISABLED: 'REGISTRATION_DISABLED',
  EMAIL_NOT_VERIFIED: 'EMAIL_NOT_VERIFIED',
  INVITE_EMAIL_MISMATCH: 'INVITE_EMAIL_MISMATCH',
  INVITE_INVALID: 'INVITE_INVALID',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  CONFLICT: 'CONFLICT',
  LAST_AUTH_METHOD: 'LAST_AUTH_METHOD',
  FORBIDDEN: 'FORBIDDEN',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  INTERNAL_SERVER_ERROR: 'INTERNAL_SERVER_ERROR',
});

export class GoogleAuthError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {number} [statusCode=400]
   */
  constructor(code, message, statusCode = 400) {
    super(message);
    this.name = 'GoogleAuthError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

function base64UrlEncode(buf) {
  return Buffer.from(buf).toString('base64url');
}

function createPkcePair(randomBytesFn = crypto.randomBytes) {
  const verifier = base64UrlEncode(randomBytesFn(32));
  const challenge = base64UrlEncode(crypto.createHash('sha256').update(verifier, 'ascii').digest());
  return { verifier, challenge };
}

function normalizeSafeRedirectPath(rawRedirect, fallback = '/select-workspace') {
  if (typeof rawRedirect !== 'string') return fallback;
  const trimmed = rawRedirect.trim();
  if (
    !trimmed ||
    trimmed.length > 512 ||
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    /[\x00-\x1f\x7f\\]/.test(trimmed)
  ) {
    return fallback;
  }
  return trimmed;
}

export function parsePendingCookieToken(rawValue) {
  if (typeof rawValue !== 'string') return null;
  const parts = rawValue.trim().split('.');
  if (parts.length !== 2) return null;
  const [challengeToken, browserNonce] = parts;
  if (!HEX_64_REGEX.test(challengeToken) || !HEX_64_REGEX.test(browserNonce)) {
    return null;
  }
  return { challengeToken, browserNonce };
}

export function isRecentlyReauthenticated(reauthenticatedAt, now = new Date()) {
  if (!(reauthenticatedAt instanceof Date) || Number.isNaN(reauthenticatedAt.getTime())) {
    return false;
  }
  const ageMs = now.getTime() - reauthenticatedAt.getTime();
  return ageMs >= 0 && ageMs <= RECENT_REAUTH_MAX_AGE_MS;
}

function clampAcceptTime(now, createdAt) {
  if (createdAt instanceof Date && !Number.isNaN(createdAt.getTime()) && now.getTime() < createdAt.getTime()) {
    return new Date(createdAt.getTime());
  }
  return now;
}

/**
 * Factory creating OpsFlow's complete Google OAuth 2.0 / OIDC account lifecycle service.
 */
export function createGoogleAuthService(dependencies = {}) {
  const prisma = dependencies.prisma || defaultPrisma;
  const envConfig = dependencies.envConfig || env;
  const oidcService = dependencies.oidcService || defaultGoogleOidcService;
  const generateTokenFn = dependencies.generateTokenFn || defaultGenerateToken;
  const hashTokenFn = dependencies.hashTokenFn || defaultHashToken;
  const hashPasswordFn = dependencies.hashPasswordFn || defaultHashPassword;
  const verifyPasswordFn = dependencies.verifyPasswordFn || defaultVerifyPassword;
  const lockUserRowForAuthFn = dependencies.lockUserRowForAuthFn || defaultLockUserRowForAuth;
  const sendVerificationForUserFn =
    dependencies.sendVerificationForUserFn || defaultSendVerificationForUser;
  const generateBaseSlugFn = dependencies.generateBaseSlugFn || defaultGenerateBaseSlug;
  const generateSlugCandidateFn =
    dependencies.generateSlugCandidateFn || defaultGenerateSlugCandidate;
  const isValidSlugFn = dependencies.isValidSlugFn || defaultIsValidSlug;
  const randomBytesFn = dependencies.randomBytesFn || crypto.randomBytes;
  const nowFn = dependencies.nowFn || (() => new Date());
  const isPublicRegistrationEnabledFn =
    typeof dependencies.isPublicRegistrationEnabledFn === 'function'
      ? dependencies.isPublicRegistrationEnabledFn
      : () => envConfig.PUBLIC_REGISTRATION_ENABLED !== false;

  function assertEnabled() {
    if (!oidcService.isConfigured() && !isGoogleAuthConfigured(envConfig)) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.DISABLED,
        'Google Sign-In is not configured on this server.',
        503
      );
    }
  }

  /**
   * Bounded cleanup of expired or stale consumed OAuth challenges.
   * Failure to clean stale rows never blocks auth initiation.
   */
  async function cleanupStaleChallenges(now) {
    try {
      if (typeof prisma.oAuthChallenge?.findMany !== 'function') return 0;
      const staleThreshold = new Date(now.getTime() - CLEANUP_CONSUMED_GRACE_MS);
      const staleRows = await prisma.oAuthChallenge.findMany({
        where: {
          OR: [
            { expiresAt: { lte: now } },
            { usedAt: { not: null, lte: staleThreshold } },
          ],
        },
        select: { id: true },
        take: CHALLENGE_CLEANUP_BATCH_LIMIT,
      });
      if (!Array.isArray(staleRows) || staleRows.length === 0) return 0;
      const ids = staleRows.map((r) => r.id);
      const deleted = await prisma.oAuthChallenge.deleteMany({
        where: { id: { in: ids } },
      });
      return Number(deleted?.count || 0);
    } catch (_ignoreCleanupErr) {
      return 0;
    }
  }

  async function issueSessionInsideTx(tx, userId, { rememberMe = false, now }) {
    const durationMs = rememberMe ? SESSION_DURATION_MS.rememberMe : SESSION_DURATION_MS.standard;
    const expiresAt = new Date(now.getTime() + durationMs);
    const sessionToken = generateTokenFn();
    const tokenHash = hashTokenFn(sessionToken);
    const csrfToken = generateTokenFn();

    const createdSession = await tx.session.create({
      data: {
        userId,
        tokenHash,
        createdAt: now,
        expiresAt,
        lastUsedAt: now,
        reauthenticatedAt: now,
      },
      select: {
        id: true,
        expiresAt: true,
      },
    });

    return {
      session: {
        id: createdSession.id,
        expiresAt: createdSession.expiresAt,
        rememberMe: Boolean(rememberMe),
      },
      sessionToken,
      csrfToken,
    };
  }

  async function createPendingChallenge(
    {
      purpose,
      redirectPath = null,
      rememberMe = false,
      targetUserId = null,
      targetSessionId = null,
      invitationId = null,
      googleSubject = null,
      googleEmail = null,
      googleName = null,
      emailAuthority = false,
    },
    txClient = prisma
  ) {
    const now = nowFn();
    const challengeToken = generateTokenFn();
    const browserNonce = generateTokenFn();
    await txClient.oAuthChallenge.create({
      data: {
        tokenHash: hashTokenFn(challengeToken),
        browserNonceHash: hashTokenFn(browserNonce),
        purpose,
        redirectPath,
        rememberMe: Boolean(rememberMe),
        targetUserId,
        targetSessionId,
        invitationId,
        googleSubject,
        googleEmail,
        googleName,
        emailAuthority: Boolean(emailAuthority),
        createdAt: now,
        expiresAt: new Date(now.getTime() + OAUTH_CHALLENGE_TTL_MS),
      },
    });

    return {
      pendingCookieValue: `${challengeToken}.${browserNonce}`,
      expiresAt: new Date(now.getTime() + OAUTH_CHALLENGE_TTL_MS),
    };
  }

  /**
   * Starts a Google OAuth 2.0 / OIDC authorization flow (`login`, `register`,
   * `link_authenticated`, `reauth`, or `invitation`).
   */
  async function startOAuthFlow({
    intent = 'login',
    redirectPath = '/select-workspace',
    rememberMe = false,
    authContext = null,
    invitationToken = null,
  } = {}) {
    assertEnabled();
    const now = nowFn();
    await cleanupStaleChallenges(now);

    const safeRedirect = normalizeSafeRedirectPath(redirectPath, '/select-workspace');
    let purpose = null;
    let targetUserId = null;
    let targetSessionId = null;
    let invitationId = null;
    let loginHint;

    if (intent === 'login') {
      purpose = OAuthChallengePurpose.OAUTH_LOGIN;
    } else if (intent === 'register') {
      if (!isPublicRegistrationEnabledFn()) {
        throw new GoogleAuthError(
          GOOGLE_AUTH_ERROR_CODES.REGISTRATION_DISABLED,
          'Public organization registration is currently disabled.',
          403
        );
      }
      purpose = OAuthChallengePurpose.OAUTH_REGISTER;
    } else if (intent === 'link_authenticated') {
      if (!authContext?.user?.id || !authContext?.session?.id) {
        throw new GoogleAuthError(
          GOOGLE_AUTH_ERROR_CODES.UNAUTHENTICATED,
          'Authentication required.',
          401
        );
      }
      const sessionRow = await prisma.session.findUnique({
        where: { id: authContext.session.id },
        select: {
          id: true,
          userId: true,
          revokedAt: true,
          expiresAt: true,
          reauthenticatedAt: true,
          user: {
            select: {
              id: true,
              email: true,
              emailVerifiedAt: true,
              externalIdentities: {
                where: { provider: OAuthProvider.GOOGLE },
                select: { id: true },
              },
            },
          },
        },
      });
      if (
        !sessionRow ||
        sessionRow.userId !== authContext.user.id ||
        sessionRow.revokedAt !== null ||
        !(sessionRow.expiresAt instanceof Date) ||
        now.getTime() >= sessionRow.expiresAt.getTime() ||
        !sessionRow.user ||
        sessionRow.user.emailVerifiedAt === null
      ) {
        throw new GoogleAuthError(
          GOOGLE_AUTH_ERROR_CODES.UNAUTHENTICATED,
          'Verified active session required.',
          401
        );
      }
      if (!isRecentlyReauthenticated(sessionRow.reauthenticatedAt, now)) {
        throw new GoogleAuthError(
          GOOGLE_AUTH_ERROR_CODES.REAUTH_REQUIRED,
          'Please confirm your password or reauthenticate before linking Google.',
          403
        );
      }
      if (
        Array.isArray(sessionRow.user.externalIdentities) &&
        sessionRow.user.externalIdentities.length > 0
      ) {
        throw new GoogleAuthError(
          GOOGLE_AUTH_ERROR_CODES.CONFLICT,
          'A Google account is already linked to this OpsFlow account.',
          409
        );
      }
      purpose = OAuthChallengePurpose.OAUTH_LINK_AUTHENTICATED;
      targetUserId = sessionRow.user.id;
      targetSessionId = sessionRow.id;
      loginHint = sessionRow.user.email;
    } else if (intent === 'reauth') {
      if (!authContext?.user?.id || !authContext?.session?.id) {
        throw new GoogleAuthError(
          GOOGLE_AUTH_ERROR_CODES.UNAUTHENTICATED,
          'Authentication required.',
          401
        );
      }
      const existingGoogle = await prisma.externalIdentity.findUnique({
        where: {
          userId_provider: {
            userId: authContext.user.id,
            provider: OAuthProvider.GOOGLE,
          },
        },
        select: { id: true, email: true },
      });
      if (!existingGoogle) {
        throw new GoogleAuthError(
          GOOGLE_AUTH_ERROR_CODES.CONFLICT,
          'Google Sign-In is not linked to your account.',
          409
        );
      }
      purpose = OAuthChallengePurpose.OAUTH_REAUTH;
      targetUserId = authContext.user.id;
      targetSessionId = authContext.session.id;
      loginHint = existingGoogle.email;
    } else if (intent === 'invitation') {
      const normalizedInviteToken = typeof invitationToken === 'string' ? invitationToken.trim() : '';
      if (!HEX_64_REGEX.test(normalizedInviteToken)) {
        throw new GoogleAuthError(
          GOOGLE_AUTH_ERROR_CODES.INVITE_INVALID,
          'This invitation link is invalid or has expired.',
          400
        );
      }
      const inviteHash = hashTokenFn(normalizedInviteToken);
      const invite = await prisma.invitation.findUnique({
        where: { tokenHash: inviteHash },
        select: {
          id: true,
          email: true,
          role: true,
          status: true,
          expiresAt: true,
        },
      });
      if (
        !invite ||
        invite.status !== InvitationStatus.PENDING ||
        !(invite.expiresAt instanceof Date) ||
        now.getTime() >= invite.expiresAt.getTime() ||
        invite.role === MembershipRole.OWNER
      ) {
        throw new GoogleAuthError(
          GOOGLE_AUTH_ERROR_CODES.INVITE_INVALID,
          'This invitation link is invalid or has expired.',
          400
        );
      }
      purpose = OAuthChallengePurpose.OAUTH_INVITATION;
      invitationId = invite.id;
      loginHint = invite.email;
    } else {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.VALIDATION_ERROR,
        'Unsupported Google authentication intent.',
        400
      );
    }

    const rawState = generateTokenFn();
    const rawNonce = generateTokenFn();
    const browserNonce = generateTokenFn();
    const pkce = createPkcePair(randomBytesFn);

    await prisma.oAuthChallenge.create({
      data: {
        tokenHash: hashTokenFn(rawState),
        browserNonceHash: hashTokenFn(browserNonce),
        purpose,
        codeVerifier: pkce.verifier,
        nonceHash: hashTokenFn(rawNonce),
        redirectPath: safeRedirect,
        rememberMe: Boolean(rememberMe),
        targetUserId,
        targetSessionId,
        invitationId,
        createdAt: now,
        expiresAt: new Date(now.getTime() + OAUTH_CHALLENGE_TTL_MS),
      },
    });

    const authorizationUrl = oidcService.buildAuthorizationUrl({
      state: rawState,
      nonce: rawNonce,
      codeChallenge: pkce.challenge,
      loginHint,
    });

    return {
      authorizationUrl,
      browserNonce,
      expiresAt: new Date(now.getTime() + OAUTH_CHALLENGE_TTL_MS),
    };
  }

  /**
   * Handles Google's OAuth 2.0 callback:
   * 1. Consumes state/browser-bound PKCE challenge atomically BEFORE token exchange (replay safe).
   * 2. Exchanges code + codeVerifier and verifies Google ID token cryptographically.
   * 3. Dispatches exact authenticated, linking, registration, reauth, or invitation outcome.
   */
  async function handleOAuthCallback({
    code,
    state,
    oauthError,
    browserNonce,
    authContext = null,
  } = {}) {
    assertEnabled();

    if (oauthError) {
      return {
        action: 'error_redirect',
        redirectTo: '/login?googleError=cancelled',
      };
    }

    const cleanState = typeof state === 'string' ? state.trim() : '';
    const cleanCode = typeof code === 'string' ? code.trim() : '';
    const cleanBrowserNonce = typeof browserNonce === 'string' ? browserNonce.trim() : '';

    if (
      !HEX_64_REGEX.test(cleanState) ||
      !HEX_64_REGEX.test(cleanBrowserNonce) ||
      cleanCode.length === 0
    ) {
      return {
        action: 'error_redirect',
        redirectTo: '/login?googleError=challenge_invalid',
      };
    }

    const stateHash = hashTokenFn(cleanState);
    const browserNonceHash = hashTokenFn(cleanBrowserNonce);
    const claimNow = nowFn();

    // Atomic single-use claim before calling Google token endpoint (prevents code replay)
    let claimedChallenge;
    try {
      claimedChallenge = await prisma.$transaction(async (tx) => {
        const record = await tx.oAuthChallenge.findUnique({
          where: { tokenHash: stateHash },
          select: {
            id: true,
            browserNonceHash: true,
            purpose: true,
            codeVerifier: true,
            nonceHash: true,
            redirectPath: true,
            rememberMe: true,
            targetUserId: true,
            targetSessionId: true,
            invitationId: true,
            expiresAt: true,
            usedAt: true,
          },
        });

        if (
          !record ||
          !INITIATION_PURPOSES.has(record.purpose) ||
          record.usedAt !== null ||
          !(record.expiresAt instanceof Date) ||
          claimNow.getTime() >= record.expiresAt.getTime() ||
          record.browserNonceHash !== browserNonceHash ||
          typeof record.codeVerifier !== 'string' ||
          record.codeVerifier.length === 0 ||
          typeof record.nonceHash !== 'string'
        ) {
          return null;
        }

        const updated = await tx.oAuthChallenge.updateMany({
          where: {
            id: record.id,
            tokenHash: stateHash,
            browserNonceHash,
            usedAt: null,
            expiresAt: { gt: claimNow },
          },
          data: {
            usedAt: claimNow,
            // Clear PKCE verifier material immediately upon consumption
            codeVerifier: null,
          },
        });

        if (updated.count !== 1) {
          return null;
        }

        return record;
      });
    } catch (_dbErr) {
      return {
        action: 'error_redirect',
        redirectTo: '/login?googleError=server_error',
      };
    }

    if (!claimedChallenge) {
      return {
        action: 'error_redirect',
        redirectTo: '/login?googleError=challenge_invalid',
      };
    }

    let googleIdentity;
    try {
      googleIdentity = await oidcService.exchangeCodeAndVerify({
        code: cleanCode,
        codeVerifier: claimedChallenge.codeVerifier,
        expectedNonceHash: claimedChallenge.nonceHash,
      });
    } catch (oidcErr) {
      const errorKey =
        oidcErr instanceof GoogleOidcError &&
        oidcErr.code === GOOGLE_OIDC_ERROR_CODES.EMAIL_NOT_VERIFIED
          ? 'google_email_unverified'
          : 'verification_failed';
      return {
        action: 'error_redirect',
        redirectTo:
          claimedChallenge.purpose === OAuthChallengePurpose.OAUTH_LINK_AUTHENTICATED ||
          claimedChallenge.purpose === OAuthChallengePurpose.OAUTH_REAUTH
            ? `/account?googleError=${errorKey}`
            : `/login?googleError=${errorKey}`,
      };
    }

    const flowNow = nowFn();

    // 1. OAUTH_REAUTH — refresh recent reauthentication on current active session
    if (claimedChallenge.purpose === OAuthChallengePurpose.OAUTH_REAUTH) {
      if (
        !authContext?.user?.id ||
        !authContext?.session?.id ||
        authContext.user.id !== claimedChallenge.targetUserId ||
        authContext.session.id !== claimedChallenge.targetSessionId
      ) {
        return {
          action: 'error_redirect',
          redirectTo: '/account?googleError=session_mismatch',
        };
      }

      const reauthOutcome = await prisma.$transaction(async (tx) => {
        await lockUserRowForAuthFn(tx, claimedChallenge.targetUserId);
        const sessionRow = await tx.session.findUnique({
          where: { id: claimedChallenge.targetSessionId },
          select: { id: true, userId: true, revokedAt: true, expiresAt: true },
        });
        if (
          !sessionRow ||
          sessionRow.userId !== claimedChallenge.targetUserId ||
          sessionRow.revokedAt !== null ||
          !(sessionRow.expiresAt instanceof Date) ||
          flowNow.getTime() >= sessionRow.expiresAt.getTime()
        ) {
          return { ok: false, error: 'session_mismatch' };
        }

        const existingLink = await tx.externalIdentity.findUnique({
          where: {
            provider_providerSubject: {
              provider: OAuthProvider.GOOGLE,
              providerSubject: googleIdentity.subject,
            },
          },
          select: { id: true, userId: true },
        });
        if (!existingLink || existingLink.userId !== claimedChallenge.targetUserId) {
          return { ok: false, error: 'account_mismatch' };
        }

        await tx.session.update({
          where: { id: sessionRow.id },
          data: { reauthenticatedAt: flowNow, lastUsedAt: flowNow },
        });
        await tx.externalIdentity.update({
          where: { id: existingLink.id },
          data: {
            email: googleIdentity.email,
            emailAuthority: googleIdentity.emailAuthority,
            lastUsedAt: flowNow,
          },
        });
        return { ok: true };
      });

      if (!reauthOutcome.ok) {
        return {
          action: 'error_redirect',
          redirectTo: `/account?googleError=${reauthOutcome.error}`,
        };
      }

      const nextTarget = normalizeSafeRedirectPath(claimedChallenge.redirectPath, '/account');
      return {
        action: 'redirect',
        redirectTo: nextTarget,
      };
    }

    // 2. OAUTH_LINK_AUTHENTICATED — bind Google identity to initiating verified session/user
    if (claimedChallenge.purpose === OAuthChallengePurpose.OAUTH_LINK_AUTHENTICATED) {
      if (
        !authContext?.user?.id ||
        !authContext?.session?.id ||
        authContext.user.id !== claimedChallenge.targetUserId ||
        authContext.session.id !== claimedChallenge.targetSessionId
      ) {
        return {
          action: 'error_redirect',
          redirectTo: '/account?googleError=session_mismatch',
        };
      }

      try {
        const linkOutcome = await prisma.$transaction(async (tx) => {
          await lockUserRowForAuthFn(tx, claimedChallenge.targetUserId);

          const sessionRow = await tx.session.findUnique({
            where: { id: claimedChallenge.targetSessionId },
            select: {
              id: true,
              userId: true,
              revokedAt: true,
              expiresAt: true,
              reauthenticatedAt: true,
            },
          });
          if (
            !sessionRow ||
            sessionRow.userId !== claimedChallenge.targetUserId ||
            sessionRow.revokedAt !== null ||
            !(sessionRow.expiresAt instanceof Date) ||
            flowNow.getTime() >= sessionRow.expiresAt.getTime() ||
            !isRecentlyReauthenticated(sessionRow.reauthenticatedAt, flowNow)
          ) {
            return { ok: false, error: 'reauth_required' };
          }

          const userRow = await tx.user.findUnique({
            where: { id: claimedChallenge.targetUserId },
            select: { id: true, email: true, emailVerifiedAt: true },
          });
          if (!userRow || userRow.emailVerifiedAt === null) {
            return { ok: false, error: 'email_not_verified' };
          }
          if (userRow.email.toLowerCase() !== googleIdentity.email.toLowerCase()) {
            return { ok: false, error: 'email_mismatch' };
          }

          const subjectMatch = await tx.externalIdentity.findUnique({
            where: {
              provider_providerSubject: {
                provider: OAuthProvider.GOOGLE,
                providerSubject: googleIdentity.subject,
              },
            },
            select: { id: true },
          });
          if (subjectMatch) {
            return { ok: false, error: 'already_linked' };
          }

          const userMatch = await tx.externalIdentity.findUnique({
            where: {
              userId_provider: {
                userId: userRow.id,
                provider: OAuthProvider.GOOGLE,
              },
            },
            select: { id: true },
          });
          if (userMatch) {
            return { ok: false, error: 'already_linked' };
          }

          await tx.externalIdentity.create({
            data: {
              userId: userRow.id,
              provider: OAuthProvider.GOOGLE,
              providerSubject: googleIdentity.subject,
              email: googleIdentity.email,
              emailAuthority: googleIdentity.emailAuthority,
              lastUsedAt: flowNow,
            },
          });
          return { ok: true };
        });

        if (!linkOutcome.ok) {
          return {
            action: 'error_redirect',
            redirectTo: `/account?googleError=${linkOutcome.error}`,
          };
        }

        return {
          action: 'redirect',
          redirectTo: '/account?googleStatus=linked',
        };
      } catch (err) {
        if (err?.code === 'P2002') {
          return {
            action: 'error_redirect',
            redirectTo: '/account?googleError=already_linked',
          };
        }
        return {
          action: 'error_redirect',
          redirectTo: '/account?googleError=server_error',
        };
      }
    }

    // 3. OAUTH_INVITATION — handle invitation flow safely without ever reconstructing raw token URLs
    if (claimedChallenge.purpose === OAuthChallengePurpose.OAUTH_INVITATION) {
      if (!claimedChallenge.invitationId) {
        return {
          action: 'error_redirect',
          redirectTo: '/login?googleError=invite_invalid',
        };
      }

      const inviteRecord = await prisma.invitation.findUnique({
        where: { id: claimedChallenge.invitationId },
        select: {
          id: true,
          organizationId: true,
          email: true,
          role: true,
          status: true,
          expiresAt: true,
          createdAt: true,
          organization: { select: { id: true, name: true, slug: true } },
        },
      });

      if (
        !inviteRecord ||
        inviteRecord.status !== InvitationStatus.PENDING ||
        !(inviteRecord.expiresAt instanceof Date) ||
        flowNow.getTime() >= inviteRecord.expiresAt.getTime() ||
        inviteRecord.role === MembershipRole.OWNER
      ) {
        return {
          action: 'error_redirect',
          redirectTo: '/login?googleError=invite_invalid',
        };
      }

      if (inviteRecord.email.toLowerCase() !== googleIdentity.email.toLowerCase()) {
        return {
          action: 'error_redirect',
          redirectTo: '/accept-invitation?googleError=invite_email_mismatch',
        };
      }

      const linkedIdentity = await prisma.externalIdentity.findUnique({
        where: {
          provider_providerSubject: {
            provider: OAuthProvider.GOOGLE,
            providerSubject: googleIdentity.subject,
          },
        },
        select: { id: true, userId: true },
      });

      if (linkedIdentity) {
        // Already-linked Google user accepts invitation atomically inside tx
        const inviteTxResult = await prisma.$transaction(async (tx) => {
          await lockUserRowForAuthFn(tx, linkedIdentity.userId);
          const userRow = await tx.user.findUnique({
            where: { id: linkedIdentity.userId },
            select: { id: true, fullName: true, email: true, emailVerifiedAt: true },
          });
          if (!userRow || userRow.emailVerifiedAt === null) {
            return { ok: false, redirectTo: '/login?googleError=email_not_verified' };
          }
          if (userRow.email.toLowerCase() !== inviteRecord.email.toLowerCase()) {
            return { ok: false, redirectTo: '/accept-invitation?googleError=invite_email_mismatch' };
          }

          const freshInvite = await tx.invitation.findUnique({
            where: { id: inviteRecord.id },
            select: { id: true, status: true, expiresAt: true, createdAt: true, role: true },
          });
          if (
            !freshInvite ||
            freshInvite.status !== InvitationStatus.PENDING ||
            !(freshInvite.expiresAt instanceof Date) ||
            flowNow.getTime() >= freshInvite.expiresAt.getTime() ||
            freshInvite.role === MembershipRole.OWNER
          ) {
            return { ok: false, redirectTo: '/login?googleError=invite_invalid' };
          }

          const existingMembership = await tx.membership.findUnique({
            where: {
              userId_organizationId: {
                userId: userRow.id,
                organizationId: inviteRecord.organizationId,
              },
            },
            select: { id: true },
          });
          if (existingMembership) {
            return { ok: false, redirectTo: '/login?googleError=already_member' };
          }

          const acceptTime = clampAcceptTime(flowNow, freshInvite.createdAt);
          const consumed = await tx.invitation.updateMany({
            where: {
              id: inviteRecord.id,
              status: InvitationStatus.PENDING,
              expiresAt: { gt: acceptTime },
            },
            data: {
              status: InvitationStatus.ACCEPTED,
              acceptedAt: acceptTime,
            },
          });
          if (consumed.count !== 1) {
            return { ok: false, redirectTo: '/login?googleError=invite_invalid' };
          }

          const membership = await tx.membership.create({
            data: {
              userId: userRow.id,
              organizationId: inviteRecord.organizationId,
              role: inviteRecord.role,
              status: MembershipStatus.ACTIVE,
            },
            select: { id: true, role: true, status: true },
          });

          await tx.activityLog.create({
            data: {
              organizationId: inviteRecord.organizationId,
              actorMembershipId: membership.id,
              entityType: ActivityEntityType.ORGANIZATION,
              entityId: inviteRecord.organizationId,
              action: 'INVITATION_ACCEPTED',
              summary: `${userRow.fullName} joined ${inviteRecord.organization.name} as ${inviteRecord.role}`,
              metadata: { invitationId: inviteRecord.id, membershipId: membership.id },
              createdAt: acceptTime,
            },
          });

          await tx.notification.create({
            data: {
              organizationId: inviteRecord.organizationId,
              recipientMembershipId: membership.id,
              type: NotificationType.GENERAL,
              title: `Welcome to ${inviteRecord.organization.name}`,
              message: `You have joined ${inviteRecord.organization.name} as ${inviteRecord.role}.`,
              entityType: ActivityEntityType.ORGANIZATION,
              entityId: inviteRecord.organizationId,
              createdAt: acceptTime,
            },
          });

          await tx.externalIdentity.update({
            where: { id: linkedIdentity.id },
            data: { email: googleIdentity.email, lastUsedAt: flowNow },
          });

          const sessionData = await issueSessionInsideTx(tx, userRow.id, { now: flowNow });
          return { ok: true, sessionData };
        });

        if (!inviteTxResult.ok) {
          return { action: 'error_redirect', redirectTo: inviteTxResult.redirectTo };
        }
        return {
          action: 'session_redirect',
          redirectTo: '/select-workspace?auto=1',
          ...inviteTxResult.sessionData,
        };
      }

      // No Google link yet: check if email already belongs to an OpsFlow user
      const existingInviteUser = await prisma.user.findUnique({
        where: { email: googleIdentity.email },
        select: { id: true },
      });

      if (existingInviteUser) {
        const { pendingCookieValue } = await createPendingChallenge({
          purpose: OAuthChallengePurpose.PENDING_LINK_FOR_INVITE,
          targetUserId: existingInviteUser.id,
          invitationId: inviteRecord.id,
          googleSubject: googleIdentity.subject,
          googleEmail: googleIdentity.email,
          googleName: googleIdentity.fullName,
          emailAuthority: googleIdentity.emailAuthority,
        });
        return {
          action: 'pending_redirect',
          redirectTo: '/accept-invitation?googleAction=link',
          pendingCookieValue,
        };
      }

      const { pendingCookieValue } = await createPendingChallenge({
        purpose: OAuthChallengePurpose.PENDING_ACCEPT_INVITE_NEW_USER,
        invitationId: inviteRecord.id,
        googleSubject: googleIdentity.subject,
        googleEmail: googleIdentity.email,
        googleName: googleIdentity.fullName,
        emailAuthority: googleIdentity.emailAuthority,
      });
      return {
        action: 'pending_redirect',
        redirectTo: '/accept-invitation?google=complete',
        pendingCookieValue,
      };
    }

    // 4. OAUTH_LOGIN or OAUTH_REGISTER
    const existingIdentity = await prisma.externalIdentity.findUnique({
      where: {
        provider_providerSubject: {
          provider: OAuthProvider.GOOGLE,
          providerSubject: googleIdentity.subject,
        },
      },
      select: { id: true, userId: true },
    });

    if (existingIdentity) {
      const loginTx = await prisma.$transaction(async (tx) => {
        await lockUserRowForAuthFn(tx, existingIdentity.userId);
        const userRow = await tx.user.findUnique({
          where: { id: existingIdentity.userId },
          select: { id: true, emailVerifiedAt: true },
        });
        if (!userRow) {
          return { ok: false, redirectTo: '/login?googleError=verification_failed' };
        }
        if (userRow.emailVerifiedAt === null) {
          return { ok: false, redirectTo: '/login?googleError=email_not_verified' };
        }

        await tx.externalIdentity.update({
          where: { id: existingIdentity.id },
          data: {
            email: googleIdentity.email,
            emailAuthority: googleIdentity.emailAuthority,
            lastUsedAt: flowNow,
          },
        });

        const sessionData = await issueSessionInsideTx(tx, userRow.id, {
          rememberMe: Boolean(claimedChallenge.rememberMe),
          now: flowNow,
        });
        return { ok: true, sessionData };
      });

      if (!loginTx.ok) {
        return { action: 'error_redirect', redirectTo: loginTx.redirectTo };
      }

      const rawNext = normalizeSafeRedirectPath(claimedChallenge.redirectPath, '/select-workspace');
      const finalRedirect =
        rawNext === '/select-workspace' ? '/select-workspace?auto=1' : rawNext;
      return {
        action: 'session_redirect',
        redirectTo: finalRedirect,
        ...loginTx.sessionData,
      };
    }

    // Unlinked Google identity — check whether an existing OpsFlow email user exists
    const existingEmailUser = await prisma.user.findUnique({
      where: { email: googleIdentity.email },
      select: { id: true },
    });

    if (existingEmailUser) {
      const { pendingCookieValue } = await createPendingChallenge({
        purpose: OAuthChallengePurpose.PENDING_LINK_EXISTING_ACCOUNT,
        targetUserId: existingEmailUser.id,
        redirectPath: normalizeSafeRedirectPath(claimedChallenge.redirectPath, '/select-workspace'),
        rememberMe: Boolean(claimedChallenge.rememberMe),
        googleSubject: googleIdentity.subject,
        googleEmail: googleIdentity.email,
        googleName: googleIdentity.fullName,
        emailAuthority: googleIdentity.emailAuthority,
      });

      return {
        action: 'pending_redirect',
        redirectTo: '/login?googleAction=link',
        pendingCookieValue,
      };
    }

    // Brand-new email user: enforce PUBLIC_REGISTRATION_ENABLED fail-closed
    if (!isPublicRegistrationEnabledFn()) {
      return {
        action: 'error_redirect',
        redirectTo: '/register?googleError=registration_disabled',
      };
    }

    const { pendingCookieValue } = await createPendingChallenge({
      purpose: OAuthChallengePurpose.PENDING_REGISTER_ORG,
      redirectPath: '/select-workspace',
      rememberMe: Boolean(claimedChallenge.rememberMe),
      googleSubject: googleIdentity.subject,
      googleEmail: googleIdentity.email,
      googleName: googleIdentity.fullName,
      emailAuthority: googleIdentity.emailAuthority,
    });

    return {
      action: 'pending_redirect',
      redirectTo: '/register?google=complete',
      pendingCookieValue,
    };
  }

  /**
   * Returns sanitized metadata for the current browser-bound `PENDING_*` challenge
   * without exposing hashes, Google `sub`, or raw tokens.
   */
  async function getPendingChallenge(rawPendingCookie) {
    assertEnabled();
    const parsedCookie = parsePendingCookieToken(rawPendingCookie);
    if (!parsedCookie) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.CHALLENGE_INVALID,
        'Google authentication session has expired or is invalid. Please start again.',
        400
      );
    }

    const tokenHash = hashTokenFn(parsedCookie.challengeToken);
    const browserNonceHash = hashTokenFn(parsedCookie.browserNonce);
    const now = nowFn();

    const record = await prisma.oAuthChallenge.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        browserNonceHash: true,
        purpose: true,
        googleEmail: true,
        googleName: true,
        emailAuthority: true,
        expiresAt: true,
        usedAt: true,
        targetUser: {
          select: {
            id: true,
            email: true,
            passwordHash: true,
            emailVerifiedAt: true,
          },
        },
        invitation: {
          select: {
            id: true,
            role: true,
            status: true,
            expiresAt: true,
            organization: {
              select: { id: true, name: true, slug: true },
            },
            invitedByMembership: {
              select: { user: { select: { fullName: true } } },
            },
          },
        },
      },
    });

    if (
      !record ||
      !PENDING_PURPOSES.has(record.purpose) ||
      record.usedAt !== null ||
      !(record.expiresAt instanceof Date) ||
      now.getTime() >= record.expiresAt.getTime() ||
      record.browserNonceHash !== browserNonceHash
    ) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.CHALLENGE_INVALID,
        'Google authentication session has expired or is invalid. Please start again.',
        400
      );
    }

    if (
      (record.purpose === OAuthChallengePurpose.PENDING_ACCEPT_INVITE_NEW_USER ||
        record.purpose === OAuthChallengePurpose.PENDING_LINK_FOR_INVITE) &&
      (!record.invitation ||
        record.invitation.status !== InvitationStatus.PENDING ||
        !(record.invitation.expiresAt instanceof Date) ||
        now.getTime() >= record.invitation.expiresAt.getTime())
    ) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.INVITE_INVALID,
        'This invitation link is invalid or has expired.',
        400
      );
    }

    const actionMap = {
      [OAuthChallengePurpose.PENDING_LINK_EXISTING_ACCOUNT]: 'link',
      [OAuthChallengePurpose.PENDING_REGISTER_ORG]: 'register',
      [OAuthChallengePurpose.PENDING_ACCEPT_INVITE_NEW_USER]: 'accept_invite',
      [OAuthChallengePurpose.PENDING_LINK_FOR_INVITE]: 'link_invite',
    };

    return {
      action: actionMap[record.purpose],
      purpose: record.purpose,
      email: record.googleEmail,
      suggestedFullName: record.googleName || '',
      emailAuthority: Boolean(record.emailAuthority),
      hasPassword:
        record.targetUser ? typeof record.targetUser.passwordHash === 'string' && record.targetUser.passwordHash.length > 0 : null,
      accountEmailVerified: record.targetUser ? record.targetUser.emailVerifiedAt !== null : null,
      invitation: record.invitation
        ? {
            role: record.invitation.role,
            organizationName: record.invitation.organization?.name || 'OpsFlow Workspace',
            invitedByName:
              record.invitation.invitedByMembership?.user?.fullName || 'Workspace Administrator',
          }
        : null,
      expiresAt: record.expiresAt,
    };
  }

  async function cancelPendingChallenge(rawPendingCookie) {
    const parsedCookie = parsePendingCookieToken(rawPendingCookie);
    if (!parsedCookie) {
      return { cleared: true };
    }
    const tokenHash = hashTokenFn(parsedCookie.challengeToken);
    const browserNonceHash = hashTokenFn(parsedCookie.browserNonce);
    const now = nowFn();

    await prisma.oAuthChallenge.updateMany({
      where: {
        tokenHash,
        browserNonceHash,
        usedAt: null,
      },
      data: { usedAt: now },
    });
    return { cleared: true };
  }

  /**
   * Completes first-time linking of a Google account to an existing password user
   * after verifying the user's current OpsFlow password (supports Decision 2 & Decision 3).
   */
  async function completeExistingAccountLink({ rawPendingCookie, password, rememberMe = false } = {}) {
    assertEnabled();
    const parsedCookie = parsePendingCookieToken(rawPendingCookie);
    if (!parsedCookie) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.CHALLENGE_INVALID,
        'Google linking session has expired. Please start again.',
        400
      );
    }

    const tokenHash = hashTokenFn(parsedCookie.challengeToken);
    const browserNonceHash = hashTokenFn(parsedCookie.browserNonce);
    const preNow = nowFn();

    const challenge = await prisma.oAuthChallenge.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        browserNonceHash: true,
        purpose: true,
        targetUserId: true,
        redirectPath: true,
        rememberMe: true,
        googleSubject: true,
        googleEmail: true,
        emailAuthority: true,
        expiresAt: true,
        usedAt: true,
      },
    });

    if (
      !challenge ||
      challenge.purpose !== OAuthChallengePurpose.PENDING_LINK_EXISTING_ACCOUNT ||
      challenge.usedAt !== null ||
      !(challenge.expiresAt instanceof Date) ||
      preNow.getTime() >= challenge.expiresAt.getTime() ||
      challenge.browserNonceHash !== browserNonceHash ||
      !challenge.targetUserId ||
      !challenge.googleSubject ||
      !challenge.googleEmail
    ) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.CHALLENGE_INVALID,
        'Google linking session has expired. Please start again.',
        400
      );
    }

    const targetUser = await prisma.user.findUnique({
      where: { id: challenge.targetUserId },
      select: { id: true, email: true, passwordHash: true, emailVerifiedAt: true },
    });

    if (!targetUser || typeof targetUser.passwordHash !== 'string' || targetUser.passwordHash.length === 0) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.INVALID_CREDENTIALS,
        'Invalid email or password.',
        401
      );
    }

    const passwordMatches = (await verifyPasswordFn(targetUser.passwordHash, password)) === true;
    if (!passwordMatches) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.INVALID_CREDENTIALS,
        'Invalid password. Enter your current OpsFlow password to link Google.',
        401
      );
    }

    try {
      return await prisma.$transaction(async (tx) => {
        await lockUserRowForAuthFn(tx, targetUser.id);
        const txNow = nowFn();

        const freshUser = await tx.user.findUnique({
          where: { id: targetUser.id },
          select: {
            id: true,
            fullName: true,
            email: true,
            passwordHash: true,
            emailVerifiedAt: true,
          },
        });

        if (
          !freshUser ||
          typeof freshUser.passwordHash !== 'string' ||
          freshUser.passwordHash !== targetUser.passwordHash
        ) {
          throw new GoogleAuthError(
            GOOGLE_AUTH_ERROR_CODES.INVALID_CREDENTIALS,
            'Invalid password. Enter your current OpsFlow password to link Google.',
            401
          );
        }

        const consumed = await tx.oAuthChallenge.updateMany({
          where: {
            id: challenge.id,
            tokenHash,
            browserNonceHash,
            usedAt: null,
            expiresAt: { gt: txNow },
          },
          data: { usedAt: txNow },
        });
        if (consumed.count !== 1) {
          throw new GoogleAuthError(
            GOOGLE_AUTH_ERROR_CODES.CHALLENGE_INVALID,
            'Google linking session has expired. Please start again.',
            400
          );
        }

        const [subjectConflict, userConflict] = await Promise.all([
          tx.externalIdentity.findUnique({
            where: {
              provider_providerSubject: {
                provider: OAuthProvider.GOOGLE,
                providerSubject: challenge.googleSubject,
              },
            },
            select: { id: true },
          }),
          tx.externalIdentity.findUnique({
            where: {
              userId_provider: {
                userId: freshUser.id,
                provider: OAuthProvider.GOOGLE,
              },
            },
            select: { id: true },
          }),
        ]);
        if (subjectConflict || userConflict) {
          throw new GoogleAuthError(
            GOOGLE_AUTH_ERROR_CODES.CONFLICT,
            'This Google account or OpsFlow account is already linked.',
            409
          );
        }

        let isEmailVerifiedNow = freshUser.emailVerifiedAt !== null;
        if (
          !isEmailVerifiedNow &&
          challenge.emailAuthority === true &&
          freshUser.email.toLowerCase() === challenge.googleEmail.toLowerCase()
        ) {
          await tx.user.update({
            where: { id: freshUser.id },
            data: { emailVerifiedAt: txNow },
          });
          await tx.authToken.updateMany({
            where: {
              userId: freshUser.id,
              type: AuthTokenType.EMAIL_VERIFICATION,
              usedAt: null,
              revokedAt: null,
            },
            data: { revokedAt: txNow },
          });
          isEmailVerifiedNow = true;
        }

        await tx.externalIdentity.create({
          data: {
            userId: freshUser.id,
            provider: OAuthProvider.GOOGLE,
            providerSubject: challenge.googleSubject,
            email: challenge.googleEmail,
            emailAuthority: Boolean(challenge.emailAuthority),
            lastUsedAt: txNow,
          },
        });

        if (!isEmailVerifiedNow) {
          return {
            linked: true,
            emailVerified: false,
            requiresEmailVerification: true,
            email: freshUser.email,
            user: {
              id: freshUser.id,
              fullName: freshUser.fullName,
              email: freshUser.email,
              emailVerified: false,
            },
          };
        }

        const sessionData = await issueSessionInsideTx(tx, freshUser.id, {
          rememberMe: Boolean(rememberMe || challenge.rememberMe),
          now: txNow,
        });

        return {
          linked: true,
          emailVerified: true,
          requiresEmailVerification: false,
          user: {
            id: freshUser.id,
            fullName: freshUser.fullName,
            email: freshUser.email,
            emailVerified: true,
          },
          ...sessionData,
          redirectTo: normalizeSafeRedirectPath(challenge.redirectPath, '/select-workspace'),
        };
      });
    } catch (err) {
      if (err instanceof GoogleAuthError) throw err;
      if (err?.code === 'P2002') {
        throw new GoogleAuthError(
          GOOGLE_AUTH_ERROR_CODES.CONFLICT,
          'This Google account or OpsFlow account is already linked.',
          409
        );
      }
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.INTERNAL_SERVER_ERROR,
        'Unable to link Google account due to an internal error.',
        500
      );
    }
  }

  /**
   * Completes organization registration using a Google-authenticated new user (`B2`).
   * Enforces PUBLIC_REGISTRATION_ENABLED fail-closed and email authority policy.
   */
  async function completeGoogleRegistration({ rawPendingCookie, companyName, fullName } = {}) {
    assertEnabled();
    if (!isPublicRegistrationEnabledFn()) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.REGISTRATION_DISABLED,
        'Public organization registration is currently disabled.',
        403
      );
    }

    const parsedCookie = parsePendingCookieToken(rawPendingCookie);
    if (!parsedCookie) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.CHALLENGE_INVALID,
        'Google registration session has expired. Please start again.',
        400
      );
    }

    const tokenHash = hashTokenFn(parsedCookie.challengeToken);
    const browserNonceHash = hashTokenFn(parsedCookie.browserNonce);
    const baseSlug = generateBaseSlugFn(companyName);

    const preChallenge = await prisma.oAuthChallenge.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        browserNonceHash: true,
        purpose: true,
        googleSubject: true,
        googleEmail: true,
        emailAuthority: true,
        rememberMe: true,
        expiresAt: true,
        usedAt: true,
      },
    });

    const preNow = nowFn();
    if (
      !preChallenge ||
      preChallenge.purpose !== OAuthChallengePurpose.PENDING_REGISTER_ORG ||
      preChallenge.usedAt !== null ||
      !(preChallenge.expiresAt instanceof Date) ||
      preNow.getTime() >= preChallenge.expiresAt.getTime() ||
      preChallenge.browserNonceHash !== browserNonceHash ||
      !preChallenge.googleSubject ||
      !preChallenge.googleEmail
    ) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.CHALLENGE_INVALID,
        'Google registration session has expired. Please start again.',
        400
      );
    }

    let createdOutcome = null;
    for (let attempt = 1; attempt <= MAX_GOOGLE_REGISTER_SLUG_ATTEMPTS; attempt += 1) {
      const slugCandidate = generateSlugCandidateFn(baseSlug, attempt);
      if (!isValidSlugFn(slugCandidate)) {
        throw new GoogleAuthError(
          GOOGLE_AUTH_ERROR_CODES.INTERNAL_SERVER_ERROR,
          'Unable to complete organization registration.',
          500
        );
      }

      let stage = 'START';
      try {
        createdOutcome = await prisma.$transaction(async (tx) => {
          const txNow = nowFn();
          stage = 'CHALLENGE_CONSUME';
          const consumed = await tx.oAuthChallenge.updateMany({
            where: {
              id: preChallenge.id,
              tokenHash,
              browserNonceHash,
              usedAt: null,
              expiresAt: { gt: txNow },
            },
            data: { usedAt: txNow },
          });
          if (consumed.count !== 1) {
            throw new GoogleAuthError(
              GOOGLE_AUTH_ERROR_CODES.CHALLENGE_INVALID,
              'Google registration session has expired. Please start again.',
              400
            );
          }

          const isVerifiedNow = preChallenge.emailAuthority === true;
          stage = 'USER_CREATE';
          const user = await tx.user.create({
            data: {
              fullName,
              email: preChallenge.googleEmail,
              passwordHash: null,
              emailVerifiedAt: isVerifiedNow ? txNow : null,
            },
            select: { id: true, fullName: true, email: true, emailVerifiedAt: true },
          });

          stage = 'IDENTITY_CREATE';
          await tx.externalIdentity.create({
            data: {
              userId: user.id,
              provider: OAuthProvider.GOOGLE,
              providerSubject: preChallenge.googleSubject,
              email: preChallenge.googleEmail,
              emailAuthority: Boolean(preChallenge.emailAuthority),
              lastUsedAt: txNow,
            },
          });

          stage = 'ORGANIZATION_CREATE';
          const organization = await tx.organization.create({
            data: {
              name: companyName,
              slug: slugCandidate,
            },
            select: { id: true, name: true, slug: true },
          });

          stage = 'MEMBERSHIP_CREATE';
          const membership = await tx.membership.create({
            data: {
              userId: user.id,
              organizationId: organization.id,
              role: MembershipRole.OWNER,
              status: MembershipStatus.ACTIVE,
            },
            select: { id: true, role: true, status: true },
          });

          let sessionData = null;
          if (isVerifiedNow) {
            sessionData = await issueSessionInsideTx(tx, user.id, {
              rememberMe: Boolean(preChallenge.rememberMe),
              now: txNow,
            });
          }

          return {
            user: {
              id: user.id,
              fullName: user.fullName,
              email: user.email,
              emailVerified: isVerifiedNow,
            },
            organization,
            membership,
            requiresEmailVerification: !isVerifiedNow,
            ...(sessionData || {}),
          };
        });
        break;
      } catch (err) {
        if (err instanceof GoogleAuthError) throw err;
        const constraint = err?.meta?.driverAdapterError?.cause?.constraint?.index;
        if (err?.code === 'P2002' && stage === 'ORGANIZATION_CREATE' && constraint === 'uq_organizations_slug') {
          if (attempt < MAX_GOOGLE_REGISTER_SLUG_ATTEMPTS) {
            continue;
          }
          throw new GoogleAuthError(
            GOOGLE_AUTH_ERROR_CODES.CONFLICT,
            'Unable to complete organization registration.',
            409
          );
        }
        if (err?.code === 'P2002') {
          throw new GoogleAuthError(
            GOOGLE_AUTH_ERROR_CODES.CONFLICT,
            'An account with this email or Google identity already exists.',
            409
          );
        }
        throw new GoogleAuthError(
          GOOGLE_AUTH_ERROR_CODES.INTERNAL_SERVER_ERROR,
          'Unable to complete registration due to an internal error.',
          500
        );
      }
    }

    if (!createdOutcome) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.CONFLICT,
        'Unable to complete organization registration.',
        409
      );
    }

    if (createdOutcome.requiresEmailVerification) {
      let verificationEmailSent = false;
      try {
        const dispatchOutcome = await sendVerificationForUserFn({
          userId: createdOutcome.user.id,
          organizationName: createdOutcome.organization?.name,
        });
        verificationEmailSent = dispatchOutcome?.delivered !== false;
      } catch (_ignoreMailErr) {
        verificationEmailSent = false;
      }
      return {
        ...createdOutcome,
        verificationEmailSent,
      };
    }

    return {
      ...createdOutcome,
      verificationEmailSent: false,
    };
  }

  /**
   * Completes invited new-user onboarding via Google authentication (`B3`).
   */
  async function completeGoogleInviteNewUser({ rawPendingCookie, fullName } = {}) {
    assertEnabled();
    const parsedCookie = parsePendingCookieToken(rawPendingCookie);
    if (!parsedCookie) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.CHALLENGE_INVALID,
        'Google invitation session has expired. Please start again.',
        400
      );
    }

    const tokenHash = hashTokenFn(parsedCookie.challengeToken);
    const browserNonceHash = hashTokenFn(parsedCookie.browserNonce);

    let txOutcome;
    try {
      txOutcome = await prisma.$transaction(async (tx) => {
        const txNow = nowFn();
        const challenge = await tx.oAuthChallenge.findUnique({
          where: { tokenHash },
          select: {
            id: true,
            browserNonceHash: true,
            purpose: true,
            invitationId: true,
            googleSubject: true,
            googleEmail: true,
            emailAuthority: true,
            expiresAt: true,
            usedAt: true,
          },
        });

        if (
          !challenge ||
          challenge.purpose !== OAuthChallengePurpose.PENDING_ACCEPT_INVITE_NEW_USER ||
          challenge.usedAt !== null ||
          !(challenge.expiresAt instanceof Date) ||
          txNow.getTime() >= challenge.expiresAt.getTime() ||
          challenge.browserNonceHash !== browserNonceHash ||
          !challenge.invitationId ||
          !challenge.googleSubject ||
          !challenge.googleEmail
        ) {
          throw new GoogleAuthError(
            GOOGLE_AUTH_ERROR_CODES.CHALLENGE_INVALID,
            'Google invitation session has expired. Please start again.',
            400
          );
        }

        const consumedChallenge = await tx.oAuthChallenge.updateMany({
          where: {
            id: challenge.id,
            tokenHash,
            browserNonceHash,
            usedAt: null,
            expiresAt: { gt: txNow },
          },
          data: { usedAt: txNow },
        });
        if (consumedChallenge.count !== 1) {
          throw new GoogleAuthError(
            GOOGLE_AUTH_ERROR_CODES.CHALLENGE_INVALID,
            'Google invitation session has expired. Please start again.',
            400
          );
        }

        const invitation = await tx.invitation.findUnique({
          where: { id: challenge.invitationId },
          select: {
            id: true,
            organizationId: true,
            email: true,
            role: true,
            status: true,
            expiresAt: true,
            createdAt: true,
            organization: { select: { id: true, name: true, slug: true } },
          },
        });

        if (
          !invitation ||
          invitation.status !== InvitationStatus.PENDING ||
          !(invitation.expiresAt instanceof Date) ||
          txNow.getTime() >= invitation.expiresAt.getTime() ||
          invitation.role === MembershipRole.OWNER
        ) {
          throw new GoogleAuthError(
            GOOGLE_AUTH_ERROR_CODES.INVITE_INVALID,
            'This invitation link is invalid or has expired.',
            400
          );
        }

        if (invitation.email.toLowerCase() !== challenge.googleEmail.toLowerCase()) {
          throw new GoogleAuthError(
            GOOGLE_AUTH_ERROR_CODES.INVITE_EMAIL_MISMATCH,
            'This invitation was issued for a different email address.',
            403
          );
        }

        const acceptTime = clampAcceptTime(txNow, invitation.createdAt);
        const consumedInvite = await tx.invitation.updateMany({
          where: {
            id: invitation.id,
            status: InvitationStatus.PENDING,
            expiresAt: { gt: acceptTime },
          },
          data: {
            status: InvitationStatus.ACCEPTED,
            acceptedAt: acceptTime,
          },
        });
        if (consumedInvite.count !== 1) {
          throw new GoogleAuthError(
            GOOGLE_AUTH_ERROR_CODES.INVITE_INVALID,
            'This invitation link is invalid or has expired.',
            400
          );
        }

        const isVerifiedNow = challenge.emailAuthority === true;
        const user = await tx.user.create({
          data: {
            fullName,
            email: invitation.email.toLowerCase(),
            passwordHash: null,
            emailVerifiedAt: isVerifiedNow ? acceptTime : null,
          },
          select: { id: true, fullName: true, email: true },
        });

        await tx.externalIdentity.create({
          data: {
            userId: user.id,
            provider: OAuthProvider.GOOGLE,
            providerSubject: challenge.googleSubject,
            email: challenge.googleEmail,
            emailAuthority: Boolean(challenge.emailAuthority),
            lastUsedAt: acceptTime,
          },
        });

        const membership = await tx.membership.create({
          data: {
            userId: user.id,
            organizationId: invitation.organizationId,
            role: invitation.role,
            status: MembershipStatus.ACTIVE,
          },
          select: { id: true, userId: true, organizationId: true, role: true, status: true },
        });

        await tx.activityLog.create({
          data: {
            organizationId: invitation.organizationId,
            actorMembershipId: membership.id,
            entityType: ActivityEntityType.ORGANIZATION,
            entityId: invitation.organizationId,
            action: 'INVITATION_ACCEPTED',
            summary: `${user.fullName} joined ${invitation.organization.name} as ${invitation.role}`,
            metadata: { invitationId: invitation.id, membershipId: membership.id },
            createdAt: acceptTime,
          },
        });

        await tx.notification.create({
          data: {
            organizationId: invitation.organizationId,
            recipientMembershipId: membership.id,
            type: NotificationType.GENERAL,
            title: `Welcome to ${invitation.organization.name}`,
            message: `You have joined ${invitation.organization.name} as ${invitation.role}.`,
            entityType: ActivityEntityType.ORGANIZATION,
            entityId: invitation.organizationId,
            createdAt: acceptTime,
          },
        });

        let sessionData = null;
        if (isVerifiedNow) {
          sessionData = await issueSessionInsideTx(tx, user.id, { now: acceptTime });
        }

        return {
          accepted: true,
          requiresEmailVerification: !isVerifiedNow,
          user: {
            id: user.id,
            fullName: user.fullName,
            email: user.email,
            emailVerified: isVerifiedNow,
          },
          organization: invitation.organization,
          membership,
          ...(sessionData || {}),
        };
      });
    } catch (err) {
      if (err instanceof GoogleAuthError) throw err;
      if (err?.code === 'P2002') {
        throw new GoogleAuthError(
          GOOGLE_AUTH_ERROR_CODES.CONFLICT,
          'An account already exists for this email address. Please sign in to accept the invitation.',
          409
        );
      }
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.INTERNAL_SERVER_ERROR,
        'Unable to accept invitation due to an internal error.',
        500
      );
    }

    if (txOutcome.requiresEmailVerification) {
      let verificationEmailSent = false;
      try {
        const dispatchOutcome = await sendVerificationForUserFn({
          userId: txOutcome.user.id,
          organizationName: txOutcome.organization?.name,
        });
        verificationEmailSent = dispatchOutcome?.delivered !== false;
      } catch (_ignoreMailErr) {
        verificationEmailSent = false;
      }
      return {
        ...txOutcome,
        verificationEmailSent,
      };
    }

    return {
      ...txOutcome,
      verificationEmailSent: false,
    };
  }

  /**
   * Completes invited existing-user linking + invitation acceptance after password verification.
   */
  async function completeGoogleInviteLinkAndAccept({ rawPendingCookie, password } = {}) {
    assertEnabled();
    const parsedCookie = parsePendingCookieToken(rawPendingCookie);
    if (!parsedCookie) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.CHALLENGE_INVALID,
        'Google invitation session has expired. Please start again.',
        400
      );
    }

    const tokenHash = hashTokenFn(parsedCookie.challengeToken);
    const browserNonceHash = hashTokenFn(parsedCookie.browserNonce);
    const preNow = nowFn();

    const challenge = await prisma.oAuthChallenge.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        browserNonceHash: true,
        purpose: true,
        targetUserId: true,
        invitationId: true,
        googleSubject: true,
        googleEmail: true,
        emailAuthority: true,
        expiresAt: true,
        usedAt: true,
      },
    });

    if (
      !challenge ||
      challenge.purpose !== OAuthChallengePurpose.PENDING_LINK_FOR_INVITE ||
      challenge.usedAt !== null ||
      !(challenge.expiresAt instanceof Date) ||
      preNow.getTime() >= challenge.expiresAt.getTime() ||
      challenge.browserNonceHash !== browserNonceHash ||
      !challenge.targetUserId ||
      !challenge.invitationId ||
      !challenge.googleSubject ||
      !challenge.googleEmail
    ) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.CHALLENGE_INVALID,
        'Google invitation session has expired. Please start again.',
        400
      );
    }

    const targetUser = await prisma.user.findUnique({
      where: { id: challenge.targetUserId },
      select: { id: true, passwordHash: true },
    });

    if (!targetUser || typeof targetUser.passwordHash !== 'string' || targetUser.passwordHash.length === 0) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.INVALID_CREDENTIALS,
        'Invalid password.',
        401
      );
    }

    const matched = (await verifyPasswordFn(targetUser.passwordHash, password)) === true;
    if (!matched) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.INVALID_CREDENTIALS,
        'Invalid password. Enter your current OpsFlow password to link Google and accept.',
        401
      );
    }

    try {
      return await prisma.$transaction(async (tx) => {
        await lockUserRowForAuthFn(tx, targetUser.id);
        const txNow = nowFn();

        const freshUser = await tx.user.findUnique({
          where: { id: targetUser.id },
          select: { id: true, fullName: true, email: true, passwordHash: true, emailVerifiedAt: true },
        });
        if (
          !freshUser ||
          typeof freshUser.passwordHash !== 'string' ||
          freshUser.passwordHash !== targetUser.passwordHash
        ) {
          throw new GoogleAuthError(
            GOOGLE_AUTH_ERROR_CODES.INVALID_CREDENTIALS,
            'Invalid password.',
            401
          );
        }

        const consumed = await tx.oAuthChallenge.updateMany({
          where: {
            id: challenge.id,
            tokenHash,
            browserNonceHash,
            usedAt: null,
            expiresAt: { gt: txNow },
          },
          data: { usedAt: txNow },
        });
        if (consumed.count !== 1) {
          throw new GoogleAuthError(
            GOOGLE_AUTH_ERROR_CODES.CHALLENGE_INVALID,
            'Google invitation session has expired. Please start again.',
            400
          );
        }

        const invitation = await tx.invitation.findUnique({
          where: { id: challenge.invitationId },
          select: {
            id: true,
            organizationId: true,
            email: true,
            role: true,
            status: true,
            expiresAt: true,
            createdAt: true,
            organization: { select: { id: true, name: true, slug: true } },
          },
        });
        if (
          !invitation ||
          invitation.status !== InvitationStatus.PENDING ||
          !(invitation.expiresAt instanceof Date) ||
          txNow.getTime() >= invitation.expiresAt.getTime() ||
          invitation.role === MembershipRole.OWNER
        ) {
          throw new GoogleAuthError(
            GOOGLE_AUTH_ERROR_CODES.INVITE_INVALID,
            'This invitation link is invalid or has expired.',
            400
          );
        }
        if (
          freshUser.email.toLowerCase() !== invitation.email.toLowerCase() ||
          challenge.googleEmail.toLowerCase() !== invitation.email.toLowerCase()
        ) {
          throw new GoogleAuthError(
            GOOGLE_AUTH_ERROR_CODES.INVITE_EMAIL_MISMATCH,
            'This invitation was issued for a different email address.',
            403
          );
        }

        const existingMembership = await tx.membership.findUnique({
          where: {
            userId_organizationId: {
              userId: freshUser.id,
              organizationId: invitation.organizationId,
            },
          },
          select: { id: true },
        });
        if (existingMembership) {
          throw new GoogleAuthError(
            GOOGLE_AUTH_ERROR_CODES.CONFLICT,
            'You are already a member of this workspace.',
            409
          );
        }

        const [subjectConflict, userConflict] = await Promise.all([
          tx.externalIdentity.findUnique({
            where: {
              provider_providerSubject: {
                provider: OAuthProvider.GOOGLE,
                providerSubject: challenge.googleSubject,
              },
            },
            select: { id: true },
          }),
          tx.externalIdentity.findUnique({
            where: {
              userId_provider: {
                userId: freshUser.id,
                provider: OAuthProvider.GOOGLE,
              },
            },
            select: { id: true },
          }),
        ]);
        if (subjectConflict || userConflict) {
          throw new GoogleAuthError(
            GOOGLE_AUTH_ERROR_CODES.CONFLICT,
            'This Google account or OpsFlow account is already linked.',
            409
          );
        }

        const acceptTime = clampAcceptTime(txNow, invitation.createdAt);
        let isVerifiedNow = freshUser.emailVerifiedAt !== null;
        if (!isVerifiedNow && challenge.emailAuthority === true) {
          await tx.user.update({
            where: { id: freshUser.id },
            data: { emailVerifiedAt: acceptTime },
          });
          await tx.authToken.updateMany({
            where: {
              userId: freshUser.id,
              type: AuthTokenType.EMAIL_VERIFICATION,
              usedAt: null,
              revokedAt: null,
            },
            data: { revokedAt: acceptTime },
          });
          isVerifiedNow = true;
        }

        if (!isVerifiedNow) {
          throw new GoogleAuthError(
            GOOGLE_AUTH_ERROR_CODES.EMAIL_NOT_VERIFIED,
            'Please verify your OpsFlow email address before accepting this invitation.',
            403
          );
        }

        const consumedInvite = await tx.invitation.updateMany({
          where: {
            id: invitation.id,
            status: InvitationStatus.PENDING,
            expiresAt: { gt: acceptTime },
          },
          data: {
            status: InvitationStatus.ACCEPTED,
            acceptedAt: acceptTime,
          },
        });
        if (consumedInvite.count !== 1) {
          throw new GoogleAuthError(
            GOOGLE_AUTH_ERROR_CODES.INVITE_INVALID,
            'This invitation link is invalid or has expired.',
            400
          );
        }

        await tx.externalIdentity.create({
          data: {
            userId: freshUser.id,
            provider: OAuthProvider.GOOGLE,
            providerSubject: challenge.googleSubject,
            email: challenge.googleEmail,
            emailAuthority: Boolean(challenge.emailAuthority),
            lastUsedAt: acceptTime,
          },
        });

        const membership = await tx.membership.create({
          data: {
            userId: freshUser.id,
            organizationId: invitation.organizationId,
            role: invitation.role,
            status: MembershipStatus.ACTIVE,
          },
          select: { id: true, userId: true, organizationId: true, role: true, status: true },
        });

        await tx.activityLog.create({
          data: {
            organizationId: invitation.organizationId,
            actorMembershipId: membership.id,
            entityType: ActivityEntityType.ORGANIZATION,
            entityId: invitation.organizationId,
            action: 'INVITATION_ACCEPTED',
            summary: `${freshUser.fullName} joined ${invitation.organization.name} as ${invitation.role}`,
            metadata: { invitationId: invitation.id, membershipId: membership.id },
            createdAt: acceptTime,
          },
        });

        await tx.notification.create({
          data: {
            organizationId: invitation.organizationId,
            recipientMembershipId: membership.id,
            type: NotificationType.GENERAL,
            title: `Welcome to ${invitation.organization.name}`,
            message: `You have joined ${invitation.organization.name} as ${invitation.role}.`,
            entityType: ActivityEntityType.ORGANIZATION,
            entityId: invitation.organizationId,
            createdAt: acceptTime,
          },
        });

        const sessionData = await issueSessionInsideTx(tx, freshUser.id, { now: acceptTime });

        return {
          accepted: true,
          requiresEmailVerification: false,
          user: {
            id: freshUser.id,
            fullName: freshUser.fullName,
            email: freshUser.email,
            emailVerified: true,
          },
          organization: invitation.organization,
          membership,
          ...sessionData,
        };
      });
    } catch (err) {
      if (err instanceof GoogleAuthError) throw err;
      if (err?.code === 'P2002') {
        throw new GoogleAuthError(
          GOOGLE_AUTH_ERROR_CODES.CONFLICT,
          'This Google account or workspace membership already exists.',
          409
        );
      }
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.INTERNAL_SERVER_ERROR,
        'Unable to link Google account and accept invitation due to an internal error.',
        500
      );
    }
  }

  /**
   * Reads sign-in methods & recent reauth status for authenticated Account page (`/account`).
   */
  async function getAccountSignInMethods(authContext) {
    if (!authContext?.user?.id || !authContext?.session?.id) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.UNAUTHENTICATED,
        'Authentication required.',
        401
      );
    }
    const now = nowFn();
    const sessionRow = await prisma.session.findUnique({
      where: { id: authContext.session.id },
      select: {
        id: true,
        userId: true,
        reauthenticatedAt: true,
        user: {
          select: {
            id: true,
            passwordHash: true,
            externalIdentities: {
              select: {
                provider: true,
                email: true,
                emailAuthority: true,
                lastUsedAt: true,
              },
            },
          },
        },
      },
    });
    if (!sessionRow || sessionRow.userId !== authContext.user.id || !sessionRow.user) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.UNAUTHENTICATED,
        'Authentication required.',
        401
      );
    }

    const googleRow = (sessionRow.user.externalIdentities || []).find(
      (i) => i.provider === OAuthProvider.GOOGLE
    );

    return {
      googleAuthEnabled: oidcService.isConfigured() || isGoogleAuthConfigured(envConfig),
      hasPassword:
        typeof sessionRow.user.passwordHash === 'string' && sessionRow.user.passwordHash.length > 0,
      linkedProviders: (sessionRow.user.externalIdentities || []).map((i) => i.provider),
      google: googleRow
        ? {
            linked: true,
            email: googleRow.email,
            emailAuthority: Boolean(googleRow.emailAuthority),
            lastUsedAt: googleRow.lastUsedAt,
          }
        : { linked: false, email: null, emailAuthority: false, lastUsedAt: null },
      recentlyReauthenticated: isRecentlyReauthenticated(sessionRow.reauthenticatedAt, now),
    };
  }

  /**
   * Reauthenticates the active session with the user's existing OpsFlow password.
   */
  async function reauthenticateWithPassword({ authContext, password } = {}) {
    if (!authContext?.user?.id || !authContext?.session?.id) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.UNAUTHENTICATED,
        'Authentication required.',
        401
      );
    }

    const userRow = await prisma.user.findUnique({
      where: { id: authContext.user.id },
      select: { id: true, passwordHash: true },
    });
    if (!userRow || typeof userRow.passwordHash !== 'string' || userRow.passwordHash.length === 0) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.INVALID_CREDENTIALS,
        'Password verification is unavailable for passwordless accounts. Reauthenticate with Google instead.',
        400
      );
    }

    const matched = (await verifyPasswordFn(userRow.passwordHash, password)) === true;
    if (!matched) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.INVALID_CREDENTIALS,
        'Incorrect password.',
        401
      );
    }

    const now = nowFn();
    return prisma.$transaction(async (tx) => {
      await lockUserRowForAuthFn(tx, userRow.id);
      const sessionRow = await tx.session.findUnique({
        where: { id: authContext.session.id },
        select: { id: true, userId: true, revokedAt: true, expiresAt: true },
      });
      if (
        !sessionRow ||
        sessionRow.userId !== userRow.id ||
        sessionRow.revokedAt !== null ||
        !(sessionRow.expiresAt instanceof Date) ||
        now.getTime() >= sessionRow.expiresAt.getTime()
      ) {
        throw new GoogleAuthError(
          GOOGLE_AUTH_ERROR_CODES.UNAUTHENTICATED,
          'Authentication required.',
          401
        );
      }

      await tx.session.update({
        where: { id: sessionRow.id },
        data: { reauthenticatedAt: now, lastUsedAt: now },
      });
      return { reauthenticated: true };
    });
  }

  /**
   * Allows a Google-only user (`passwordHash === null`) to set an initial OpsFlow password
   * after recent reauthentication. Preserves existing password/reset semantics for password users.
   */
  async function setInitialPassword({ authContext, newPassword } = {}) {
    if (!authContext?.user?.id || !authContext?.session?.id) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.UNAUTHENTICATED,
        'Authentication required.',
        401
      );
    }

    const preNow = nowFn();
    const sessionRow = await prisma.session.findUnique({
      where: { id: authContext.session.id },
      select: {
        id: true,
        userId: true,
        revokedAt: true,
        expiresAt: true,
        reauthenticatedAt: true,
        user: { select: { id: true, passwordHash: true, emailVerifiedAt: true } },
      },
    });
    if (
      !sessionRow ||
      sessionRow.userId !== authContext.user.id ||
      sessionRow.revokedAt !== null ||
      !(sessionRow.expiresAt instanceof Date) ||
      preNow.getTime() >= sessionRow.expiresAt.getTime() ||
      !sessionRow.user ||
      sessionRow.user.emailVerifiedAt === null
    ) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.UNAUTHENTICATED,
        'Authentication required.',
        401
      );
    }

    if (!isRecentlyReauthenticated(sessionRow.reauthenticatedAt, preNow)) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.REAUTH_REQUIRED,
        'Recent Google reauthentication is required before setting an initial password.',
        403
      );
    }

    if (typeof sessionRow.user.passwordHash === 'string' && sessionRow.user.passwordHash.length > 0) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.CONFLICT,
        'A password is already configured for this account. Use Forgot Password if you need to reset it.',
        409
      );
    }

    let passwordHash;
    try {
      passwordHash = await hashPasswordFn(newPassword);
    } catch (err) {
      if (err instanceof PasswordError && err.code === PASSWORD_ERROR_CODES.INVALID_INPUT) {
        throw new GoogleAuthError(GOOGLE_AUTH_ERROR_CODES.VALIDATION_ERROR, err.message, 400);
      }
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.INTERNAL_SERVER_ERROR,
        'Unable to set password due to an internal error.',
        500
      );
    }

    return prisma.$transaction(async (tx) => {
      await lockUserRowForAuthFn(tx, authContext.user.id);
      const txNow = nowFn();

      const freshSession = await tx.session.findUnique({
        where: { id: authContext.session.id },
        select: { id: true, userId: true, revokedAt: true, expiresAt: true, reauthenticatedAt: true },
      });
      if (
        !freshSession ||
        freshSession.userId !== authContext.user.id ||
        freshSession.revokedAt !== null ||
        !(freshSession.expiresAt instanceof Date) ||
        txNow.getTime() >= freshSession.expiresAt.getTime() ||
        !isRecentlyReauthenticated(freshSession.reauthenticatedAt, txNow)
      ) {
        throw new GoogleAuthError(
          GOOGLE_AUTH_ERROR_CODES.REAUTH_REQUIRED,
          'Recent Google reauthentication is required before setting an initial password.',
          403
        );
      }

      const freshUser = await tx.user.findUnique({
        where: { id: authContext.user.id },
        select: { id: true, passwordHash: true },
      });
      if (!freshUser) {
        throw new GoogleAuthError(
          GOOGLE_AUTH_ERROR_CODES.UNAUTHENTICATED,
          'Authentication required.',
          401
        );
      }
      if (typeof freshUser.passwordHash === 'string' && freshUser.passwordHash.length > 0) {
        throw new GoogleAuthError(
          GOOGLE_AUTH_ERROR_CODES.CONFLICT,
          'A password is already configured for this account.',
          409
        );
      }

      await tx.user.update({
        where: { id: freshUser.id },
        data: { passwordHash },
      });
      return { hasPassword: true };
    });
  }

  /**
   * Unlinks the user's Google account after recent reauthentication, refusing if
   * Google is their last usable authentication method (`passwordHash === null`).
   */
  async function unlinkGoogleAccount({ authContext } = {}) {
    if (!authContext?.user?.id || !authContext?.session?.id) {
      throw new GoogleAuthError(
        GOOGLE_AUTH_ERROR_CODES.UNAUTHENTICATED,
        'Authentication required.',
        401
      );
    }

    const now = nowFn();
    return prisma.$transaction(async (tx) => {
      await lockUserRowForAuthFn(tx, authContext.user.id);

      const sessionRow = await tx.session.findUnique({
        where: { id: authContext.session.id },
        select: {
          id: true,
          userId: true,
          revokedAt: true,
          expiresAt: true,
          reauthenticatedAt: true,
        },
      });
      if (
        !sessionRow ||
        sessionRow.userId !== authContext.user.id ||
        sessionRow.revokedAt !== null ||
        !(sessionRow.expiresAt instanceof Date) ||
        now.getTime() >= sessionRow.expiresAt.getTime()
      ) {
        throw new GoogleAuthError(
          GOOGLE_AUTH_ERROR_CODES.UNAUTHENTICATED,
          'Authentication required.',
          401
        );
      }

      if (!isRecentlyReauthenticated(sessionRow.reauthenticatedAt, now)) {
        throw new GoogleAuthError(
          GOOGLE_AUTH_ERROR_CODES.REAUTH_REQUIRED,
          'Please reauthenticate before disconnecting Google Sign-In.',
          403
        );
      }

      const freshUser = await tx.user.findUnique({
        where: { id: authContext.user.id },
        select: { id: true, passwordHash: true },
      });
      if (!freshUser || typeof freshUser.passwordHash !== 'string' || freshUser.passwordHash.length === 0) {
        throw new GoogleAuthError(
          GOOGLE_AUTH_ERROR_CODES.LAST_AUTH_METHOD,
          'Set an OpsFlow password before disconnecting Google Sign-In so you do not lock yourself out.',
          400
        );
      }

      const deleted = await tx.externalIdentity.deleteMany({
        where: {
          userId: freshUser.id,
          provider: OAuthProvider.GOOGLE,
        },
      });
      if (deleted.count !== 1) {
        throw new GoogleAuthError(
          GOOGLE_AUTH_ERROR_CODES.CONFLICT,
          'Google Sign-In is not currently linked to your account.',
          409
        );
      }

      return { unlinked: true };
    });
  }

  return {
    startOAuthFlow,
    handleOAuthCallback,
    getPendingChallenge,
    cancelPendingChallenge,
    completeExistingAccountLink,
    completeGoogleRegistration,
    completeGoogleInviteNewUser,
    completeGoogleInviteLinkAndAccept,
    getAccountSignInMethods,
    reauthenticateWithPassword,
    setInitialPassword,
    unlinkGoogleAccount,
  };
}

const defaultGoogleAuthService = createGoogleAuthService();

export const {
  startOAuthFlow,
  handleOAuthCallback,
  getPendingChallenge,
  cancelPendingChallenge,
  completeExistingAccountLink,
  completeGoogleRegistration,
  completeGoogleInviteNewUser,
  completeGoogleInviteLinkAndAccept,
  getAccountSignInMethods,
  reauthenticateWithPassword,
  setInitialPassword,
  unlinkGoogleAccount,
} = defaultGoogleAuthService;
