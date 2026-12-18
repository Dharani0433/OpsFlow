import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { env, getExpressTrustProxySetting } from './config/env.js';
import healthRoutes from './routes/health.routes.js';
import authRoutes, { createAuthRouter } from './routes/auth.routes.js';
import { createBusinessRouter } from './routes/business.routes.js';
import { createWorkspaceRouter } from './routes/workspace.routes.js';
import { createInvitationRouter } from './routes/invitation.routes.js';
import { createDevbBusinessRouter } from './routes/devbBusiness.routes.js';
import { setWorkspaceMembershipResolver } from './contracts/workspaceAuth.contract.js';
import { resolveWorkspaceMembership } from './services/workspace.service.js';
import { notFoundHandler } from './middleware/notFound.js';
import { createScopedBodyParser, errorHandler } from './middleware/errorHandler.js';
import {
  createRegistrationRateLimiter,
  createVerifyEmailRateLimiter,
  createResendVerificationRateLimiter,
  createLoginRateLimiter,
  createLogoutRateLimiter,
  createForgotPasswordRateLimiter,
  createResetPasswordRateLimiter,
  createInvitationPreviewRateLimiter,
  createInvitationAcceptRateLimiter,
  createInvitationManageRateLimiter,
  createWorkspaceRateLimiter,
  createBusinessApiRateLimiter,
  createSessionMeRateLimiter,
  createGoogleAuthRateLimiter,
} from './middleware/rateLimiter.js';
import { requireJsonContentType } from './middleware/validateRequest.js';

// Register Developer B's PostgreSQL-backed workspace membership resolver at module initialization
// (preserving test isolation when unit tests explicitly reset setWorkspaceMembershipResolver(null)).
setWorkspaceMembershipResolver(resolveWorkspaceMembership);

/**
 * Express application factory.
 * Supports optional router and rate limiter injection for isolated tests
 * while preserving canonical defaults (`trust proxy` disabled, 100 KB parsers, and
 * pre-parser rate limiting + JSON content-type guards).
 *
 * @param {Object} [options]
 * @returns {import('express').Express}
 */
export function createApp(options = {}) {
  const app = express();

  const resolvedTrustProxy =
    options.trustProxy !== undefined ? options.trustProxy : getExpressTrustProxySetting(env);
  if (resolvedTrustProxy === true) {
    throw new TypeError('Permissive trust proxy=true is forbidden; configure false or hop count 1-5');
  }
  app.set('trust proxy', resolvedTrustProxy);

  const limiterFactoryOptions = options.rateLimiterOptions || {};
  const registrationRateLimiter =
    options.registrationRateLimiter || createRegistrationRateLimiter(limiterFactoryOptions);
  const verifyEmailRateLimiter =
    options.verifyEmailRateLimiter || createVerifyEmailRateLimiter(limiterFactoryOptions);
  const resendVerificationRateLimiter =
    options.resendVerificationRateLimiter ||
    createResendVerificationRateLimiter(limiterFactoryOptions);
  const loginRateLimiter =
    options.loginRateLimiter || createLoginRateLimiter(limiterFactoryOptions);
  const logoutRateLimiter =
    options.logoutRateLimiter || createLogoutRateLimiter(limiterFactoryOptions);
  const forgotPasswordRateLimiter =
    options.forgotPasswordRateLimiter || createForgotPasswordRateLimiter(limiterFactoryOptions);
  const resetPasswordRateLimiter =
    options.resetPasswordRateLimiter || createResetPasswordRateLimiter(limiterFactoryOptions);
  const invitationPreviewRateLimiter =
    options.invitationPreviewRateLimiter ||
    createInvitationPreviewRateLimiter(limiterFactoryOptions);
  const invitationAcceptRateLimiter =
    options.invitationAcceptRateLimiter ||
    createInvitationAcceptRateLimiter(limiterFactoryOptions);
  const invitationManageRateLimiter =
    options.invitationManageRateLimiter ||
    createInvitationManageRateLimiter(limiterFactoryOptions);
  const workspaceRateLimiter =
    options.workspaceRateLimiter || createWorkspaceRateLimiter(limiterFactoryOptions);
  const businessApiRateLimiter =
    options.businessApiRateLimiter || createBusinessApiRateLimiter(limiterFactoryOptions);
  const sessionMeRateLimiter =
    options.sessionMeRateLimiter || createSessionMeRateLimiter(limiterFactoryOptions);
  const googleAuthRateLimiter =
    options.googleAuthRateLimiter || createGoogleAuthRateLimiter(limiterFactoryOptions);

  app.locals.registrationRateLimiter = registrationRateLimiter;
  app.locals.verifyEmailRateLimiter = verifyEmailRateLimiter;
  app.locals.resendVerificationRateLimiter = resendVerificationRateLimiter;
  app.locals.loginRateLimiter = loginRateLimiter;
  app.locals.logoutRateLimiter = logoutRateLimiter;
  app.locals.forgotPasswordRateLimiter = forgotPasswordRateLimiter;
  app.locals.resetPasswordRateLimiter = resetPasswordRateLimiter;
  app.locals.invitationPreviewRateLimiter = invitationPreviewRateLimiter;
  app.locals.invitationAcceptRateLimiter = invitationAcceptRateLimiter;
  app.locals.invitationManageRateLimiter = invitationManageRateLimiter;
  app.locals.workspaceRateLimiter = workspaceRateLimiter;
  app.locals.businessApiRateLimiter = businessApiRateLimiter;
  app.locals.sessionMeRateLimiter = sessionMeRateLimiter;
  app.locals.googleAuthRateLimiter = googleAuthRateLimiter;
  app.locals.shutdownRateLimiters = () => {
    registrationRateLimiter?.shutdown?.();
    verifyEmailRateLimiter?.shutdown?.();
    resendVerificationRateLimiter?.shutdown?.();
    loginRateLimiter?.shutdown?.();
    logoutRateLimiter?.shutdown?.();
    forgotPasswordRateLimiter?.shutdown?.();
    resetPasswordRateLimiter?.shutdown?.();
    invitationPreviewRateLimiter?.shutdown?.();
    invitationAcceptRateLimiter?.shutdown?.();
    invitationManageRateLimiter?.shutdown?.();
    workspaceRateLimiter?.shutdown?.();
    businessApiRateLimiter?.shutdown?.();
    sessionMeRateLimiter?.shutdown?.();
    googleAuthRateLimiter?.shutdown?.();
  };

  // 1. Helmet security headers
  app.use(helmet());

  // 2. Explicit CORS origin configuration
  // Allows only configured frontend origin and avoids wildcard '*' with credentials
  const allowedOrigins = [env.FRONTEND_URL];

  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow requests with no origin (e.g. server-to-server, curl, Postman)
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Requested-With',
        'X-CSRF-Token',
        'X-Organization-Id',
      ],
    })
  );

  // 3. Pre-parser guards (rate limit -> JSON content-type)
  app.post('/api/auth/register', registrationRateLimiter, requireJsonContentType());
  app.post('/api/auth/verify-email', verifyEmailRateLimiter, requireJsonContentType());
  app.post('/api/auth/resend-verification', resendVerificationRateLimiter, requireJsonContentType());
  app.post('/api/auth/login', loginRateLimiter, requireJsonContentType());
  app.post('/api/auth/logout', logoutRateLimiter);
  app.get('/api/auth/me', sessionMeRateLimiter);
  app.post('/api/auth/forgot-password', forgotPasswordRateLimiter, requireJsonContentType());
  app.post('/api/auth/reset-password', resetPasswordRateLimiter, requireJsonContentType());
  app.get('/api/auth/google/start', googleAuthRateLimiter);
  app.get('/api/auth/google/callback', googleAuthRateLimiter);
  app.get('/api/auth/google/pending', googleAuthRateLimiter);
  app.post('/api/auth/google/invitation/start', googleAuthRateLimiter, requireJsonContentType());
  app.post('/api/auth/google/pending/cancel', googleAuthRateLimiter, requireJsonContentType());
  app.post('/api/auth/google/link', googleAuthRateLimiter, requireJsonContentType());
  app.post('/api/auth/google/register', googleAuthRateLimiter, requireJsonContentType());
  app.post('/api/auth/google/invitations/accept', googleAuthRateLimiter, requireJsonContentType());
  app.post(
    '/api/auth/google/invitations/link-and-accept',
    googleAuthRateLimiter,
    requireJsonContentType()
  );
  app.delete('/api/auth/google/link', googleAuthRateLimiter);
  app.get('/api/auth/account/methods', sessionMeRateLimiter);
  app.post('/api/auth/reauth/password', googleAuthRateLimiter, requireJsonContentType());
  app.post('/api/auth/account/password', googleAuthRateLimiter, requireJsonContentType());

  app.get('/api/invitations/preview', invitationPreviewRateLimiter);
  app.post('/api/invitations/accept', invitationAcceptRateLimiter, requireJsonContentType());
  app.post('/api/invitations/accept-authenticated', invitationAcceptRateLimiter);
  app.get('/api/invitations', invitationManageRateLimiter);
  app.post('/api/invitations', invitationManageRateLimiter);
  app.post('/api/invitations/:invitationId/revoke', invitationManageRateLimiter);

  app.get('/api/workspaces', workspaceRateLimiter);
  app.get('/api/workspaces/current', workspaceRateLimiter);
  app.post('/api/workspaces/select', workspaceRateLimiter);

  app.use('/api/projects', businessApiRateLimiter);
  app.use('/api/tasks', businessApiRateLimiter);
  app.use('/api/analytics', businessApiRateLimiter);
  app.use('/api/team', businessApiRateLimiter);
  app.use('/api/issues', businessApiRateLimiter);
  app.use('/api/incidents', businessApiRateLimiter);
  app.use('/api/notifications', businessApiRateLimiter);
  app.use('/api/dashboards', businessApiRateLimiter);

  // Prevent CDN, edge proxy, or browser caching on sensitive API responses
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  // 4. Scoped JSON body parser with strict 100kb size limit
  app.use(createScopedBodyParser(express.json({ limit: '100kb' }), 'json'));

  // 5. Scoped URL-encoded body parser with strict 100kb size limit (preserved for unrelated routes)
  app.use(
    createScopedBodyParser(express.urlencoded({ extended: true, limit: '100kb' }), 'urlencoded')
  );

  // 6. API Routes
  app.use('/api', healthRoutes);
  app.use(
    '/api/auth',
    options.authRouter ||
      (typeof options.isPublicRegistrationEnabledFn === 'function'
        ? createAuthRouter({ isPublicRegistrationEnabledFn: options.isPublicRegistrationEnabledFn })
        : authRoutes)
  );
  app.use(
    '/api',
    options.workspaceRouter ||
      createWorkspaceRouter({
        getAuthenticatedSessionFn: options.getAuthenticatedSessionFn,
        resolveMembershipFn: options.resolveMembershipFn,
        csrfProtectionMiddleware: options.csrfProtectionMiddleware,
      })
  );
  app.use(
    '/api',
    options.invitationRouter ||
      createInvitationRouter({
        getAuthenticatedSessionFn: options.getAuthenticatedSessionFn,
        resolveMembershipFn: options.resolveMembershipFn,
        csrfProtectionMiddleware: options.csrfProtectionMiddleware,
        originProtectionMiddleware: options.originProtectionMiddleware,
      })
  );
  app.use(
    '/api',
    options.businessRouter ||
      createBusinessRouter({
        getAuthenticatedSessionFn: options.getAuthenticatedSessionFn,
        resolveMembershipFn: options.resolveMembershipFn,
        csrfProtectionMiddleware: options.csrfProtectionMiddleware,
      })
  );
  app.use(
    '/api',
    options.devbBusinessRouter ||
      createDevbBusinessRouter({
        getAuthenticatedSessionFn: options.getAuthenticatedSessionFn,
        resolveMembershipFn: options.resolveMembershipFn,
        csrfProtectionMiddleware: options.csrfProtectionMiddleware,
      })
  );

  // 7. 404 Catch-All Handler
  app.use(notFoundHandler);

  // 8. Centralized Error Handler
  app.use(errorHandler);

  return app;
}

const app = createApp();

export default app;
