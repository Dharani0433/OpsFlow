import { z } from 'zod';

/**
 * Password recovery request validation constants.
 *
 * Aligns with:
 * - Database `users.email` VARCHAR(254) and `chk_users_email_lowercase`
 * - Approved password policy (8–128 characters, spaces & Unicode preserved verbatim)
 * - URL-safe opaque reset token format (base64url / hex)
 */
export const EMAIL_MAX_LENGTH = 254;
export const EMAIL_RAW_MAX_LENGTH = 1024;
export const RESET_TOKEN_MIN_LENGTH = 16;
export const RESET_TOKEN_MAX_LENGTH = 256;
export const RESET_TOKEN_PATTERN = /^[A-Za-z0-9_-]+$/;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

const INVALID_EMAIL_MESSAGE = 'Please provide a valid email address';
const INVALID_TOKEN_MESSAGE =
  'This password reset link is invalid or has expired. Please request a new one.';
const UNEXPECTED_FIELD_MESSAGE = 'Unexpected field in request';

/**
 * Checks whether a string is valid UTF-16 without unpaired surrogates.
 * Matches the Unicode validation rules in `src/utils/password.js`.
 *
 * @param {string} value
 * @returns {boolean}
 */
function isWellFormedUnicode(value) {
  if (typeof value !== 'string') {
    return false;
  }

  if (typeof value.isWellFormed === 'function') {
    return value.isWellFormed();
  }

  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) {
        return false;
      }
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }
  return true;
}

/**
 * Request validation schema for `POST /api/auth/forgot-password`.
 *
 * Enforces:
 * - Email is a string
 * - Surrounding whitespace is trimmed
 * - Non-empty and at most 254 characters (post-trim)
 * - Valid email syntax and well-formed Unicode
 * - Normalized to lowercase
 * - Never exposes account existence
 */
export const forgotPasswordSchema = z.strictObject({
  email: z
    .string({ error: INVALID_EMAIL_MESSAGE })
    .max(EMAIL_RAW_MAX_LENGTH, { error: INVALID_EMAIL_MESSAGE })
    .trim()
    .min(1, { error: INVALID_EMAIL_MESSAGE })
    .max(EMAIL_MAX_LENGTH, { error: INVALID_EMAIL_MESSAGE })
    .email({ error: INVALID_EMAIL_MESSAGE })
    .refine(isWellFormedUnicode, { error: INVALID_EMAIL_MESSAGE })
    .toLowerCase(),
});

/**
 * Request validation schema for `POST /api/auth/reset-password`.
 *
 * Enforces:
 * - Token is a non-empty string within [16, 256] matching URL-safe `[A-Za-z0-9_-]+`
 * - `newPassword` is a string of 8–128 characters, well-formed Unicode, preserved verbatim
 *   (no trimming, lowercasing, Unicode normalization, or truncation)
 * - Optional `confirmPassword`, when provided, must match `newPassword` exactly
 */
export const resetPasswordSchema = z
  .strictObject({
    token: z
      .string({ error: INVALID_TOKEN_MESSAGE })
      .min(RESET_TOKEN_MIN_LENGTH, { error: INVALID_TOKEN_MESSAGE })
      .max(RESET_TOKEN_MAX_LENGTH, { error: INVALID_TOKEN_MESSAGE })
      .regex(RESET_TOKEN_PATTERN, { error: INVALID_TOKEN_MESSAGE }),
    newPassword: z
      .string({ error: 'New password is required' })
      .min(1, { error: 'New password is required' })
      .min(PASSWORD_MIN_LENGTH, {
        error: `New password must be at least ${PASSWORD_MIN_LENGTH} characters`,
      })
      .max(PASSWORD_MAX_LENGTH, {
        error: `New password cannot exceed ${PASSWORD_MAX_LENGTH} characters`,
      })
      .refine(isWellFormedUnicode, {
        error: 'New password contains malformed Unicode sequences',
      }),
    confirmPassword: z
      .string({ error: 'Passwords do not match' })
      .max(PASSWORD_MAX_LENGTH, {
        error: `Password confirmation cannot exceed ${PASSWORD_MAX_LENGTH} characters`,
      })
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.confirmPassword !== undefined && data.confirmPassword !== data.newPassword) {
      ctx.addIssue({
        code: 'custom',
        path: ['confirmPassword'],
        message: 'Passwords do not match',
      });
    }
  });

/**
 * Formats Zod issues into a sanitized response-friendly structure without echoing raw inputs.
 *
 * @param {import('zod').ZodError} zodError
 * @param {string} fallbackMessage
 * @returns {{ message: string, fieldErrors: Record<string, string[]> }}
 */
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

/**
 * Safely validates and normalizes a forgot-password request payload.
 *
 * @param {unknown} payload
 * @returns {{ success: true, data: { email: string } } | { success: false, message: string, fieldErrors: Record<string, string[]> }}
 */
export function validateForgotPasswordRequest(payload) {
  const result = forgotPasswordSchema.safeParse(payload);
  if (result.success) {
    return { success: true, data: result.data };
  }

  return {
    success: false,
    ...formatSanitizedValidationError(result.error, INVALID_EMAIL_MESSAGE),
  };
}

/**
 * Safely validates a reset-password request payload without modifying password strings.
 *
 * @param {unknown} payload
 * @returns {{ success: true, data: { token: string, newPassword: string, confirmPassword?: string } } | { success: false, message: string, fieldErrors: Record<string, string[]> }}
 */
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
