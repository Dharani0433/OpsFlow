import {
  loginUser as defaultLoginUser,
  logoutSession as defaultLogoutSession,
  AuthError,
  AUTH_ERROR_CODES,
} from '../services/auth.service.js';
import {
  SESSION_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  getSessionCookieOptions,
  getCsrfCookieOptions,
  getClearCookieOptions,
} from '../middleware/auth.middleware.js';

function projectAuthenticatedUser(user) {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    emailVerified: Boolean(user.emailVerified),
  };
}

/**
 * Factory creating OpsFlow login, session-introspection (/me), and logout Express controllers.
 * Supports dependency injection for isolated controller and HTTP API testing.
 *
 * @param {Object} [dependencies]
 */
export function createAuthControllers(dependencies = {}) {
  const loginUserFn = dependencies.loginUserFn || defaultLoginUser;
  const logoutSessionFn = dependencies.logoutSessionFn || defaultLogoutSession;

  async function loginController(req, res, next) {
    try {
      if (!req?.validatedBody || typeof req.validatedBody !== 'object') {
        return next(
          new AuthError(
            AUTH_ERROR_CODES.INTERNAL_SERVER_ERROR,
            'Validated login payload is missing.',
            500
          )
        );
      }

      const result = await loginUserFn(req.validatedBody);

      if (
        !result ||
        typeof result !== 'object' ||
        !result.user ||
        !result.session ||
        typeof result.sessionToken !== 'string' ||
        typeof result.csrfToken !== 'string'
      ) {
        return next(
          new AuthError(
            AUTH_ERROR_CODES.INTERNAL_SERVER_ERROR,
            'Incomplete login response contract.',
            500
          )
        );
      }

      const rememberMe = Boolean(result.session.rememberMe);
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

      return res.status(200).json({
        success: true,
        message: 'Login successful.',
        data: {
          user: projectAuthenticatedUser(result.user),
          session: {
            id: result.session.id,
            expiresAt,
            rememberMe,
          },
        },
      });
    } catch (err) {
      return next(err);
    }
  }

  async function getMeController(req, res, next) {
    try {
      if (!req?.auth?.user || !req?.auth?.session) {
        return next(
          new AuthError(AUTH_ERROR_CODES.UNAUTHENTICATED, 'Authentication required.', 401)
        );
      }

      return res.status(200).json({
        success: true,
        message: 'Authenticated session active.',
        data: {
          user: projectAuthenticatedUser(req.auth.user),
          session: {
            id: req.auth.session.id,
            expiresAt: req.auth.session.expiresAt,
          },
        },
      });
    } catch (err) {
      return next(err);
    }
  }

  async function logoutController(req, res, next) {
    try {
      const sessionId = req?.auth?.session?.id;
      if (typeof sessionId !== 'string' || sessionId.length === 0) {
        return next(
          new AuthError(AUTH_ERROR_CODES.UNAUTHENTICATED, 'Authentication required.', 401)
        );
      }

      await logoutSessionFn(sessionId);

      res.clearCookie(SESSION_COOKIE_NAME, getClearCookieOptions({ httpOnly: true }));
      res.clearCookie(CSRF_COOKIE_NAME, getClearCookieOptions({ httpOnly: false }));

      return res.status(200).json({
        success: true,
        message: 'Logged out successfully.',
        data: {
          loggedOut: true,
        },
      });
    } catch (err) {
      return next(err);
    }
  }

  return {
    loginController,
    getMeController,
    logoutController,
  };
}

const defaultAuthControllers = createAuthControllers();

export const { loginController, getMeController, logoutController } = defaultAuthControllers;
