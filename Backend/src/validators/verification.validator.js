import { z } from 'zod';
import { createValidationPolicy } from '../middleware/validateRequest.js';
import {
  REGISTRATION_VALIDATION_MESSAGES,
  emailSchema,
  isWellFormedUnicode,
  requiredStringField,
  wrapStrictPlainObjectSchema,
} from './registration.validator.js';

export const VERIFY_EMAIL_PUBLIC_FIELDS = Object.freeze(['token']);
export const RESEND_VERIFICATION_PUBLIC_FIELDS = Object.freeze(['email']);

export const VERIFY_EMAIL_VALIDATION_MESSAGES = Object.freeze({
  summary: 'Please check your verification details.',
  rootPlainObject: 'Verification payload must be a plain JSON object.',
  tokenRequired: 'Verification token is required.',
  tokenType: 'Verification token must be a string.',
  tokenInvalidChars: 'Verification token contains invalid characters.',
  tokenEmpty: 'Verification token cannot be empty.',
  tokenLength: 'Verification token is invalid.',
});

export const RESEND_VERIFICATION_VALIDATION_MESSAGES = Object.freeze({
  summary: 'Please check your verification resend details.',
  rootPlainObject: 'Verification resend payload must be a plain JSON object.',
  emailRequired: REGISTRATION_VALIDATION_MESSAGES.emailRequired,
  emailType: REGISTRATION_VALIDATION_MESSAGES.emailType,
  emailInvalidChars: REGISTRATION_VALIDATION_MESSAGES.emailInvalidChars,
  emailInvalidFormat: REGISTRATION_VALIDATION_MESSAGES.emailInvalidFormat,
});

export const VERIFY_EMAIL_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: VERIFY_EMAIL_VALIDATION_MESSAGES.summary,
  allowedFields: VERIFY_EMAIL_PUBLIC_FIELDS,
  allowedFieldMessages: {
    token: [
      VERIFY_EMAIL_VALIDATION_MESSAGES.tokenRequired,
      VERIFY_EMAIL_VALIDATION_MESSAGES.tokenType,
      VERIFY_EMAIL_VALIDATION_MESSAGES.tokenInvalidChars,
      VERIFY_EMAIL_VALIDATION_MESSAGES.tokenEmpty,
      VERIFY_EMAIL_VALIDATION_MESSAGES.tokenLength,
    ],
  },
  allowedRootMessages: [VERIFY_EMAIL_VALIDATION_MESSAGES.rootPlainObject],
});

export const RESEND_VERIFICATION_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: RESEND_VERIFICATION_VALIDATION_MESSAGES.summary,
  allowedFields: RESEND_VERIFICATION_PUBLIC_FIELDS,
  allowedFieldMessages: {
    email: [
      RESEND_VERIFICATION_VALIDATION_MESSAGES.emailRequired,
      RESEND_VERIFICATION_VALIDATION_MESSAGES.emailType,
      RESEND_VERIFICATION_VALIDATION_MESSAGES.emailInvalidChars,
      RESEND_VERIFICATION_VALIDATION_MESSAGES.emailInvalidFormat,
    ],
  },
  allowedRootMessages: [RESEND_VERIFICATION_VALIDATION_MESSAGES.rootPlainObject],
});

const tokenSchema = requiredStringField(
  VERIFY_EMAIL_VALIDATION_MESSAGES.tokenRequired,
  VERIFY_EMAIL_VALIDATION_MESSAGES.tokenType
)
  .superRefine((val, ctx) => {
    if (!isWellFormedUnicode(val) || val.includes('\0')) {
      ctx.addIssue({
        code: 'custom',
        message: VERIFY_EMAIL_VALIDATION_MESSAGES.tokenInvalidChars,
      });
      return;
    }

    const trimmed = val.trim();
    if (trimmed.length === 0) {
      ctx.addIssue({
        code: 'custom',
        message: VERIFY_EMAIL_VALIDATION_MESSAGES.tokenEmpty,
      });
      return;
    }

    if (trimmed.length > 256) {
      ctx.addIssue({
        code: 'custom',
        message: VERIFY_EMAIL_VALIDATION_MESSAGES.tokenLength,
      });
    }
  })
  .transform((val) => val.trim());

export const verifyEmailSchema = wrapStrictPlainObjectSchema(
  z.strictObject({
    token: tokenSchema,
  }),
  VERIFY_EMAIL_VALIDATION_MESSAGES.rootPlainObject
);

export const resendVerificationSchema = wrapStrictPlainObjectSchema(
  z.strictObject({
    email: emailSchema,
  }),
  RESEND_VERIFICATION_VALIDATION_MESSAGES.rootPlainObject
);
