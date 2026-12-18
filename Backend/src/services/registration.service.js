import { MembershipRole, MembershipStatus } from '@prisma/client';
import { prisma as defaultPrisma } from '../config/database.js';
import {
  registrationSchema,
  REGISTRATION_VALIDATION_LIMITS,
  REGISTRATION_VALIDATION_MESSAGES,
} from '../validators/registration.validator.js';
import {
  hashPassword as defaultHashPassword,
  PasswordError,
  PASSWORD_ERROR_CODES,
} from '../utils/password.js';
import {
  generateBaseSlug as defaultGenerateBaseSlug,
  generateSlugCandidate as defaultGenerateSlugCandidate,
  isValidSlug as defaultIsValidSlug,
  SlugError,
  SLUG_ERROR_CODES,
} from '../utils/slug.js';
import { sendVerificationForUser as defaultSendVerificationForUser } from './verification.service.js';

/**
 * Centralized registration service policy constants (Milestones B4.6 & B4.7).
 * Validation limits are sourced from the consolidated registration validator.
 */
export const REGISTRATION_LIMITS = Object.freeze({
  ...REGISTRATION_VALIDATION_LIMITS,
  maxSlugAttempts: 10,
});

export const REGISTRATION_NEXT_ACTIONS = Object.freeze({
  VERIFY_EMAIL: 'VERIFY_EMAIL',
});

export const REGISTRATION_ERROR_CODES = Object.freeze({
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  REGISTRATION_CONFLICT: 'REGISTRATION_CONFLICT',
  REGISTRATION_DISABLED: 'REGISTRATION_DISABLED',
  INTERNAL_SERVER_ERROR: 'INTERNAL_SERVER_ERROR',
});

const GENERIC_CONFLICT_MESSAGE = 'Unable to complete registration.';
const GENERIC_INTERNAL_ERROR_MESSAGE =
  'Unable to complete registration due to an internal error';
const APPROVED_SERVICE_VALIDATION_MESSAGES = new Set(
  Object.values(REGISTRATION_VALIDATION_MESSAGES)
);

/**
 * Sanitized service-level error for OpsFlow registration failures.
 * Never embeds user-provided credentials, emails, hashes, SQL, or raw database messages.
 */
export class RegistrationError extends Error {
  /**
   * @param {string} code - One of REGISTRATION_ERROR_CODES
   * @param {string} message - Safe public-facing diagnostic message
   * @param {number} [statusCode=500] - Suggested HTTP status code
   */
  constructor(code, message, statusCode = 500) {
    super(message);
    this.name = 'RegistrationError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

/**
 * Validates and normalizes registration input using the consolidated registrationSchema.
 * Never bypasses validation regardless of whether called via HTTP middleware or directly.
 *
 * @param {unknown} registrationData
 * @returns {{ companyName: string, fullName: string, email: string, password: string }}
 */
function validateAndNormalizeRegistrationInput(registrationData) {
  const parsed = registrationSchema.safeParse(registrationData);
  if (!parsed.success) {
    const firstIssue = parsed.error?.issues?.[0];
    let safeMessage = 'Invalid registration details';

    if (firstIssue?.code === 'unrecognized_keys') {
      safeMessage = 'Unexpected registration fields are not allowed';
    } else if (
      typeof firstIssue?.message === 'string' &&
      APPROVED_SERVICE_VALIDATION_MESSAGES.has(firstIssue.message)
    ) {
      safeMessage = firstIssue.message;
    }

    throw new RegistrationError(
      REGISTRATION_ERROR_CODES.VALIDATION_ERROR,
      safeMessage,
      400
    );
  }

  return {
    companyName: parsed.data.companyName,
    fullName: parsed.data.fullName,
    email: parsed.data.email,
    password: parsed.data.password,
  };
}

/**
 * Classifies Prisma 7 (@prisma/adapter-pg) unique constraint violations using
 * transaction operation stage and strictly verified adapter constraint metadata.
 *
 * Requires consistent evidence across ALL verified Prisma 7.10.1 + @prisma/adapter-pg fields:
 * - Duplicate email (EMAIL_CONFLICT):
 *   code === 'P2002', stage === 'USER_CREATE', modelName === 'User',
 *   driverAdapterError.cause.kind === 'UniqueConstraintViolation',
 *   driverAdapterError.cause.originalCode === '23505',
 *   driverAdapterError.cause.table === 'users',
 *   driverAdapterError.cause.constraint.index === 'uq_users_email'
 * - Duplicate slug (SLUG_CONFLICT):
 *   code === 'P2002', stage === 'ORGANIZATION_CREATE', modelName === 'Organization',
 *   driverAdapterError.cause.kind === 'UniqueConstraintViolation',
 *   driverAdapterError.cause.originalCode === '23505',
 *   driverAdapterError.cause.table === 'organizations',
 *   driverAdapterError.cause.constraint.index === 'uq_organizations_slug'
 *
 * Rejects missing, contradictory, malformed, or unknown metadata, and never allows
 * matching field-name fallbacks or raw error message strings to override constraint indexes.
 *
 * @param {unknown} err
 * @param {'USER_CREATE'|'ORGANIZATION_CREATE'|'MEMBERSHIP_CREATE'|string} stage
 * @returns {'EMAIL_CONFLICT'|'SLUG_CONFLICT'|null}
 */
export function classifyUniqueConstraintConflict(err, stage) {
  if (!err || typeof err !== 'object' || err.code !== 'P2002') {
    return null;
  }

  const meta = err.meta && typeof err.meta === 'object' ? err.meta : null;
  if (!meta) {
    return null;
  }

  const modelName = meta.modelName;
  const driverCause = meta.driverAdapterError?.cause;
  if (!driverCause || typeof driverCause !== 'object') {
    return null;
  }

  const driverKind = driverCause.kind;
  const originalCode = driverCause.originalCode;
  const tableName = driverCause.table;
  const constraintIndex = driverCause.constraint?.index;

  if (driverKind !== 'UniqueConstraintViolation' || originalCode !== '23505') {
    return null;
  }

  if (typeof modelName !== 'string' || typeof tableName !== 'string' || typeof constraintIndex !== 'string') {
    return null;
  }

  if (
    stage === 'USER_CREATE' &&
    modelName === 'User' &&
    tableName === 'users' &&
    constraintIndex === 'uq_users_email'
  ) {
    return 'EMAIL_CONFLICT';
  }

  if (
    stage === 'ORGANIZATION_CREATE' &&
    modelName === 'Organization' &&
    tableName === 'organizations' &&
    constraintIndex === 'uq_organizations_slug'
  ) {
    return 'SLUG_CONFLICT';
  }

  return null;
}

/**
 * Factory creating the organization registration service with explicit dependency injection
 * for isolated unit testing and controlled integration rollback testing.
 *
 * Configuration validation:
 * - `maxSlugAttempts` defaults to 10 (`REGISTRATION_LIMITS.maxSlugAttempts`).
 * - If provided explicitly, `maxSlugAttempts` must be a positive safe integer in [1, 10].
 * - Overrides greater than 10, non-positive values, non-integers, or non-numbers fail fast
 *   with `RegistrationError(INTERNAL_SERVER_ERROR)`.
 *
 * @param {Object} [dependencies]
 * @param {Object} [dependencies.prismaClient] - PrismaClient instance exposing $transaction
 * @param {(password: string) => Promise<string>} [dependencies.hashPasswordFn]
 * @param {(companyName: string) => string} [dependencies.generateBaseSlugFn]
 * @param {(baseSlug: string, attempt: number) => string} [dependencies.generateSlugCandidateFn]
 * @param {(slug: unknown) => boolean} [dependencies.isValidSlugFn]
 * @param {number} [dependencies.maxSlugAttempts] - Integer in [1, 10]
 * @returns {{ registerOrganization: (registrationData: Object) => Promise<Object> }}
 */
export function createRegistrationService(dependencies = {}) {
  const prismaClient = dependencies.prismaClient || defaultPrisma;
  const hashPasswordFn = dependencies.hashPasswordFn || defaultHashPassword;
  const generateBaseSlugFn = dependencies.generateBaseSlugFn || defaultGenerateBaseSlug;
  const generateSlugCandidateFn =
    dependencies.generateSlugCandidateFn || defaultGenerateSlugCandidate;
  const isValidSlugFn = dependencies.isValidSlugFn || defaultIsValidSlug;
  const sendVerificationForUserFn =
    dependencies.sendVerificationForUserFn !== undefined
      ? dependencies.sendVerificationForUserFn
      : dependencies.prismaClient
        ? null
        : defaultSendVerificationForUser;

  let maxSlugAttempts = REGISTRATION_LIMITS.maxSlugAttempts;
  if (dependencies.maxSlugAttempts !== undefined) {
    if (
      typeof dependencies.maxSlugAttempts !== 'number' ||
      !Number.isSafeInteger(dependencies.maxSlugAttempts) ||
      dependencies.maxSlugAttempts < 1 ||
      dependencies.maxSlugAttempts > REGISTRATION_LIMITS.maxSlugAttempts
    ) {
      throw new RegistrationError(
        REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
        'Invalid registration retry limit configuration',
        500
      );
    }
    maxSlugAttempts = dependencies.maxSlugAttempts;
  }

  /**
   * Registers a new organization tenant, initial OWNER user, and ACTIVE OWNER membership
   * atomically inside a PostgreSQL transaction.
   *
   * @param {Object} registrationData
   * @returns {Promise<Object>} Safe registration summary (never exposes password hashes or tokens)
   */
  async function registerOrganization(registrationData) {
    // 1. Validate & normalize input before any cryptographic work or DB queries
    const { companyName, fullName, email, password } =
      validateAndNormalizeRegistrationInput(registrationData);

    // 2. Generate and validate base slug once deterministically
    let baseSlug;
    try {
      baseSlug = generateBaseSlugFn(companyName);
    } catch (err) {
      if (err instanceof SlugError && err.code === SLUG_ERROR_CODES.INVALID_ORGANIZATION_NAME) {
        throw new RegistrationError(
          REGISTRATION_ERROR_CODES.VALIDATION_ERROR,
          'Company name cannot be converted to a valid organization identifier',
          400
        );
      }
      throw new RegistrationError(
        REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
        GENERIC_INTERNAL_ERROR_MESSAGE,
        500
      );
    }

    let isBaseSlugValid = false;
    try {
      isBaseSlugValid = isValidSlugFn(baseSlug) === true;
    } catch (_err) {
      isBaseSlugValid = false;
    }
    if (!isBaseSlugValid) {
      throw new RegistrationError(
        REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
        GENERIC_INTERNAL_ERROR_MESSAGE,
        500
      );
    }

    // 3. Hash password ONCE prior to opening any database transaction or retry loop
    let passwordHash;
    try {
      passwordHash = await hashPasswordFn(password);
    } catch (err) {
      if (err instanceof PasswordError && err.code === PASSWORD_ERROR_CODES.INVALID_INPUT) {
        throw new RegistrationError(
          REGISTRATION_ERROR_CODES.VALIDATION_ERROR,
          'Invalid password input',
          400
        );
      }
      throw new RegistrationError(
        REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
        GENERIC_INTERNAL_ERROR_MESSAGE,
        500
      );
    }
    if (typeof passwordHash !== 'string' || !passwordHash.startsWith('$argon2id$')) {
      throw new RegistrationError(
        REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
        GENERIC_INTERNAL_ERROR_MESSAGE,
        500
      );
    }

    // 4. Execute bounded atomic registration attempts using fresh transactions on confirmed slug collisions
    for (let attempt = 1; attempt <= maxSlugAttempts; attempt += 1) {
      let slugCandidate;
      try {
        slugCandidate = generateSlugCandidateFn(baseSlug, attempt);
      } catch (_err) {
        throw new RegistrationError(
          REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
          GENERIC_INTERNAL_ERROR_MESSAGE,
          500
        );
      }

      let isCandidateValid = false;
      try {
        isCandidateValid = isValidSlugFn(slugCandidate) === true;
      } catch (_err) {
        isCandidateValid = false;
      }
      if (!isCandidateValid) {
        throw new RegistrationError(
          REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
          GENERIC_INTERNAL_ERROR_MESSAGE,
          500
        );
      }

      let transactionStage = 'TRANSACTION_START';

      try {
        const result = await prismaClient.$transaction(async (tx) => {
          transactionStage = 'USER_CREATE';
          const createdUser = await tx.user.create({
            data: {
              fullName,
              email,
              passwordHash,
              emailVerifiedAt: null,
            },
            select: {
              id: true,
              fullName: true,
              email: true,
              emailVerifiedAt: true,
            },
          });

          transactionStage = 'ORGANIZATION_CREATE';
          const createdOrganization = await tx.organization.create({
            data: {
              name: companyName,
              slug: slugCandidate,
            },
            select: {
              id: true,
              name: true,
              slug: true,
            },
          });

          transactionStage = 'MEMBERSHIP_CREATE';
          const createdMembership = await tx.membership.create({
            data: {
              userId: createdUser.id,
              organizationId: createdOrganization.id,
              role: MembershipRole.OWNER,
              status: MembershipStatus.ACTIVE,
            },
            select: {
              role: true,
              status: true,
            },
          });

          return {
            user: {
              id: createdUser.id,
              fullName: createdUser.fullName,
              email: createdUser.email,
              emailVerified: createdUser.emailVerifiedAt !== null,
            },
            organization: {
              id: createdOrganization.id,
              name: createdOrganization.name,
              slug: createdOrganization.slug,
            },
            membership: {
              role: createdMembership.role,
              status: createdMembership.status,
            },
            nextAction: REGISTRATION_NEXT_ACTIONS.VERIFY_EMAIL,
          };
        });

        if (sendVerificationForUserFn) {
          try {
            const dispatchOutcome = await sendVerificationForUserFn({
              userId: result.user.id,
              organizationName: result.organization?.name,
            });
            if (dispatchOutcome && dispatchOutcome.delivered === false) {
              return { ...result, verificationEmailSent: false };
            }
          } catch (_verificationErr) {
            // Committed User/Organization/Membership must never roll back or fail
            // if email dispatch fails transiently; report honest non-delivery flag instead.
            return { ...result, verificationEmailSent: false };
          }
        }

        return result;
      } catch (err) {
        const conflictKind = classifyUniqueConstraintConflict(err, transactionStage);

        if (conflictKind === 'EMAIL_CONFLICT') {
          throw new RegistrationError(
            REGISTRATION_ERROR_CODES.REGISTRATION_CONFLICT,
            GENERIC_CONFLICT_MESSAGE,
            409
          );
        }

        if (conflictKind === 'SLUG_CONFLICT') {
          if (attempt < maxSlugAttempts) {
            // Previous transaction rolled back cleanly; retry with a fresh transaction and next slug
            continue;
          }
          throw new RegistrationError(
            REGISTRATION_ERROR_CODES.REGISTRATION_CONFLICT,
            GENERIC_CONFLICT_MESSAGE,
            409
          );
        }

        // All unknown unique constraints, foreign key errors, DB errors, and injected dependency
        // failures (including injected RegistrationError instances) fall through without retrying
        // and return a strictly sanitized 500 error.
        throw new RegistrationError(
          REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
          GENERIC_INTERNAL_ERROR_MESSAGE,
          500
        );
      }
    }

    throw new RegistrationError(
      REGISTRATION_ERROR_CODES.REGISTRATION_CONFLICT,
      GENERIC_CONFLICT_MESSAGE,
      409
    );
  }

  return { registerOrganization };
}

const defaultRegistrationService = createRegistrationService();

export const { registerOrganization } = defaultRegistrationService;
