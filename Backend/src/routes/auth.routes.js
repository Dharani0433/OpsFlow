import { Router } from 'express';
import { env } from '../config/env.js';
import { RegistrationError, REGISTRATION_ERROR_CODES } from '../services/registration.service.js';
import { validateRequest } from '../middleware/validateRequest.js';
import {
  registrationSchema,
  REGISTRATION_VALIDATION_POLICY,
} from '../validators/registration.validator.js';
import {
  verifyEmailSchema,
  VERIFY_EMAIL_VALIDATION_POLICY,
  resendVerificationSchema,
  RESEND_VERIFICATION_VALIDATION_POLICY,
} from '../validators/verification.validator.js';
import { loginSchema, LOGIN_VALIDATION_POLICY } from '../validators/auth.validator.js';
import {
  forgotPasswordSchema,
  FORGOT_PASSWORD_VALIDATION_POLICY,
  resetPasswordSchema,
  RESET_PASSWORD_VALIDATION_POLICY,
} from '../validators/passwordRecovery.validator.js';
import {
  authenticateSession as defaultAuthenticateSession,
  createAuthenticateSessionMiddleware,
  requireTrustedOrigin as defaultRequireTrustedOrigin,
  requireCsrfProtection as defaultRequireCsrfProtection,
} from '../middleware/auth.middleware.js';
import {
  registerController as defaultRegisterController,
  createRegistrationController,
} from '../controllers/registration.controller.js';
import {
  verifyEmailController as defaultVerifyEmailController,
  resendVerificationController as defaultResendVerificationController,
  createVerificationControllers,
} from '../controllers/verification.controller.js';
import {
  loginController as defaultLoginController,
  getMeController as defaultGetMeController,
  logoutController as defaultLogoutController,
  createAuthControllers,
} from '../controllers/auth.controller.js';
import {
  forgotPasswordController as defaultForgotPasswordController,
  resetPasswordController as defaultResetPasswordController,
  createPasswordRecoveryControllers,
} from '../controllers/passwordRecovery.controller.js';
import {
  googleInvitationStartSchema,
  GOOGLE_INVITATION_START_POLICY,
  googleLinkPasswordSchema,
  GOOGLE_LINK_PASSWORD_POLICY,
  googleRegisterSchema,
  GOOGLE_REGISTER_POLICY,
  googleAcceptInviteSchema,
  GOOGLE_ACCEPT_INVITE_POLICY,
  reauthPasswordSchema,
  REAUTH_PASSWORD_POLICY,
  setInitialPasswordSchema,
  SET_INITIAL_PASSWORD_POLICY,
} from '../validators/googleAuth.validator.js';
import { createGoogleAuthControllers } from '../controllers/googleAuth.controller.js';

/**
 * Factory creating the authentication Express router.
 * Supports dependency injection of service test doubles for isolated API tests.
 *
 * @param {Object} [dependencies]
 * @param {(registrationData: Object) => Promise<Object>} [dependencies.registerOrganizationFn]
 * @param {(token: string) => Promise<Object>} [dependencies.verifyEmailTokenFn]
 * @param {(email: string) => Promise<Object>} [dependencies.resendVerificationEmailFn]
 * @param {(input: Object) => Promise<Object>} [dependencies.loginUserFn]
 * @param {(sessionToken: string) => Promise<Object>} [dependencies.getAuthenticatedSessionFn]
 * @param {(sessionId: string) => Promise<Object>} [dependencies.logoutSessionFn]
 * @param {import('express').RequestHandler} [dependencies.csrfProtectionMiddleware]
 * @returns {import('express').Router}
 */
export function createAuthRouter(dependencies = {}) {
  const router = Router();
  const registerHandler = dependencies.registerOrganizationFn
    ? createRegistrationController({ registerOrganizationFn: dependencies.registerOrganizationFn })
    : defaultRegisterController;

  const hasVerificationOverrides =
    dependencies.verifyEmailTokenFn || dependencies.resendVerificationEmailFn;
  const verificationControllers = hasVerificationOverrides
    ? createVerificationControllers({
        verifyEmailTokenFn: dependencies.verifyEmailTokenFn,
        resendVerificationEmailFn: dependencies.resendVerificationEmailFn,
      })
    : null;

  const verifyEmailHandler = verificationControllers
    ? verificationControllers.verifyEmailController
    : defaultVerifyEmailController;

  const resendVerificationHandler = verificationControllers
    ? verificationControllers.resendVerificationController
    : defaultResendVerificationController;

  const hasAuthOverrides = dependencies.loginUserFn || dependencies.logoutSessionFn;
  const authControllers = hasAuthOverrides
    ? createAuthControllers({
        loginUserFn: dependencies.loginUserFn,
        logoutSessionFn: dependencies.logoutSessionFn,
      })
    : null;

  const loginHandler = authControllers ? authControllers.loginController : defaultLoginController;
  const getMeHandler = authControllers ? authControllers.getMeController : defaultGetMeController;
  const logoutHandler = authControllers
    ? authControllers.logoutController
    : defaultLogoutController;

  const hasRecoveryOverrides =
    dependencies.requestPasswordResetFn || dependencies.resetPasswordFn;
  const recoveryControllers = hasRecoveryOverrides
    ? createPasswordRecoveryControllers({
        requestPasswordResetFn: dependencies.requestPasswordResetFn,
        resetPasswordFn: dependencies.resetPasswordFn,
      })
    : null;

  const forgotPasswordHandler = recoveryControllers
    ? recoveryControllers.forgotPasswordController
    : defaultForgotPasswordController;
  const resetPasswordHandler = recoveryControllers
    ? recoveryControllers.resetPasswordController
    : defaultResetPasswordController;

  const authenticateMiddleware = dependencies.getAuthenticatedSessionFn
    ? createAuthenticateSessionMiddleware({
        getAuthenticatedSessionFn: dependencies.getAuthenticatedSessionFn,
      })
    : defaultAuthenticateSession;

  const csrfMiddleware = dependencies.csrfProtectionMiddleware || defaultRequireCsrfProtection;
  const originMiddleware = dependencies.originProtectionMiddleware || defaultRequireTrustedOrigin;
  const isPublicRegistrationEnabledFn =
    typeof dependencies.isPublicRegistrationEnabledFn === 'function'
      ? dependencies.isPublicRegistrationEnabledFn
      : () => env.PUBLIC_REGISTRATION_ENABLED !== false;

  const googleControllers = createGoogleAuthControllers({
    googleAuthService: dependencies.googleAuthService,
    getAuthenticatedSessionFn: dependencies.getAuthenticatedSessionFn,
    isGoogleAuthEnabledFn: dependencies.isGoogleAuthEnabledFn,
    isPublicRegistrationEnabledFn,
  });

  const requirePublicRegistrationEnabled = (_req, _res, next) => {
    if (!isPublicRegistrationEnabledFn()) {
      return next(
        new RegistrationError(
          REGISTRATION_ERROR_CODES.REGISTRATION_DISABLED,
          'Public registration is disabled',
          403
        )
      );
    }
    return next();
  };

  router.get('/registration-status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    return res.status(200).json({
      success: true,
      data: {
        publicRegistrationEnabled: Boolean(isPublicRegistrationEnabledFn()),
      },
    });
  });

  router.post(
    '/register',
    originMiddleware,
    requirePublicRegistrationEnabled,
    validateRequest(registrationSchema, REGISTRATION_VALIDATION_POLICY),
    registerHandler
  );

  router.post(
    '/verify-email',
    originMiddleware,
    validateRequest(verifyEmailSchema, VERIFY_EMAIL_VALIDATION_POLICY),
    verifyEmailHandler
  );

  router.post(
    '/resend-verification',
    originMiddleware,
    validateRequest(resendVerificationSchema, RESEND_VERIFICATION_VALIDATION_POLICY),
    resendVerificationHandler
  );

  router.post(
    '/login',
    originMiddleware,
    validateRequest(loginSchema, LOGIN_VALIDATION_POLICY),
    loginHandler
  );

  router.post(
    '/forgot-password',
    originMiddleware,
    validateRequest(forgotPasswordSchema, FORGOT_PASSWORD_VALIDATION_POLICY),
    forgotPasswordHandler
  );

  router.post(
    '/reset-password',
    originMiddleware,
    validateRequest(resetPasswordSchema, RESET_PASSWORD_VALIDATION_POLICY),
    resetPasswordHandler
  );

  router.get('/me', authenticateMiddleware, getMeHandler);

  router.post('/logout', csrfMiddleware, authenticateMiddleware, logoutHandler);

  // Google OAuth 2.0 / OIDC & Account Sign-In Method Management (v1.2.0)
  router.get('/google/status', googleControllers.statusController);
  router.get('/google/start', googleControllers.startController);
  router.get('/google/callback', googleControllers.callbackController);
  router.post(
    '/google/invitation/start',
    originMiddleware,
    validateRequest(googleInvitationStartSchema, GOOGLE_INVITATION_START_POLICY),
    googleControllers.startInvitationController
  );
  router.get('/google/pending', googleControllers.getPendingController);
  router.post('/google/pending/cancel', originMiddleware, googleControllers.cancelPendingController);
  router.post(
    '/google/link',
    originMiddleware,
    validateRequest(googleLinkPasswordSchema, GOOGLE_LINK_PASSWORD_POLICY),
    googleControllers.completeLinkController
  );
  router.post(
    '/google/register',
    originMiddleware,
    requirePublicRegistrationEnabled,
    validateRequest(googleRegisterSchema, GOOGLE_REGISTER_POLICY),
    googleControllers.completeRegisterController
  );
  router.post(
    '/google/invitations/accept',
    originMiddleware,
    validateRequest(googleAcceptInviteSchema, GOOGLE_ACCEPT_INVITE_POLICY),
    googleControllers.completeInviteNewUserController
  );
  router.post(
    '/google/invitations/link-and-accept',
    originMiddleware,
    validateRequest(googleLinkPasswordSchema, GOOGLE_LINK_PASSWORD_POLICY),
    googleControllers.completeInviteLinkAndAcceptController
  );
  router.delete('/google/link', csrfMiddleware, authenticateMiddleware, googleControllers.unlinkGoogleController);

  router.get('/account/methods', authenticateMiddleware, googleControllers.getAccountMethodsController);
  router.post(
    '/reauth/password',
    csrfMiddleware,
    authenticateMiddleware,
    validateRequest(reauthPasswordSchema, REAUTH_PASSWORD_POLICY),
    googleControllers.reauthPasswordController
  );
  router.post(
    '/account/password',
    csrfMiddleware,
    authenticateMiddleware,
    validateRequest(setInitialPasswordSchema, SET_INITIAL_PASSWORD_POLICY),
    googleControllers.setInitialPasswordController
  );

  return router;
}

const authRoutes = createAuthRouter();

export default authRoutes;