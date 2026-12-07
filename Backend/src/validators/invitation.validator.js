import { z } from 'zod';
import { MembershipRole } from '@prisma/client';
import { createValidationPolicy } from '../middleware/validateRequest.js';
import {
  REGISTRATION_VALIDATION_LIMITS,
  REGISTRATION_VALIDATION_MESSAGES,
  countUnicodeCodePoints,
  emailSchema,
  isWellFormedUnicode,
  requiredStringField,
  wrapStrictPlainObjectSchema,
} from './registration.validator.js';
import {
  isValidResetTokenFormat,
  PASSWORD_RECOVERY_VALIDATION_MESSAGES,
} from './passwordRecovery.validator.js';

export const INVITABLE_ROLES = Object.freeze([
  MembershipRole.PROJECT_MANAGER,
  MembershipRole.TEAM_LEAD,
  MembershipRole.DEVELOPER,
]);

export const INVITATION_VALIDATION_MESSAGES = Object.freeze({
  createSummary: 'Please check your invitation details.',
  createRootPlainObject: 'Invitation payload must be a plain JSON object.',
  emailRequired: REGISTRATION_VALIDATION_MESSAGES.emailRequired,
  emailType: REGISTRATION_VALIDATION_MESSAGES.emailType,
  emailInvalidChars: REGISTRATION_VALIDATION_MESSAGES.emailInvalidChars,
  emailInvalidFormat: REGISTRATION_VALIDATION_MESSAGES.emailInvalidFormat,
  roleRequired: 'Invitation role is required.',
  roleOwnerForbidden: 'Invitations cannot assign the OWNER role.',
  roleInvalid: 'Invitation role must be PROJECT_MANAGER, TEAM_LEAD, or DEVELOPER.',
  acceptSummary: 'Please check your invitation acceptance details.',
  acceptRootPlainObject: 'Invitation acceptance payload must be a plain JSON object.',
  invalidToken: 'This invitation link is invalid or has expired.',
  fullNameRequired: REGISTRATION_VALIDATION_MESSAGES.fullNameRequired,
  fullNameType: REGISTRATION_VALIDATION_MESSAGES.fullNameType,
  fullNameInvalidChars: REGISTRATION_VALIDATION_MESSAGES.fullNameInvalidChars,
  fullNameLength: REGISTRATION_VALIDATION_MESSAGES.fullNameLength,
  passwordRequired: REGISTRATION_VALIDATION_MESSAGES.passwordRequired,
  passwordType: REGISTRATION_VALIDATION_MESSAGES.passwordType,
  passwordInvalidChars: REGISTRATION_VALIDATION_MESSAGES.passwordMalformedUnicode,
  passwordLength: REGISTRATION_VALIDATION_MESSAGES.passwordLength,
  confirmMax: PASSWORD_RECOVERY_VALIDATION_MESSAGES.confirmMax,
  confirmMismatch: 'Passwords do not match',
  acceptTermsRequired: 'You must agree to the Terms of Service and Privacy Policy.',
});

export const CREATE_INVITATION_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: INVITATION_VALIDATION_MESSAGES.createSummary,
  allowedFields: ['email', 'role'],
  allowedFieldMessages: {
    email: [
      INVITATION_VALIDATION_MESSAGES.emailRequired,
      INVITATION_VALIDATION_MESSAGES.emailType,
      INVITATION_VALIDATION_MESSAGES.emailInvalidChars,
      INVITATION_VALIDATION_MESSAGES.emailInvalidFormat,
    ],
    role: [
      INVITATION_VALIDATION_MESSAGES.roleRequired,
      INVITATION_VALIDATION_MESSAGES.roleOwnerForbidden,
      INVITATION_VALIDATION_MESSAGES.roleInvalid,
    ],
  },
  allowedRootMessages: [INVITATION_VALIDATION_MESSAGES.createRootPlainObject],
});

export const ACCEPT_INVITATION_EXISTING_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: INVITATION_VALIDATION_MESSAGES.acceptSummary,
  allowedFields: ['token'],
  allowedFieldMessages: {
    token: [INVITATION_VALIDATION_MESSAGES.invalidToken],
  },
  allowedRootMessages: [INVITATION_VALIDATION_MESSAGES.acceptRootPlainObject],
});

export const ACCEPT_INVITATION_NEW_USER_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: INVITATION_VALIDATION_MESSAGES.acceptSummary,
  allowedFields: ['token', 'fullName', 'password', 'confirmPassword', 'acceptTerms'],
  allowedFieldMessages: {
    token: [INVITATION_VALIDATION_MESSAGES.invalidToken],
    fullName: [
      INVITATION_VALIDATION_MESSAGES.fullNameRequired,
      INVITATION_VALIDATION_MESSAGES.fullNameType,
      INVITATION_VALIDATION_MESSAGES.fullNameInvalidChars,
      INVITATION_VALIDATION_MESSAGES.fullNameLength,
    ],
    password: [
      INVITATION_VALIDATION_MESSAGES.passwordRequired,
      INVITATION_VALIDATION_MESSAGES.passwordType,
      INVITATION_VALIDATION_MESSAGES.passwordInvalidChars,
      INVITATION_VALIDATION_MESSAGES.passwordLength,
    ],
    confirmPassword: [
      INVITATION_VALIDATION_MESSAGES.confirmMax,
      INVITATION_VALIDATION_MESSAGES.confirmMismatch,
    ],
    acceptTerms: [INVITATION_VALIDATION_MESSAGES.acceptTermsRequired],
  },
  allowedRootMessages: [INVITATION_VALIDATION_MESSAGES.acceptRootPlainObject],
});

export const createInvitationSchema = wrapStrictPlainObjectSchema(
  z.strictObject({
    email: emailSchema,
    role: z
      .string({ error: INVITATION_VALIDATION_MESSAGES.roleRequired })
      .trim()
      .superRefine((val, ctx) => {
        if (val === MembershipRole.OWNER) {
          ctx.addIssue({
            code: 'custom',
            message: INVITATION_VALIDATION_MESSAGES.roleOwnerForbidden,
          });
          return;
        }
        if (!INVITABLE_ROLES.includes(val)) {
          ctx.addIssue({
            code: 'custom',
            message: INVITATION_VALIDATION_MESSAGES.roleInvalid,
          });
        }
      }),
  }),
  INVITATION_VALIDATION_MESSAGES.createRootPlainObject
);

export const acceptInvitationExistingSchema = wrapStrictPlainObjectSchema(
  z.strictObject({
    token: z
      .string({ error: INVITATION_VALIDATION_MESSAGES.invalidToken })
      .refine(isValidResetTokenFormat, {
        error: INVITATION_VALIDATION_MESSAGES.invalidToken,
      }),
  }),
  INVITATION_VALIDATION_MESSAGES.acceptRootPlainObject
);

const invitationFullNameSchema = requiredStringField(
  INVITATION_VALIDATION_MESSAGES.fullNameRequired,
  INVITATION_VALIDATION_MESSAGES.fullNameType
)
  .superRefine((val, ctx) => {
    if (!isWellFormedUnicode(val) || val.includes('\0')) {
      ctx.addIssue({
        code: 'custom',
        message: INVITATION_VALIDATION_MESSAGES.fullNameInvalidChars,
      });
      return;
    }
    const trimmed = val.trim();
    const length = countUnicodeCodePoints(trimmed);
    if (
      length < REGISTRATION_VALIDATION_LIMITS.fullNameMinLength ||
      length > REGISTRATION_VALIDATION_LIMITS.fullNameMaxLength
    ) {
      ctx.addIssue({
        code: 'custom',
        message: INVITATION_VALIDATION_MESSAGES.fullNameLength,
      });
    }
  })
  .transform((val) => val.trim());

const invitationPasswordSchema = requiredStringField(
  INVITATION_VALIDATION_MESSAGES.passwordRequired,
  INVITATION_VALIDATION_MESSAGES.passwordType
).superRefine((val, ctx) => {
  if (!isWellFormedUnicode(val)) {
    ctx.addIssue({
      code: 'custom',
      message: INVITATION_VALIDATION_MESSAGES.passwordInvalidChars,
    });
    return;
  }
  const length = countUnicodeCodePoints(val);
  if (
    length < REGISTRATION_VALIDATION_LIMITS.passwordMinLength ||
    length > REGISTRATION_VALIDATION_LIMITS.passwordMaxLength
  ) {
    ctx.addIssue({
      code: 'custom',
      message: INVITATION_VALIDATION_MESSAGES.passwordLength,
    });
  }
});

export const acceptInvitationNewUserSchema = wrapStrictPlainObjectSchema(
  z
    .strictObject({
      token: z
        .string({ error: INVITATION_VALIDATION_MESSAGES.invalidToken })
        .refine(isValidResetTokenFormat, {
          error: INVITATION_VALIDATION_MESSAGES.invalidToken,
        }),
      fullName: invitationFullNameSchema,
      password: invitationPasswordSchema,
      confirmPassword: z
        .string({ error: INVITATION_VALIDATION_MESSAGES.confirmMismatch })
        .refine((val) => Array.from(val).length <= 128, {
          error: INVITATION_VALIDATION_MESSAGES.confirmMax,
        })
        .optional(),
      acceptTerms: z.literal(true, {
        error: INVITATION_VALIDATION_MESSAGES.acceptTermsRequired,
      }),
    })
    .superRefine((data, ctx) => {
      if (data.confirmPassword !== undefined && data.confirmPassword !== data.password) {
        ctx.addIssue({
          code: 'custom',
          path: ['confirmPassword'],
          message: INVITATION_VALIDATION_MESSAGES.confirmMismatch,
        });
      }
    }),
  INVITATION_VALIDATION_MESSAGES.acceptRootPlainObject
);
