import { Router } from 'express';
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

  router.post(
    '/register',
    originMiddleware,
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

  return router;
}

const authRoutes = createAuthRouter();

export default authRoutes;