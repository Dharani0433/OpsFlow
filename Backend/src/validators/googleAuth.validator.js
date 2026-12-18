import { z } from 'zod';
import { createValidationPolicy } from '../middleware/validateRequest.js';
import {
  REGISTRATION_VALIDATION_LIMITS,
  REGISTRATION_VALIDATION_MESSAGES,
  companyNameSchema,
  fullNameSchema,
  acceptTermsSchema,
  countUnicodeCodePoints,
  isWellFormedUnicode,
  requiredStringField,
  wrapStrictPlainObjectSchema,
} from './registration.validator.js';

const AUTH_TOKEN_REGEX = /^[a-f0-9]{64}$/;

const pendingPasswordSchema = requiredStringField(
  REGISTRATION_VALIDATION_MESSAGES.passwordRequired,
  REGISTRATION_VALIDATION_MESSAGES.passwordType
).superRefine((val, ctx) => {
  if (!isWellFormedUnicode(val)) {
    ctx.addIssue({
      code: 'custom',
      message: REGISTRATION_VALIDATION_MESSAGES.passwordMalformedUnicode,
    });
    return;
  }
  const len = countUnicodeCodePoints(val);
  if (len < 1) {
    ctx.addIssue({
      code: 'custom',
      message: 'Password is required.',
    });
    return;
  }
  if (len > REGISTRATION_VALIDATION_LIMITS.passwordMaxLength) {
    ctx.addIssue({
      code: 'custom',
      message: `Password must not exceed ${REGISTRATION_VALIDATION_LIMITS.passwordMaxLength} characters.`,
    });
  }
});

const newAccountPasswordSchema = requiredStringField(
  REGISTRATION_VALIDATION_MESSAGES.passwordRequired,
  REGISTRATION_VALIDATION_MESSAGES.passwordType
).superRefine((val, ctx) => {
  if (!isWellFormedUnicode(val)) {
    ctx.addIssue({
      code: 'custom',
      message: REGISTRATION_VALIDATION_MESSAGES.passwordMalformedUnicode,
    });
    return;
  }
  const len = countUnicodeCodePoints(val);
  if (len < REGISTRATION_VALIDATION_LIMITS.passwordMinLength) {
    ctx.addIssue({
      code: 'custom',
      message: `Password must be at least ${REGISTRATION_VALIDATION_LIMITS.passwordMinLength} characters.`,
    });
    return;
  }
  if (len > REGISTRATION_VALIDATION_LIMITS.passwordMaxLength) {
    ctx.addIssue({
      code: 'custom',
      message: `Password must not exceed ${REGISTRATION_VALIDATION_LIMITS.passwordMaxLength} characters.`,
    });
  }
});

export const googleInvitationStartSchema = wrapStrictPlainObjectSchema(
  z.strictObject({
    invitationToken: z
      .string({ error: 'Invitation token is required.' })
      .refine((v) => AUTH_TOKEN_REGEX.test(v), 'Invalid invitation token format.'),
  }),
  'Invitation start payload must be a plain JSON object.'
);

export const GOOGLE_INVITATION_START_POLICY = createValidationPolicy({
  summaryMessage: 'Invalid invitation start request.',
  allowedFields: ['invitationToken'],
  allowedFieldMessages: {
    invitationToken: ['Invitation token is required.', 'Invalid invitation token format.'],
  },
  allowedRootMessages: ['Invitation start payload must be a plain JSON object.'],
});

export const googleLinkPasswordSchema = wrapStrictPlainObjectSchema(
  z.strictObject({
    password: pendingPasswordSchema,
    rememberMe: z.boolean().optional().default(false),
  }),
  'Link confirmation payload must be a plain JSON object.'
);

export const GOOGLE_LINK_PASSWORD_POLICY = createValidationPolicy({
  summaryMessage: 'Please enter your current OpsFlow password.',
  allowedFields: ['password', 'rememberMe'],
  allowedFieldMessages: {
    password: [
      REGISTRATION_VALIDATION_MESSAGES.passwordRequired,
      REGISTRATION_VALIDATION_MESSAGES.passwordType,
      REGISTRATION_VALIDATION_MESSAGES.passwordMalformedUnicode,
      'Password is required.',
      `Password must not exceed ${REGISTRATION_VALIDATION_LIMITS.passwordMaxLength} characters.`,
    ],
    rememberMe: [],
  },
  allowedRootMessages: ['Link confirmation payload must be a plain JSON object.'],
});

export const googleRegisterSchema = wrapStrictPlainObjectSchema(
  z.strictObject({
    companyName: companyNameSchema,
    fullName: fullNameSchema,
    acceptTerms: acceptTermsSchema,
  }),
  'Google registration payload must be a plain JSON object.'
);

export const GOOGLE_REGISTER_POLICY = createValidationPolicy({
  summaryMessage: 'Please check your organization registration details.',
  allowedFields: ['companyName', 'fullName', 'acceptTerms'],
  allowedFieldMessages: {
    companyName: [
      REGISTRATION_VALIDATION_MESSAGES.companyNameRequired,
      REGISTRATION_VALIDATION_MESSAGES.companyNameType,
      REGISTRATION_VALIDATION_MESSAGES.companyNameInvalidChars,
      REGISTRATION_VALIDATION_MESSAGES.companyNameLength,
    ],
    fullName: [
      REGISTRATION_VALIDATION_MESSAGES.fullNameRequired,
      REGISTRATION_VALIDATION_MESSAGES.fullNameType,
      REGISTRATION_VALIDATION_MESSAGES.fullNameInvalidChars,
      REGISTRATION_VALIDATION_MESSAGES.fullNameLength,
    ],
    acceptTerms: [REGISTRATION_VALIDATION_MESSAGES.acceptTermsRequired],
  },
  allowedRootMessages: ['Google registration payload must be a plain JSON object.'],
});

export const googleAcceptInviteSchema = wrapStrictPlainObjectSchema(
  z.strictObject({
    fullName: fullNameSchema,
    acceptTerms: acceptTermsSchema,
  }),
  'Google invitation acceptance payload must be a plain JSON object.'
);

export const GOOGLE_ACCEPT_INVITE_POLICY = createValidationPolicy({
  summaryMessage: 'Please check your invitation acceptance details.',
  allowedFields: ['fullName', 'acceptTerms'],
  allowedFieldMessages: {
    fullName: [
      REGISTRATION_VALIDATION_MESSAGES.fullNameRequired,
      REGISTRATION_VALIDATION_MESSAGES.fullNameType,
      REGISTRATION_VALIDATION_MESSAGES.fullNameInvalidChars,
      REGISTRATION_VALIDATION_MESSAGES.fullNameLength,
    ],
    acceptTerms: [REGISTRATION_VALIDATION_MESSAGES.acceptTermsRequired],
  },
  allowedRootMessages: ['Google invitation acceptance payload must be a plain JSON object.'],
});

export const reauthPasswordSchema = wrapStrictPlainObjectSchema(
  z.strictObject({
    password: pendingPasswordSchema,
  }),
  'Reauthentication payload must be a plain JSON object.'
);

export const REAUTH_PASSWORD_POLICY = createValidationPolicy({
  summaryMessage: 'Please enter your current password to confirm.',
  allowedFields: ['password'],
  allowedFieldMessages: {
    password: [
      REGISTRATION_VALIDATION_MESSAGES.passwordRequired,
      REGISTRATION_VALIDATION_MESSAGES.passwordType,
      REGISTRATION_VALIDATION_MESSAGES.passwordMalformedUnicode,
      'Password is required.',
      `Password must not exceed ${REGISTRATION_VALIDATION_LIMITS.passwordMaxLength} characters.`,
    ],
  },
  allowedRootMessages: ['Reauthentication payload must be a plain JSON object.'],
});

export const setInitialPasswordSchema = wrapStrictPlainObjectSchema(
  z
    .strictObject({
      newPassword: newAccountPasswordSchema,
      confirmPassword: requiredStringField(
        REGISTRATION_VALIDATION_MESSAGES.confirmPasswordRequired,
        REGISTRATION_VALIDATION_MESSAGES.confirmPasswordType
      ),
    })
    .superRefine((data, ctx) => {
      if (data.newPassword !== data.confirmPassword) {
        ctx.addIssue({
          code: 'custom',
          path: ['confirmPassword'],
          message: REGISTRATION_VALIDATION_MESSAGES.confirmPasswordMismatch,
        });
      }
    }),
  'Password setup payload must be a plain JSON object.'
);

export const SET_INITIAL_PASSWORD_POLICY = createValidationPolicy({
  summaryMessage: 'Please check your new password details.',
  allowedFields: ['newPassword', 'confirmPassword'],
  allowedFieldMessages: {
    newPassword: [
      REGISTRATION_VALIDATION_MESSAGES.passwordRequired,
      REGISTRATION_VALIDATION_MESSAGES.passwordType,
      REGISTRATION_VALIDATION_MESSAGES.passwordMalformedUnicode,
      `Password must be at least ${REGISTRATION_VALIDATION_LIMITS.passwordMinLength} characters.`,
      `Password must not exceed ${REGISTRATION_VALIDATION_LIMITS.passwordMaxLength} characters.`,
    ],
    confirmPassword: [
      REGISTRATION_VALIDATION_MESSAGES.confirmPasswordRequired,
      REGISTRATION_VALIDATION_MESSAGES.confirmPasswordType,
      REGISTRATION_VALIDATION_MESSAGES.confirmPasswordMismatch,
    ],
  },
  allowedRootMessages: ['Password setup payload must be a plain JSON object.'],
});
