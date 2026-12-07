import { Router } from 'express';
import {
  authenticateSession as defaultAuthenticateSession,
  createAuthenticateSessionMiddleware,
  requireTrustedOrigin as defaultRequireTrustedOrigin,
  requireCsrfProtection as defaultRequireCsrfProtection,
} from '../middleware/auth.middleware.js';
import { createRequireWorkspaceAccessMiddleware } from '../contracts/workspaceAuth.contract.js';
import { validateRequest, requireJsonContentType } from '../middleware/validateRequest.js';
import {
  createInvitationSchema,
  CREATE_INVITATION_VALIDATION_POLICY,
  acceptInvitationExistingSchema,
  ACCEPT_INVITATION_EXISTING_VALIDATION_POLICY,
  acceptInvitationNewUserSchema,
  ACCEPT_INVITATION_NEW_USER_VALIDATION_POLICY,
} from '../validators/invitation.validator.js';
import { createInvitationControllers } from '../controllers/invitation.controller.js';

/**
 * Factory creating OpsFlow's invitation management and acceptance router.
 *
 * @param {Object} [dependencies]
 */
export function createInvitationRouter(dependencies = {}) {
  const router = Router();

  const authMiddleware = dependencies.getAuthenticatedSessionFn
    ? createAuthenticateSessionMiddleware({
        getAuthenticatedSessionFn: dependencies.getAuthenticatedSessionFn,
      })
    : defaultAuthenticateSession;

  const csrfMiddleware = dependencies.csrfProtectionMiddleware || defaultRequireCsrfProtection;
  const originMiddleware = dependencies.originProtectionMiddleware || defaultRequireTrustedOrigin;

  const workspaceAccessMiddleware = createRequireWorkspaceAccessMiddleware({
    resolveMembershipFn: dependencies.resolveMembershipFn,
  });

  const controllers = createInvitationControllers({
    invitationService: dependencies.invitationService,
  });

  // Public invitation preview & new-user acceptance (origin-protected)
  router.get('/invitations/preview', controllers.previewInvitationController);

  router.post(
    '/invitations/accept',
    originMiddleware,
    requireJsonContentType(),
    validateRequest(acceptInvitationNewUserSchema, ACCEPT_INVITATION_NEW_USER_VALIDATION_POLICY),
    controllers.acceptInvitationNewUserController
  );

  // Authenticated existing-user acceptance (CSRF + session)
  router.post(
    '/invitations/accept-authenticated',
    csrfMiddleware,
    authMiddleware,
    requireJsonContentType(),
    validateRequest(acceptInvitationExistingSchema, ACCEPT_INVITATION_EXISTING_VALIDATION_POLICY),
    controllers.acceptInvitationExistingController
  );

  // Organization-scoped invitation management (CSRF + session + active workspace)
  router.get(
    '/invitations',
    authMiddleware,
    workspaceAccessMiddleware,
    controllers.listInvitationsController
  );

  router.post(
    '/invitations',
    csrfMiddleware,
    authMiddleware,
    workspaceAccessMiddleware,
    requireJsonContentType(),
    validateRequest(createInvitationSchema, CREATE_INVITATION_VALIDATION_POLICY),
    controllers.createInvitationController
  );

  router.post(
    '/invitations/:invitationId/revoke',
    csrfMiddleware,
    authMiddleware,
    workspaceAccessMiddleware,
    controllers.revokeInvitationController
  );

  return router;
}

const invitationRoutes = createInvitationRouter();

export default invitationRoutes;
