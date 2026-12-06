import { MembershipRole, MembershipStatus } from '@prisma/client';
import {
  registerOrganization as defaultRegisterOrganization,
  RegistrationError,
  REGISTRATION_ERROR_CODES,
  REGISTRATION_NEXT_ACTIONS,
} from '../services/registration.service.js';

function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

/**
 * Explicitly projects ONLY the approved 10 public registration response fields.
 * Fails closed on null, non-object, or structurally malformed service results.
 * Never spreads service objects or forwards unexpected top-level or nested keys.
 *
 * @param {unknown} result
 * @returns {Object}
 */
function projectRegistrationResponse(result) {
  if (!result || typeof result !== 'object') {
    throw new RegistrationError(
      REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
      'Invalid registration response shape',
      500
    );
  }

  const user = result.user;
  const organization = result.organization;
  const membership = result.membership;
  const nextAction = result.nextAction;

  if (
    !user ||
    typeof user !== 'object' ||
    !organization ||
    typeof organization !== 'object' ||
    !membership ||
    typeof membership !== 'object' ||
    !isNonEmptyString(user.id) ||
    !isNonEmptyString(user.fullName) ||
    !isNonEmptyString(user.email) ||
    user.emailVerified !== false ||
    !isNonEmptyString(organization.id) ||
    !isNonEmptyString(organization.name) ||
    !isNonEmptyString(organization.slug) ||
    membership.role !== MembershipRole.OWNER ||
    membership.status !== MembershipStatus.ACTIVE ||
    nextAction !== REGISTRATION_NEXT_ACTIONS.VERIFY_EMAIL
  ) {
    throw new RegistrationError(
      REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
      'Incomplete registration response contract',
      500
    );
  }

  return {
    user: {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      emailVerified: user.emailVerified,
    },
    organization: {
      id: organization.id,
      name: organization.name,
      slug: organization.slug,
    },
    membership: {
      role: membership.role,
      status: membership.status,
    },
    nextAction,
  };
}

/**
 * Factory creating the organization registration Express controller with dependency injection
 * for isolated controller and HTTP API testing.
 *
 * @param {Object} [dependencies]
 * @param {(registrationData: Object) => Promise<Object>} [dependencies.registerOrganizationFn]
 * @returns {import('express').RequestHandler}
 */
export function createRegistrationController(dependencies = {}) {
  const registerOrganizationFn =
    dependencies.registerOrganizationFn || defaultRegisterOrganization;

  /**
   * Handles POST /api/auth/register requests using pre-validated payload (`req.validatedBody`).
   */
  return async function registerController(req, res, next) {
    try {
      if (!req?.validatedBody || typeof req.validatedBody !== 'object') {
        return next(
          new RegistrationError(
            REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
            'Validated registration payload is missing',
            500
          )
        );
      }

      const rawResult = await registerOrganizationFn(req.validatedBody);
      const projectedData = projectRegistrationResponse(rawResult);

      if (rawResult.verificationEmailSent === false) {
        return res.status(201).json({
          success: true,
          message:
            'Registration completed, but the verification email could not be sent right now. Please request a new verification email.',
          data: projectedData,
          verificationEmailSent: false,
        });
      }

      return res.status(201).json({
        success: true,
        message: 'Registration successful.',
        data: projectedData,
      });
    } catch (err) {
      return next(err);
    }
  };
}

export const registerController = createRegistrationController();