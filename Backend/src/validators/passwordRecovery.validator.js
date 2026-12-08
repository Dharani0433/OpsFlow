import { z } from 'zod';
import { createValidationPolicy } from '../middleware/validateRequest.js';
import {
  REGISTRATION_VALIDATION_MESSAGES,
  emailSchema,
  isWellFormedUnicode,
  wrapStrictPlainObjectSchema,
} from './registration.validator.js';

/**
 * Password recovery request validation constants (aligned with AUTH-TOKEN-001).
 */
export const EMAIL_MAX_LENGTH = 254;
export const EMAIL_RAW_MAX_LENGTH = 1024;
export const RESET_TOKEN_HEX_LENGTH = 64;
export const RESET_TOKEN_PATTERN = /^[0-9a-f]{64}$/;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export const PASSWORD_RECOVERY_VALIDATION_MESSAGES = Object.freeze({
  forgotSummary: 'Please provide a valid email address.',
  forgotRootPlainObject: 'Forgot-password payload must be a plain JSON object.',
  resetSummary: 'Please check your password reset details.',
  resetRootPlainObject: 'Password reset payload must be a plain JSON object.',
  emailRequired: REGISTRATION_VALIDATION_MESSAGES.emailRequired,
  emailType: REGISTRATION_VALIDATION_MESSAGES.emailType,
  emailInvalidChars: REGISTRATION_VALIDATION_MESSAGES.emailInvalidChars,
  emailInvalidFormat: REGISTRATION_VALIDATION_MESSAGES.emailInvalidFormat,
  invalidToken: 'This password reset link is invalid or has expired. Please request a new one.',
  passwordRequired: 'New password is required',
  passwordMin: `New password must be at least ${PASSWORD_MIN_LENGTH} characters`,
  passwordMax: `New password cannot exceed ${PASSWORD_MAX_LENGTH} characters`,
  passwordUnicode: 'New password contains malformed Unicode sequences',
  confirmMax: `Password confirmation cannot exceed ${PASSWORD_MAX_LENGTH} characters`,
  confirmMismatch: 'Passwords do not match',
});

export const FORGOT_PASSWORD_PUBLIC_FIELDS = Object.freeze(['email']);
export const RESET_PASSWORD_PUBLIC_FIELDS = Object.freeze([
  'token',
  'newPassword',
  'confirmPassword',
]);

export const FORGOT_PASSWORD_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: PASSWORD_RECOVERY_VALIDATION_MESSAGES.forgotSummary,
  allowedFields: FORGOT_PASSWORD_PUBLIC_FIELDS,
  allowedFieldMessages: {
    email: [
      PASSWORD_RECOVERY_VALIDATION_MESSAGES.emailRequired,
      PASSWORD_RECOVERY_VALIDATION_MESSAGES.emailType,
      PASSWORD_RECOVERY_VALIDATION_MESSAGES.emailInvalidChars,
      PASSWORD_RECOVERY_VALIDATION_MESSAGES.emailInvalidFormat,
    ],
  },
  allowedRootMessages: [PASSWORD_RECOVERY_VALIDATION_MESSAGES.forgotRootPlainObject],
});

export const RESET_PASSWORD_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: PASSWORD_RECOVERY_VALIDATION_MESSAGES.resetSummary,
  allowedFields: RESET_PASSWORD_PUBLIC_FIELDS,
  allowedFieldMessages: {
    token: [PASSWORD_RECOVERY_VALIDATION_MESSAGES.invalidToken],
    newPassword: [
      PASSWORD_RECOVERY_VALIDATION_MESSAGES.passwordRequired,
      PASSWORD_RECOVERY_VALIDATION_MESSAGES.passwordMin,
      PASSWORD_RECOVERY_VALIDATION_MESSAGES.passwordMax,
      PASSWORD_RECOVERY_VALIDATION_MESSAGES.passwordUnicode,
    ],
    confirmPassword: [
      PASSWORD_RECOVERY_VALIDATION_MESSAGES.confirmMax,
      PASSWORD_RECOVERY_VALIDATION_MESSAGES.confirmMismatch,
    ],
  },
  allowedRootMessages: [PASSWORD_RECOVERY_VALIDATION_MESSAGES.resetRootPlainObject],
});

const UNEXPECTED_FIELD_MESSAGE = 'Unexpected field in request';

/**
 * Checks whether a string strictly matches AUTH-TOKEN-001 raw token format:
 * exact 64 lowercase hexadecimal characters without whitespace, newlines, or normalization.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function isValidResetTokenFormat(value) {
  if (typeof value !== 'string') {
    return false;
  }
  if (value.length !== RESET_TOKEN_HEX_LENGTH) {
    return false;
  }
  if (/[\s\r\n\0]/.test(value)) {
    return false;
  }
  return RESET_TOKEN_PATTERN.test(value);
}

/**
 * Request validation schema for `POST /api/auth/forgot-password`.
 */
export const forgotPasswordSchema = wrapStrictPlainObjectSchema(
  z.strictObject({
    email: emailSchema,
  }),
  PASSWORD_RECOVERY_VALIDATION_MESSAGES.forgotRootPlainObject
);

/**
 * Request validation schema for `POST /api/auth/reset-password`.
 * Enforces exact AUTH-TOKEN-001 64-char lowercase hex token format (no normalization/trimming)
 * and 8–128 char verbatim password policy.
 */
export const resetPasswordSchema = wrapStrictPlainObjectSchema(
  z
    .strictObject({
      token: z
        .string({ error: PASSWORD_RECOVERY_VALIDATION_MESSAGES.invalidToken })
        .refine(isValidResetTokenFormat, {
          error: PASSWORD_RECOVERY_VALIDATION_MESSAGES.invalidToken,
        }),
      newPassword: z
        .string({ error: PASSWORD_RECOVERY_VALIDATION_MESSAGES.passwordRequired })
        .min(1, { error: PASSWORD_RECOVERY_VALIDATION_MESSAGES.passwordRequired })
        .refine((val) => Array.from(val).length >= PASSWORD_MIN_LENGTH, {
          error: PASSWORD_RECOVERY_VALIDATION_MESSAGES.passwordMin,
        })
        .refine((val) => Array.from(val).length <= PASSWORD_MAX_LENGTH, {
          error: PASSWORD_RECOVERY_VALIDATION_MESSAGES.passwordMax,
        })
        .refine(isWellFormedUnicode, {
          error: PASSWORD_RECOVERY_VALIDATION_MESSAGES.passwordUnicode,
        }),
      confirmPassword: z
        .string({ error: PASSWORD_RECOVERY_VALIDATION_MESSAGES.confirmMismatch })
        .refine((val) => Array.from(val).length <= PASSWORD_MAX_LENGTH, {
          error: PASSWORD_RECOVERY_VALIDATION_MESSAGES.confirmMax,
        })
        .optional(),
    })
    .superRefine((data, ctx) => {
      if (data.confirmPassword !== undefined && data.confirmPassword !== data.newPassword) {
        ctx.addIssue({
          code: 'custom',
          path: ['confirmPassword'],
          message: PASSWORD_RECOVERY_VALIDATION_MESSAGES.confirmMismatch,
        });
      }
    }),
  PASSWORD_RECOVERY_VALIDATION_MESSAGES.resetRootPlainObject
);

function formatSanitizedValidationError(zodError, fallbackMessage) {
  const fieldErrors = {};
  let firstMessage = null;

  for (const issue of zodError.issues) {
    const key = issue.path.length > 0 ? String(issue.path[0]) : '_root';
    const message =
      issue.code === 'unrecognized_keys' ? UNEXPECTED_FIELD_MESSAGE : issue.message;

    if (!firstMessage) {
      firstMessage = message;
    }

    if (!fieldErrors[key]) {
      fieldErrors[key] = [];
    }
    if (!fieldErrors[key].includes(message)) {
      fieldErrors[key].push(message);
    }
  }

  return {
    message: firstMessage || fallbackMessage,
    fieldErrors,
  };
}

export function validateForgotPasswordRequest(payload) {
  const result = forgotPasswordSchema.safeParse(payload);
  if (result.success) {
    return { success: true, data: result.data };
  }

  return {
    success: false,
    ...formatSanitizedValidationError(
      result.error,
      PASSWORD_RECOVERY_VALIDATION_MESSAGES.emailInvalidFormat
    ),
  };
}

export function validateResetPasswordRequest(payload) {
  const result = resetPasswordSchema.safeParse(payload);
  if (result.success) {
    return { success: true, data: result.data };
  }

  return {
    success: false,
    ...formatSanitizedValidationError(result.error, 'Invalid password reset request'),
  };
}
