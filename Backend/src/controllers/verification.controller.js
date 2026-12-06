import {
  verifyEmailToken as defaultVerifyEmailToken,
  resendVerificationEmail as defaultResendVerificationEmail,
  VerificationError,
  VERIFICATION_ERROR_CODES,
} from '../services/verification.service.js';

/**
 * Factory creating HTTP controllers for email verification endpoints with dependency injection.
 *
 * @param {Object} [dependencies]
 */
export function createVerificationControllers(dependencies = {}) {
  const verifyEmailTokenFn = dependencies.verifyEmailTokenFn || defaultVerifyEmailToken;
  const resendVerificationEmailFn =
    dependencies.resendVerificationEmailFn || defaultResendVerificationEmail;

  async function verifyEmailController(req, res, next) {
    try {
      if (!req?.validatedBody || typeof req.validatedBody.token !== 'string') {
        return next(
          new VerificationError(
            VERIFICATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
            'Validated verification payload is missing.',
            500
          )
        );
      }

      const result = await verifyEmailTokenFn(req.validatedBody.token);
      return res.status(200).json({
        success: true,
        message: 'Email verified successfully. You can now log in.',
        data: {
          verified: Boolean(result?.verified),
        },
      });
    } catch (err) {
      return next(err);
    }
  }

  async function resendVerificationController(req, res, next) {
    try {
      if (!req?.validatedBody || typeof req.validatedBody.email !== 'string') {
        return next(
          new VerificationError(
            VERIFICATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
            'Validated verification resend payload is missing.',
            500
          )
        );
      }

      await resendVerificationEmailFn(req.validatedBody.email);
      return res.status(200).json({
        success: true,
        message: 'If an unverified account exists for that email, a verification link has been sent.',
        data: {
          accepted: true,
        },
      });
    } catch (err) {
      return next(err);
    }
  }

  return {
    verifyEmailController,
    resendVerificationController,
  };
}

const defaultControllers = createVerificationControllers();

export const { verifyEmailController, resendVerificationController } = defaultControllers;
