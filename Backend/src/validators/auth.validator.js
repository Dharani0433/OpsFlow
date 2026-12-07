import { z } from 'zod';
import { createValidationPolicy } from '../middleware/validateRequest.js';
import {
  REGISTRATION_VALIDATION_LIMITS,
  REGISTRATION_VALIDATION_MESSAGES,
  emailSchema,
  countUnicodeCodePoints,
  isWellFormedUnicode,
  requiredStringField,
  wrapStrictPlainObjectSchema,
} from './registration.validator.js';

export const LOGIN_PUBLIC_FIELDS = Object.freeze(['email', 'password', 'rememberMe']);

export const LOGIN_VALIDATION_MESSAGES = Object.freeze({
  summary: 'Please check your login credentials.',
  rootPlainObject: 'Login payload must be a plain JSON object.',
  emailRequired: REGISTRATION_VALIDATION_MESSAGES.emailRequired,
  emailType: REGISTRATION_VALIDATION_MESSAGES.emailType,
  emailInvalidChars: REGISTRATION_VALIDATION_MESSAGES.emailInvalidChars,
  emailInvalidFormat: REGISTRATION_VALIDATION_MESSAGES.emailInvalidFormat,
  passwordRequired: REGISTRATION_VALIDATION_MESSAGES.passwordRequired,
  passwordType: REGISTRATION_VALIDATION_MESSAGES.passwordType,
  passwordMalformedUnicode: REGISTRATION_VALIDATION_MESSAGES.passwordMalformedUnicode,
  passwordEmpty: 'Password is required.',
  passwordTooLong: `Password must not exceed ${REGISTRATION_VALIDATION_LIMITS.passwordMaxLength} characters.`,
  rememberMeType: 'Remember me option must be a boolean.',
});

export const LOGIN_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: LOGIN_VALIDATION_MESSAGES.summary,
  allowedFields: LOGIN_PUBLIC_FIELDS,
  allowedFieldMessages: {
    email: [
      LOGIN_VALIDATION_MESSAGES.emailRequired,
      LOGIN_VALIDATION_MESSAGES.emailType,
      LOGIN_VALIDATION_MESSAGES.emailInvalidChars,
      LOGIN_VALIDATION_MESSAGES.emailInvalidFormat,
    ],
    password: [
      LOGIN_VALIDATION_MESSAGES.passwordRequired,
      LOGIN_VALIDATION_MESSAGES.passwordType,
      LOGIN_VALIDATION_MESSAGES.passwordMalformedUnicode,
      LOGIN_VALIDATION_MESSAGES.passwordEmpty,
      LOGIN_VALIDATION_MESSAGES.passwordTooLong,
    ],
    rememberMe: [LOGIN_VALIDATION_MESSAGES.rememberMeType],
  },
  allowedRootMessages: [LOGIN_VALIDATION_MESSAGES.rootPlainObject],
});

// Password is NEVER trimmed, lowercased, or modified on login
const loginPasswordSchema = requiredStringField(
  LOGIN_VALIDATION_MESSAGES.passwordRequired,
  LOGIN_VALIDATION_MESSAGES.passwordType
).superRefine((val, ctx) => {
  if (!isWellFormedUnicode(val)) {
    ctx.addIssue({
      code: 'custom',
      message: LOGIN_VALIDATION_MESSAGES.passwordMalformedUnicode,
    });
    return;
  }

  const length = countUnicodeCodePoints(val);
  if (length < 1) {
    ctx.addIssue({
      code: 'custom',
      message: LOGIN_VALIDATION_MESSAGES.passwordEmpty,
    });
    return;
  }

  if (length > REGISTRATION_VALIDATION_LIMITS.passwordMaxLength) {
    ctx.addIssue({
      code: 'custom',
      message: LOGIN_VALIDATION_MESSAGES.passwordTooLong,
    });
  }
});

const rememberMeSchema = z
  .boolean({
    error: LOGIN_VALIDATION_MESSAGES.rememberMeType,
  })
  .optional()
  .default(false);

export const loginSchema = wrapStrictPlainObjectSchema(
  z.strictObject({
    email: emailSchema,
    password: loginPasswordSchema,
    rememberMe: rememberMeSchema,
  }),
  LOGIN_VALIDATION_MESSAGES.rootPlainObject
);
