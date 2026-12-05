import { Router } from 'express';
import { validateRequest } from '../middleware/validateRequest.js';
import {
  registrationSchema,
  REGISTRATION_VALIDATION_POLICY,
} from '../validators/registration.validator.js';
import {
  registerController as defaultRegisterController,
  createRegistrationController,
} from '../controllers/registration.controller.js';

/**
 * Factory creating the authentication Express router.
 * Supports dependency injection of a registration service test double for isolated API tests.
 * Explicitly selects registration's public field allowlist and approved validation policy.
 *
 * @param {Object} [dependencies]
 * @param {(registrationData: Object) => Promise<Object>} [dependencies.registerOrganizationFn]
 * @returns {import('express').Router}
 */
export function createAuthRouter(dependencies = {}) {
  const router = Router();
  const registerHandler = dependencies.registerOrganizationFn
    ? createRegistrationController({ registerOrganizationFn: dependencies.registerOrganizationFn })
    : defaultRegisterController;

  router.post(
    '/register',
    validateRequest(registrationSchema, REGISTRATION_VALIDATION_POLICY),
    registerHandler
  );

  return router;
}

const authRoutes = createAuthRouter();

export default authRoutes;