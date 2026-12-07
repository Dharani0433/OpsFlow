import {
  requestPasswordReset as defaultRequestPasswordReset,
  resetPassword as defaultResetPassword,
  PasswordRecoveryError,
  PASSWORD_RECOVERY_ERROR_CODES,
} from '../services/passwordRecovery.service.js';

function setNoStoreHeaders(res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
}

/**
 * Factory creating HTTP controllers for password recovery endpoints.
 *
 * @param {Object} [dependencies]
 */
export function createPasswordRecoveryControllers(dependencies = {}) {
  const requestPasswordResetFn =
    dependencies.requestPasswordResetFn || defaultRequestPasswordReset;
  const resetPasswordFn = dependencies.resetPasswordFn || defaultResetPassword;

  async function forgotPasswordController(req, res, next) {
    setNoStoreHeaders(res);
    try {
      if (!req?.validatedBody || typeof req.validatedBody.email !== 'string') {
        return next(
          new PasswordRecoveryError(
            PASSWORD_RECOVERY_ERROR_CODES.VALIDATION_ERROR,
            'Please provide a valid email address.',
            400
          )
        );
      }

      await requestPasswordResetFn(req.validatedBody.email);
      return res.status(200).json({
        success: true,
        message: 'If an account exists for this email address, a password reset link has been sent.',
        data: {
          accepted: true,
        },
      });
    } catch (err) {
      return next(err);
    }
  }

  async function resetPasswordController(req, res, next) {
    setNoStoreHeaders(res);
    try {
      if (!req?.validatedBody || typeof req.validatedBody !== 'object') {
        return next(
          new PasswordRecoveryError(
            PASSWORD_RECOVERY_ERROR_CODES.VALIDATION_ERROR,
            'Please check your password reset details.',
            400
          )
        );
      }

      await resetPasswordFn(req.validatedBody);
      return res.status(200).json({
        success: true,
        message: 'Your password has been reset successfully. Please sign in with your new password.',
        data: {
          reset: true,
        },
      });
    } catch (err) {
      return next(err);
    }
  }

  return {
    forgotPasswordController,
    resetPasswordController,
  };
}

const defaultControllers = createPasswordRecoveryControllers();

export const { forgotPasswordController, resetPasswordController } = defaultControllers;
