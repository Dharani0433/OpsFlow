import crypto from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { env, getGoogleRedirectUri, isGoogleAuthConfigured } from '../config/env.js';

export const GOOGLE_AUTHORIZATION_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
export const GOOGLE_JWKS_URI = 'https://www.googleapis.com/oauth2/v3/certs';
export const GOOGLE_ALLOWED_ISSUERS = Object.freeze([
  'https://accounts.google.com',
  'accounts.google.com',
]);
export const GOOGLE_OIDC_SCOPES = Object.freeze(['openid', 'email', 'profile']);
export const GOOGLE_OIDC_TIMEOUT_MS = 10000;
export const GOOGLE_ID_TOKEN_MAX_AGE_SECONDS = 600;
export const GOOGLE_ID_TOKEN_CLOCK_TOLERANCE_SECONDS = 30;

const EMAIL_SIMPLE_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GOOGLE_CONSUMER_DOMAINS = new Set(['gmail.com', 'googlemail.com']);

export const GOOGLE_OIDC_ERROR_CODES = Object.freeze({
  DISABLED: 'GOOGLE_AUTH_DISABLED',
  EXCHANGE_FAILED: 'GOOGLE_TOKEN_EXCHANGE_FAILED',
  INVALID_ID_TOKEN: 'GOOGLE_INVALID_ID_TOKEN',
  NONCE_MISMATCH: 'GOOGLE_NONCE_MISMATCH',
  EMAIL_NOT_VERIFIED: 'GOOGLE_EMAIL_NOT_VERIFIED',
});

export class GoogleOidcError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {number} [statusCode=401]
   */
  constructor(code, message, statusCode = 401) {
    super(message);
    this.name = 'GoogleOidcError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function constantTimeHexEquals(a, b) {
  if (
    typeof a !== 'string' ||
    typeof b !== 'string' ||
    !/^[a-f0-9]{64}$/.test(a) ||
    !/^[a-f0-9]{64}$/.test(b)
  ) {
    return false;
  }
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Determines whether Google is authoritative for ongoing email ownership of the presented identity:
 * - Consumer `@gmail.com` / `@googlemail.com` accounts with `email_verified === true`
 * - Google Workspace accounts whose verified domain matches the `hd` (hosted domain) claim
 *
 * Personal Google accounts registered with third-party email addresses (e.g. `@outlook.com`
 * without `hd`) return `false` so OpsFlow never treats Google as authoritative for third-party mailboxes.
 *
 * @param {{ email: string, email_verified?: unknown, hd?: unknown }} claims
 * @returns {{ email: string, emailAuthority: boolean, hostedDomain: string | null }}
 */
export function evaluateGoogleEmailAuthority(claims) {
  if (!claims || claims.email_verified !== true) {
    throw new GoogleOidcError(
      GOOGLE_OIDC_ERROR_CODES.EMAIL_NOT_VERIFIED,
      'Your Google account does not have a verified email address.',
      403
    );
  }

  const normalizedEmail =
    typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';
  if (
    normalizedEmail.length === 0 ||
    normalizedEmail.length > 254 ||
    !EMAIL_SIMPLE_REGEX.test(normalizedEmail)
  ) {
    throw new GoogleOidcError(
      GOOGLE_OIDC_ERROR_CODES.INVALID_ID_TOKEN,
      'Google returned an invalid email claim.',
      401
    );
  }

  const domain = normalizedEmail.split('@')[1] || '';
  const hostedDomain =
    typeof claims.hd === 'string' && claims.hd.trim().length > 0
      ? claims.hd.trim().toLowerCase()
      : null;

  const isConsumerGmail = GOOGLE_CONSUMER_DOMAINS.has(domain);
  const isWorkspaceHosted = Boolean(hostedDomain && hostedDomain === domain);

  return {
    email: normalizedEmail,
    emailAuthority: Boolean(isConsumerGmail || isWorkspaceHosted),
    hostedDomain,
  };
}

function normalizeGoogleDisplayName(claims, fallbackEmail) {
  const candidates = [
    claims?.name,
    [claims?.given_name, claims?.family_name].filter(Boolean).join(' '),
    fallbackEmail.split('@')[0],
    'OpsFlow User',
  ];

  for (const raw of candidates) {
    if (typeof raw === 'string') {
      const cleaned = raw.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
      if (cleaned.length >= 2) {
        return cleaned.slice(0, 100);
      }
    }
  }
  return 'OpsFlow User';
}

const defaultJwksResolver = createRemoteJWKSet(new URL(GOOGLE_JWKS_URI));

/**
 * Factory creating OpsFlow's Google OAuth 2.0 / OpenID Connect client using `jose`.
 *
 * @param {Object} [dependencies]
 */
export function createGoogleOidcService(dependencies = {}) {
  const envConfig = dependencies.envConfig || env;
  const fetchFn = dependencies.fetchFn || globalThis.fetch;
  const jwksResolver = dependencies.jwksResolver || defaultJwksResolver;
  const nowFn = dependencies.nowFn || (() => new Date());

  function assertConfigured() {
    if (!isGoogleAuthConfigured(envConfig)) {
      throw new GoogleOidcError(
        GOOGLE_OIDC_ERROR_CODES.DISABLED,
        'Google Sign-In is not configured on this server.',
        503
      );
    }
    return {
      clientId: envConfig.GOOGLE_CLIENT_ID.trim(),
      clientSecret: envConfig.GOOGLE_CLIENT_SECRET.trim(),
      redirectUri: getGoogleRedirectUri(envConfig),
    };
  }

  /**
   * Builds Google's OAuth 2.0 / OIDC authorization URL with PKCE `S256`, `state`, and `nonce`.
   */
  function buildAuthorizationUrl({ state, nonce, codeChallenge, loginHint } = {}) {
    const { clientId, redirectUri } = assertConfigured();
    if (!state || !nonce || !codeChallenge) {
      throw new GoogleOidcError(
        GOOGLE_OIDC_ERROR_CODES.INVALID_ID_TOKEN,
        'Missing required OAuth authorization parameters.',
        400
      );
    }

    const url = new URL(GOOGLE_AUTHORIZATION_ENDPOINT);
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', GOOGLE_OIDC_SCOPES.join(' '));
    url.searchParams.set('state', state);
    url.searchParams.set('nonce', nonce);
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('prompt', 'select_account');
    url.searchParams.set('access_type', 'online');
    if (typeof loginHint === 'string' && loginHint.trim().length > 0) {
      url.searchParams.set('login_hint', loginHint.trim());
    }
    return url.toString();
  }

  /**
   * Verifies a Google OpenID Connect `id_token` cryptographically against Google's JWKS.
   * Rejects invalid signatures, unexpected algorithms, invalid `iss`/`aud`/`azp`,
   * expired or stale `iat` tokens, missing/mismatched `nonce`, and unverified emails.
   */
  async function verifyIdToken(idToken, { expectedNonceHash } = {}) {
    const { clientId } = assertConfigured();
    if (typeof idToken !== 'string' || idToken.trim().length === 0) {
      throw new GoogleOidcError(
        GOOGLE_OIDC_ERROR_CODES.INVALID_ID_TOKEN,
        'Missing Google ID token.',
        401
      );
    }

    let verified;
    try {
      verified = await jwtVerify(idToken.trim(), jwksResolver, {
        algorithms: ['RS256'],
        issuer: GOOGLE_ALLOWED_ISSUERS,
        audience: clientId,
        maxTokenAge: GOOGLE_ID_TOKEN_MAX_AGE_SECONDS,
        clockTolerance: GOOGLE_ID_TOKEN_CLOCK_TOLERANCE_SECONDS,
        currentDate: nowFn(),
      });
    } catch (_jwtErr) {
      throw new GoogleOidcError(
        GOOGLE_OIDC_ERROR_CODES.INVALID_ID_TOKEN,
        'Google identity verification failed. Please sign in again.',
        401
      );
    }

    const { payload, protectedHeader } = verified;
    if (!protectedHeader || protectedHeader.alg !== 'RS256') {
      throw new GoogleOidcError(
        GOOGLE_OIDC_ERROR_CODES.INVALID_ID_TOKEN,
        'Unsupported Google ID token signature algorithm.',
        401
      );
    }

    if (payload.azp !== undefined && payload.azp !== clientId) {
      throw new GoogleOidcError(
        GOOGLE_OIDC_ERROR_CODES.INVALID_ID_TOKEN,
        'Google ID token authorized party mismatch.',
        401
      );
    }

    if (Array.isArray(payload.aud) && payload.aud.length > 1 && payload.azp !== clientId) {
      throw new GoogleOidcError(
        GOOGLE_OIDC_ERROR_CODES.INVALID_ID_TOKEN,
        'Google ID token missing matching authorized party.',
        401
      );
    }

    const rawNonce = typeof payload.nonce === 'string' ? payload.nonce : '';
    const presentedNonceHash = rawNonce.length > 0 ? sha256Hex(rawNonce) : '';
    if (!constantTimeHexEquals(presentedNonceHash, expectedNonceHash)) {
      throw new GoogleOidcError(
        GOOGLE_OIDC_ERROR_CODES.NONCE_MISMATCH,
        'Google authentication nonce could not be verified.',
        401
      );
    }

    const subject = typeof payload.sub === 'string' ? payload.sub.trim() : '';
    if (subject.length === 0 || subject.length > 255) {
      throw new GoogleOidcError(
        GOOGLE_OIDC_ERROR_CODES.INVALID_ID_TOKEN,
        'Google identity did not provide a valid subject identifier.',
        401
      );
    }

    const authority = evaluateGoogleEmailAuthority(payload);
    const fullName = normalizeGoogleDisplayName(payload, authority.email);

    return {
      subject,
      email: authority.email,
      emailVerified: true,
      emailAuthority: authority.emailAuthority,
      hostedDomain: authority.hostedDomain,
      fullName,
    };
  }

  /**
   * Exchanges an authorization `code` + PKCE `codeVerifier` server-side for Google tokens,
   * validates `id_token`, and discards `access_token` / `refresh_token` immediately.
   */
  async function exchangeCodeAndVerify({ code, codeVerifier, expectedNonceHash } = {}) {
    const { clientId, clientSecret, redirectUri } = assertConfigured();

    if (
      typeof code !== 'string' ||
      code.trim().length === 0 ||
      typeof codeVerifier !== 'string' ||
      codeVerifier.trim().length === 0
    ) {
      throw new GoogleOidcError(
        GOOGLE_OIDC_ERROR_CODES.EXCHANGE_FAILED,
        'Invalid Google authorization callback parameters.',
        400
      );
    }

    if (typeof fetchFn !== 'function') {
      throw new GoogleOidcError(
        GOOGLE_OIDC_ERROR_CODES.EXCHANGE_FAILED,
        'Outbound HTTP transport is unavailable.',
        502
      );
    }

    const form = new URLSearchParams({
      code: code.trim(),
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: codeVerifier.trim(),
    });

    let tokenResponse;
    try {
      tokenResponse = await fetchFn(GOOGLE_TOKEN_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: form.toString(),
        signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(GOOGLE_OIDC_TIMEOUT_MS) : undefined,
      });
    } catch (_fetchErr) {
      throw new GoogleOidcError(
        GOOGLE_OIDC_ERROR_CODES.EXCHANGE_FAILED,
        'Unable to reach Google authentication servers. Please try again.',
        502
      );
    }

    let tokenPayload = null;
    try {
      tokenPayload = await tokenResponse.json();
    } catch (_jsonErr) {
      tokenPayload = null;
    }

    if (!tokenResponse.ok || !tokenPayload || typeof tokenPayload.id_token !== 'string') {
      throw new GoogleOidcError(
        GOOGLE_OIDC_ERROR_CODES.EXCHANGE_FAILED,
        'Google authorization exchange failed. Please retry Sign-In.',
        401
      );
    }

    // Do NOT retain access_token or refresh_token; verify and extract only signed identity claims.
    return verifyIdToken(tokenPayload.id_token, { expectedNonceHash });
  }

  return {
    isConfigured: () => isGoogleAuthConfigured(envConfig),
    buildAuthorizationUrl,
    verifyIdToken,
    exchangeCodeAndVerify,
  };
}

const defaultGoogleOidcService = createGoogleOidcService();

export default defaultGoogleOidcService;
