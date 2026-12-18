import { z } from 'zod';
import { createValidationPolicy } from '../middleware/validateRequest.js';

/**
 * Authoritative registration validation bounds for OpsFlow (Milestones B4.6 & B4.7).
 * Consolidated single source of truth shared by HTTP validation middleware and
 * direct calls to registration.service.js.
 */
export const REGISTRATION_VALIDATION_LIMITS = Object.freeze({
  companyNameMinLength: 2,
  companyNameMaxLength: 150,
  fullNameMinLength: 2,
  fullNameMaxLength: 100,
  emailMaxLength: 254,
  passwordMinLength: 8,
  passwordMaxLength: 128,
});

/**
 * Authoritative public field allowlist for POST /api/auth/register.
 */
export const REGISTRATION_PUBLIC_FIELDS = Object.freeze([
  'companyName',
  'fullName',
  'email',
  'password',
  'confirmPassword',
  'acceptTerms',
]);

/**
 * Static approved validation messages referenced by both the Zod schema and the
 * shared registration validation policy (zero duplicate validation logic).
 */
export const REGISTRATION_VALIDATION_MESSAGES = Object.freeze({
  summary: 'Please check your registration details.',
  rootPlainObject: 'Registration payload must be a plain JSON object.',
  companyNameRequired: 'Company name is required.',
  companyNameType: 'Company name must be a string.',
  companyNameInvalidChars: 'Company name contains invalid characters.',
  companyNameLength: `Company name must be between ${REGISTRATION_VALIDATION_LIMITS.companyNameMinLength} and ${REGISTRATION_VALIDATION_LIMITS.companyNameMaxLength} characters.`,
  fullNameRequired: 'Full name is required.',
  fullNameType: 'Full name must be a string.',
  fullNameInvalidChars: 'Full name contains invalid characters.',
  fullNameLength: `Full name must be between ${REGISTRATION_VALIDATION_LIMITS.fullNameMinLength} and ${REGISTRATION_VALIDATION_LIMITS.fullNameMaxLength} characters.`,
  emailRequired: 'Email address is required.',
  emailType: 'Email address must be a string.',
  emailInvalidChars: 'Email address contains invalid characters.',
  emailInvalidFormat: 'Please provide a valid email address.',
  passwordRequired: 'Password is required.',
  passwordType: 'Password must be a string.',
  passwordMalformedUnicode: 'Password contains malformed Unicode sequences.',
  passwordLength: `Password must be between ${REGISTRATION_VALIDATION_LIMITS.passwordMinLength} and ${REGISTRATION_VALIDATION_LIMITS.passwordMaxLength} characters.`,
  confirmPasswordRequired: 'Password confirmation is required.',
  confirmPasswordType: 'Password confirmation must be a string.',
  confirmPasswordMalformedUnicode: 'Password confirmation contains malformed Unicode sequences.',
  confirmPasswordMismatch: 'Password and confirmation password do not match.',
  acceptTermsRequired: 'You must accept the terms of service to register.',
});

/**
 * Registered feature validation policy consumed explicitly by auth.routes.js
 * and registration.service.js.
 */
export const REGISTRATION_VALIDATION_POLICY = createValidationPolicy({
  summaryMessage: REGISTRATION_VALIDATION_MESSAGES.summary,
  allowedFields: REGISTRATION_PUBLIC_FIELDS,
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
    email: [
      REGISTRATION_VALIDATION_MESSAGES.emailRequired,
      REGISTRATION_VALIDATION_MESSAGES.emailType,
      REGISTRATION_VALIDATION_MESSAGES.emailInvalidChars,
      REGISTRATION_VALIDATION_MESSAGES.emailInvalidFormat,
    ],
    password: [
      REGISTRATION_VALIDATION_MESSAGES.passwordRequired,
      REGISTRATION_VALIDATION_MESSAGES.passwordType,
      REGISTRATION_VALIDATION_MESSAGES.passwordMalformedUnicode,
      REGISTRATION_VALIDATION_MESSAGES.passwordLength,
    ],
    confirmPassword: [
      REGISTRATION_VALIDATION_MESSAGES.confirmPasswordRequired,
      REGISTRATION_VALIDATION_MESSAGES.confirmPasswordType,
      REGISTRATION_VALIDATION_MESSAGES.confirmPasswordMalformedUnicode,
      REGISTRATION_VALIDATION_MESSAGES.confirmPasswordMismatch,
    ],
    acceptTerms: [REGISTRATION_VALIDATION_MESSAGES.acceptTermsRequired],
  },
  allowedRootMessages: [REGISTRATION_VALIDATION_MESSAGES.rootPlainObject],
});

const DANGEROUS_OWN_PROPERTY_NAMES = new Set(['__proto__', 'constructor', 'prototype']);
const EMAIL_LOCAL_REGEX = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const DOMAIN_LABEL_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const DOMAIN_TLD_REGEX = /^[a-z]{2,63}$/;

/**
 * Checks whether a value is a plain JavaScript object (not null, array, Date, Buffer, etc.).
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function isPlainObject(value) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Detects explicit own properties named `__proto__`, `constructor`, or `prototype`
 * (including non-enumerable or JSON-parsed properties) so prototype-pollution-style keys
 * are always rejected safely without reflecting their names.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function hasDangerousOwnKeys(value) {
  if (!isPlainObject(value)) {
    return false;
  }
  return Object.getOwnPropertyNames(value).some((key) => DANGEROUS_OWN_PROPERTY_NAMES.has(key));
}

/**
 * Checks whether a string is well-formed UTF-16 without unpaired surrogates.
 *
 * @param {string} value
 * @returns {boolean}
 */
export function isWellFormedUnicode(value) {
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
 * Counts Unicode code points (matching PostgreSQL character semantics rather than UTF-16 code units).
 *
 * @param {string} value
 * @returns {number}
 */
export function countUnicodeCodePoints(value) {
  return Array.from(value).length;
}

/**
 * Validates a normalized (trimmed, lowercased) email address without ReDoS backtracking risk.
 * Preserves OpsFlow's approved registration email validation policy.
 *
 * @param {string} normalizedEmail
 * @returns {boolean}
 */
export function isValidRegistrationEmail(normalizedEmail) {
  if (
    typeof normalizedEmail !== 'string' ||
    normalizedEmail.length < 3 ||
    normalizedEmail.length > REGISTRATION_VALIDATION_LIMITS.emailMaxLength ||
    countUnicodeCodePoints(normalizedEmail) > REGISTRATION_VALIDATION_LIMITS.emailMaxLength
  ) {
    return false;
  }

  if (/\s/.test(normalizedEmail)) {
    return false;
  }

  const parts = normalizedEmail.split('@');
  if (parts.length !== 2) {
    return false;
  }

  const [localPart, domainPart] = parts;
  if (
    localPart.length === 0 ||
    localPart.length > 64 ||
    localPart.startsWith('.') ||
    localPart.endsWith('.') ||
    localPart.includes('..') ||
    !EMAIL_LOCAL_REGEX.test(localPart)
  ) {
    return false;
  }

  if (domainPart.length < 3 || domainPart.length > 253 || !domainPart.includes('.')) {
    return false;
  }

  const labels = domainPart.split('.');
  if (labels.length < 2) {
    return false;
  }

  for (let i = 0; i < labels.length; i += 1) {
    const label = labels[i];
    if (label.length === 0 || label.length > 63 || !DOMAIN_LABEL_REGEX.test(label)) {
      return false;
    }
  }

  const tld = labels[labels.length - 1];
  return DOMAIN_TLD_REGEX.test(tld);
}

/**
 * Helper building a required string field validator with differentiated missing vs type errors.
 */
export function requiredStringField(requiredMessage, typeMessage) {
  return z.string({
    error: (issue) => (issue.input === undefined ? requiredMessage : typeMessage),
  });
}

export const companyNameSchema = requiredStringField(
  REGISTRATION_VALIDATION_MESSAGES.companyNameRequired,
  REGISTRATION_VALIDATION_MESSAGES.companyNameType
)
  .superRefine((val, ctx) => {
    if (!isWellFormedUnicode(val) || val.includes('\0')) {
      ctx.addIssue({
        code: 'custom',
        message: REGISTRATION_VALIDATION_MESSAGES.companyNameInvalidChars,
      });
      return;
    }
    const trimmed = val.trim();
    const length = countUnicodeCodePoints(trimmed);
    if (
      length < REGISTRATION_VALIDATION_LIMITS.companyNameMinLength ||
      length > REGISTRATION_VALIDATION_LIMITS.companyNameMaxLength
    ) {
      ctx.addIssue({
        code: 'custom',
        message: REGISTRATION_VALIDATION_MESSAGES.companyNameLength,
      });
    }
  })
  .transform((val) => val.trim());

export const fullNameSchema = requiredStringField(
  REGISTRATION_VALIDATION_MESSAGES.fullNameRequired,
  REGISTRATION_VALIDATION_MESSAGES.fullNameType
)
  .superRefine((val, ctx) => {
    if (!isWellFormedUnicode(val) || val.includes('\0')) {
      ctx.addIssue({
        code: 'custom',
        message: REGISTRATION_VALIDATION_MESSAGES.fullNameInvalidChars,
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
        message: REGISTRATION_VALIDATION_MESSAGES.fullNameLength,
      });
    }
  })
  .transform((val) => val.trim());

export const emailSchema = requiredStringField(
  REGISTRATION_VALIDATION_MESSAGES.emailRequired,
  REGISTRATION_VALIDATION_MESSAGES.emailType
)
  .superRefine((val, ctx) => {
    if (!isWellFormedUnicode(val) || val.includes('\0')) {
      ctx.addIssue({
        code: 'custom',
        message: REGISTRATION_VALIDATION_MESSAGES.emailInvalidChars,
      });
      return;
    }
    const normalized = val.trim().toLowerCase();
    if (!isValidRegistrationEmail(normalized)) {
      ctx.addIssue({
        code: 'custom',
        message: REGISTRATION_VALIDATION_MESSAGES.emailInvalidFormat,
      });
    }
  })
  .transform((val) => val.trim().toLowerCase());

// Password is NEVER trimmed, lowercased, normalized, or truncated
const passwordSchema = requiredStringField(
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
  const length = countUnicodeCodePoints(val);
  if (
    length < REGISTRATION_VALIDATION_LIMITS.passwordMinLength ||
    length > REGISTRATION_VALIDATION_LIMITS.passwordMaxLength
  ) {
    ctx.addIssue({
      code: 'custom',
      message: REGISTRATION_VALIDATION_MESSAGES.passwordLength,
    });
  }
});

const confirmPasswordSchema = requiredStringField(
  REGISTRATION_VALIDATION_MESSAGES.confirmPasswordRequired,
  REGISTRATION_VALIDATION_MESSAGES.confirmPasswordType
).superRefine((val, ctx) => {
  if (!isWellFormedUnicode(val)) {
    ctx.addIssue({
      code: 'custom',
      message: REGISTRATION_VALIDATION_MESSAGES.confirmPasswordMalformedUnicode,
    });
  }
});

export const acceptTermsSchema = z.literal(true, {
  error: REGISTRATION_VALIDATION_MESSAGES.acceptTermsRequired,
});

const registrationObjectSchema = z
  .strictObject({
    companyName: companyNameSchema,
    fullName: fullNameSchema,
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: confirmPasswordSchema,
    acceptTerms: acceptTermsSchema,
  })
  .superRefine((data, ctx) => {
    if (data.password !== data.confirmPassword) {
      ctx.addIssue({
        code: 'custom',
        path: ['confirmPassword'],
        message: REGISTRATION_VALIDATION_MESSAGES.confirmPasswordMismatch,
      });
    }
  });

/**
 * Wraps a strict object schema with root plain-object and dangerous-own-keys checks.
 *
 * @param {import('zod').ZodTypeAny} objectSchema
 * @param {string} rootPlainObjectMessage
 */
export function wrapStrictPlainObjectSchema(objectSchema, rootPlainObjectMessage) {
  return z
    .custom((val) => isPlainObject(val), {
      error: rootPlainObjectMessage,
    })
    .superRefine((val, ctx) => {
      if (hasDangerousOwnKeys(val)) {
        ctx.addIssue({
          code: 'unrecognized_keys',
          keys: [],
          message: 'Unexpected fields are not allowed.',
        });
      }
    })
    .pipe(objectSchema);
}

/**
 * Authoritative Zod schema for OpsFlow organization registration.
 * Rejects non-plain objects, explicit own special JSON keys (__proto__, constructor, prototype),
 * and unexpected fields before validating/normalizing fields.
 */
export const registrationSchema = wrapStrictPlainObjectSchema(
  registrationObjectSchema,
  REGISTRATION_VALIDATION_MESSAGES.rootPlainObject
);