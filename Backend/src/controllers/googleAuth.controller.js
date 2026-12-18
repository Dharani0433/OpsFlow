import { env, isGoogleAuthConfigured } from '../config/env.js';
import {
  getAuthenticatedSession as defaultGetAuthenticatedSession,
} from '../services/auth.service.js';
import {
  SESSION_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  getSessionCookieOptions,
  getCsrfCookieOptions,
  parseCookies,
} from '../middleware/auth.middleware.js';
import {
  OAUTH_COOKIE_NAME,
  OAUTH_PENDING_COOKIE_NAME,
  OAUTH_CHALLENGE_TTL_MS,
  startOAuthFlow as defaultStartOAuthFlow,
  handleOAuthCallback as defaultHandleOAuthCallback,
  getPendingChallenge as defaultGetPendingChallenge,
  cancelPendingChallenge as defaultCancelPendingChallenge,
  completeExistingAccountLink as defaultCompleteExistingAccountLink,
  completeGoogleRegistration as defaultCompleteGoogleRegistration,
  completeGoogleInviteNewUser as defaultCompleteGoogleInviteNewUser,
  completeGoogleInviteLinkAndAccept as defaultCompleteGoogleInviteLinkAndAccept,
  getAccountSignInMethods as defaultGetAccountSignInMethods,
  reauthenticateWithPassword as defaultReauthenticateWithPassword,
  setInitialPassword as defaultSetInitialPassword,
  unlinkGoogleAccount as defaultUnlinkGoogleAccount,
  GoogleAuthError,
  GOOGLE_AUTH_ERROR_CODES,
} from '../services/googleAuth.service.js';

function getOAuthCookieOptions({ isProduction = env.NODE_ENV === 'production' } = {}) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    path: '/api/auth/google',
    secure: Boolean(isProduction),
    maxAge: OAUTH_CHALLENGE_TTL_MS,
  };
}

function getOAuthPendingCookieOptions({ isProduction = env.NODE_ENV === 'production' } = {}) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: Boolean(isProduction),
    maxAge: OAUTH_CHALLENGE_TTL_MS,
  };
}

function getClearOAuthCookieOptions(path, { isProduction = env.NODE_ENV === 'production' } = {}) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    path,
    secure: Boolean(isProduction),
  };
}

function setSessionCookies(res, result) {
  const rememberMe = Boolean(result?.session?.rememberMe);
  const expiresAt =
    result.session.expiresAt instanceof Date
      ? result.session.expiresAt
      : new Date(result.session.expiresAt);

  res.cookie(
    SESSION_COOKIE_NAME,
    result.sessionToken,
    getSessionCookieOptions({ expiresAt, rememberMe })
  );
  res.cookie(
    CSRF_COOKIE_NAME,
    result.csrfToken,
    getCsrfCookieOptions({ expiresAt, rememberMe })
  );
}

/**
 * Factory creating Google OAuth 2.0 / OIDC & account sign-in method HTTP controllers.
 */
export function createGoogleAuthControllers(dependencies = {}) {
  const googleAuthService = dependencies.googleAuthService || {
    startOAuthFlow: defaultStartOAuthFlow,
    handleOAuthCallback: defaultHandleOAuthCallback,
    getPendingChallenge: defaultGetPendingChallenge,
    cancelPendingChallenge: defaultCancelPendingChallenge,
    completeExistingAccountLink: defaultCompleteExistingAccountLink,
    completeGoogleRegistration: defaultCompleteGoogleRegistration,
    completeGoogleInviteNewUser: defaultCompleteGoogleInviteNewUser,
    completeGoogleInviteLinkAndAccept: defaultCompleteGoogleInviteLinkAndAccept,
    getAccountSignInMethods: defaultGetAccountSignInMethods,
    reauthenticateWithPassword: defaultReauthenticateWithPassword,
    setInitialPassword: defaultSetInitialPassword,
    unlinkGoogleAccount: defaultUnlinkGoogleAccount,
  };
  const getAuthenticatedSessionFn =
    dependencies.getAuthenticatedSessionFn || defaultGetAuthenticatedSession;
  const isGoogleAuthEnabledFn =
    typeof dependencies.isGoogleAuthEnabledFn === 'function'
      ? dependencies.isGoogleAuthEnabledFn
      : () => isGoogleAuthConfigured(env);
  const isPublicRegistrationEnabledFn =
    typeof dependencies.isPublicRegistrationEnabledFn === 'function'
      ? dependencies.isPublicRegistrationEnabledFn
      : () => env.PUBLIC_REGISTRATION_ENABLED !== false;

  async function tryResolveActiveSession(req) {
    try {
      const cookies = parseCookies(req?.headers?.cookie);
      const rawSid = cookies[SESSION_COOKIE_NAME];
      if (!rawSid) return null;
      return await getAuthenticatedSessionFn(rawSid);
    } catch {
      return null;
    }
  }

  function statusController(_req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    return res.status(200).json({
      success: true,
      data: {
        googleAuthEnabled: Boolean(isGoogleAuthEnabledFn()),
        publicRegistrationEnabled: Boolean(isPublicRegistrationEnabledFn()),
      },
    });
  }

  async function startController(req, res, next) {
    try {
      const intent = typeof req.query?.intent === 'string' ? req.query.intent.trim() : 'login';
      const redirectPath = typeof req.query?.redirect === 'string' ? req.query.redirect : '/select-workspace';
      const rememberMe = req.query?.rememberMe === 'true' || req.query?.rememberMe === '1';

      if (intent === 'invitation') {
        return next(
          new GoogleAuthError(
            GOOGLE_AUTH_ERROR_CODES.VALIDATION_ERROR,
            'Invitation Google authentication must be initiated via POST /api/auth/google/invitation/start.',
            400
          )
        );
      }

      let authContext = null;
      if (intent === 'link_authenticated' || intent === 'reauth') {
        authContext = req.auth || (await tryResolveActiveSession(req));
        if (!authContext) {
          return next(
            new GoogleAuthError(GOOGLE_AUTH_ERROR_CODES.UNAUTHENTICATED, 'Authentication required.', 401)
          );
        }
      }

      const started = await googleAuthService.startOAuthFlow({
        intent,
        redirectPath,
        rememberMe,
        authContext,
      });

      res.cookie(OAUTH_COOKIE_NAME, started.browserNonce, getOAuthCookieOptions());
      return res.redirect(302, started.authorizationUrl);
    } catch (err) {
      return next(err);
    }
  }

  async function startInvitationController(req, res, next) {
    try {
      const token = req?.validatedBody?.invitationToken;
      const started = await googleAuthService.startOAuthFlow({
        intent: 'invitation',
        invitationToken: token,
      });

      res.cookie(OAUTH_COOKIE_NAME, started.browserNonce, getOAuthCookieOptions());
      return res.status(200).json({
        success: true,
        data: {
          authorizationUrl: started.authorizationUrl,
        },
      });
    } catch (err) {
      return next(err);
    }
  }

  async function callbackController(req, res, next) {
    try {
      const cookies = parseCookies(req?.headers?.cookie);
      const browserNonce = cookies[OAUTH_COOKIE_NAME] || '';
      const authContext = await tryResolveActiveSession(req);

      // Clear temporary initiation cookie unconditionally
      res.clearCookie(OAUTH_COOKIE_NAME, getClearOAuthCookieOptions('/api/auth/google'));

      const outcome = await googleAuthService.handleOAuthCallback({
        code: req.query?.code,
        state: req.query?.state,
        oauthError: req.query?.error,
        browserNonce,
        authContext,
      });

      if (outcome.action === 'session_redirect') {
        setSessionCookies(res, outcome);
        res.clearCookie(OAUTH_PENDING_COOKIE_NAME, getClearOAuthCookieOptions('/'));
        return res.redirect(302, outcome.redirectTo || '/select-workspace?auto=1');
      }

      if (outcome.action === 'pending_redirect') {
        res.cookie(
          OAUTH_PENDING_COOKIE_NAME,
          outcome.pendingCookieValue,
          getOAuthPendingCookieOptions()
        );
        return res.redirect(302, outcome.redirectTo);
      }

      return res.redirect(302, outcome.redirectTo || '/login?googleError=verification_failed');
    } catch (err) {
      res.clearCookie(OAUTH_COOKIE_NAME, getClearOAuthCookieOptions('/api/auth/google'));
      return next(err);
    }
  }

  async function getPendingController(req, res, next) {
    try {
      const cookies = parseCookies(req?.headers?.cookie);
      const rawPendingCookie = cookies[OAUTH_PENDING_COOKIE_NAME] || '';
      const details = await googleAuthService.getPendingChallenge(rawPendingCookie);
      return res.status(200).json({
        success: true,
        data: details,
      });
    } catch (err) {
      return next(err);
    }
  }

  async function cancelPendingController(req, res, next) {
    try {
      const cookies = parseCookies(req?.headers?.cookie);
      const rawPendingCookie = cookies[OAUTH_PENDING_COOKIE_NAME] || '';
      await googleAuthService.cancelPendingChallenge(rawPendingCookie);
      res.clearCookie(OAUTH_PENDING_COOKIE_NAME, getClearOAuthCookieOptions('/'));
      return res.status(200).json({
        success: true,
        data: { cleared: true },
      });
    } catch (err) {
      return next(err);
    }
  }

  async function completeLinkController(req, res, next) {
    try {
      const cookies = parseCookies(req?.headers?.cookie);
      const rawPendingCookie = cookies[OAUTH_PENDING_COOKIE_NAME] || '';
      const result = await googleAuthService.completeExistingAccountLink({
        rawPendingCookie,
        password: req.validatedBody.password,
        rememberMe: req.validatedBody.rememberMe,
      });

      res.clearCookie(OAUTH_PENDING_COOKIE_NAME, getClearOAuthCookieOptions('/'));

      if (result.requiresEmailVerification) {
        return res.status(200).json({
          success: true,
          message: 'Google account linked. Verify your email address before signing in.',
          data: {
            linked: true,
            emailVerified: false,
            requiresEmailVerification: true,
            email: result.email,
          },
        });
      }

      setSessionCookies(res, result);
      return res.status(200).json({
        success: true,
        message: 'Google account linked successfully.',
        data: {
          linked: true,
          emailVerified: true,
          requiresEmailVerification: false,
          user: result.user,
          session: result.session,
          redirectTo: result.redirectTo || '/select-workspace',
        },
      });
    } catch (err) {
      return next(err);
    }
  }

  async function completeRegisterController(req, res, next) {
    try {
      const cookies = parseCookies(req?.headers?.cookie);
      const rawPendingCookie = cookies[OAUTH_PENDING_COOKIE_NAME] || '';
      const result = await googleAuthService.completeGoogleRegistration({
        rawPendingCookie,
        companyName: req.validatedBody.companyName,
        fullName: req.validatedBody.fullName,
      });

      res.clearCookie(OAUTH_PENDING_COOKIE_NAME, getClearOAuthCookieOptions('/'));
      if (!result.requiresEmailVerification && result.sessionToken) {
        setSessionCookies(res, result);
      }

      return res.status(201).json({
        success: true,
        message: result.requiresEmailVerification
          ? 'Organization created. Please verify your email address before signing in.'
          : 'Organization registered successfully with Google.',
        verificationEmailSent: result.verificationEmailSent,
        data: {
          user: result.user,
          organization: result.organization,
          membership: result.membership,
          requiresEmailVerification: result.requiresEmailVerification,
          ...(result.session ? { session: result.session } : {}),
        },
      });
    } catch (err) {
      return next(err);
    }
  }

  async function completeInviteNewUserController(req, res, next) {
    try {
      const cookies = parseCookies(req?.headers?.cookie);
      const rawPendingCookie = cookies[OAUTH_PENDING_COOKIE_NAME] || '';
      const result = await googleAuthService.completeGoogleInviteNewUser({
        rawPendingCookie,
        fullName: req.validatedBody.fullName,
      });

      res.clearCookie(OAUTH_PENDING_COOKIE_NAME, getClearOAuthCookieOptions('/'));
      if (!result.requiresEmailVerification && result.sessionToken) {
        setSessionCookies(res, result);
      }

      return res.status(201).json({
        success: true,
        message: result.requiresEmailVerification
          ? 'Invitation accepted. Verify your email address to sign in.'
          : 'Invitation accepted with Google.',
        verificationEmailSent: result.verificationEmailSent,
        data: {
          accepted: true,
          requiresEmailVerification: result.requiresEmailVerification,
          verificationEmailSent: result.verificationEmailSent,
          email: result.user.email,
          user: result.user,
          organization: result.organization,
          membership: result.membership,
          ...(result.session ? { session: result.session } : {}),
        },
      });
    } catch (err) {
      return next(err);
    }
  }

  async function completeInviteLinkAndAcceptController(req, res, next) {
    try {
      const cookies = parseCookies(req?.headers?.cookie);
      const rawPendingCookie = cookies[OAUTH_PENDING_COOKIE_NAME] || '';
      const result = await googleAuthService.completeGoogleInviteLinkAndAccept({
        rawPendingCookie,
        password: req.validatedBody.password,
      });

      res.clearCookie(OAUTH_PENDING_COOKIE_NAME, getClearOAuthCookieOptions('/'));
      if (result.sessionToken) {
        setSessionCookies(res, result);
      }

      return res.status(200).json({
        success: true,
        message: 'Google account linked and workspace invitation accepted.',
        data: {
          accepted: true,
          requiresEmailVerification: false,
          user: result.user,
          organization: result.organization,
          membership: result.membership,
          session: result.session,
        },
      });
    } catch (err) {
      return next(err);
    }
  }

  async function getAccountMethodsController(req, res, next) {
    try {
      const data = await googleAuthService.getAccountSignInMethods(req.auth);
      return res.status(200).json({
        success: true,
        data,
      });
    } catch (err) {
      return next(err);
    }
  }

  async function reauthPasswordController(req, res, next) {
    try {
      const result = await googleAuthService.reauthenticateWithPassword({
        authContext: req.auth,
        password: req.validatedBody.password,
      });
      return res.status(200).json({
        success: true,
        message: 'Identity confirmed.',
        data: result,
      });
    } catch (err) {
      return next(err);
    }
  }

  async function setInitialPasswordController(req, res, next) {
    try {
      const result = await googleAuthService.setInitialPassword({
        authContext: req.auth,
        newPassword: req.validatedBody.newPassword,
      });
      return res.status(200).json({
        success: true,
        message: 'OpsFlow password configured successfully.',
        data: result,
      });
    } catch (err) {
      return next(err);
    }
  }

  async function unlinkGoogleController(req, res, next) {
    try {
      const result = await googleAuthService.unlinkGoogleAccount({ authContext: req.auth });
      return res.status(200).json({
        success: true,
        message: 'Google Sign-In disconnected from your account.',
        data: result,
      });
    } catch (err) {
      return next(err);
    }
  }

  return {
    statusController,
    startController,
    startInvitationController,
    callbackController,
    getPendingController,
    cancelPendingController,
    completeLinkController,
    completeRegisterController,
    completeInviteNewUserController,
    completeInviteLinkAndAcceptController,
    getAccountMethodsController,
    reauthPasswordController,
    setInitialPasswordController,
    unlinkGoogleController,
  };
}
