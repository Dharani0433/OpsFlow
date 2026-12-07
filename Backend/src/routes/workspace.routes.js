import { Router } from 'express';
import {
  authenticateSession as defaultAuthenticateSession,
  createAuthenticateSessionMiddleware,
  requireCsrfProtection as defaultRequireCsrfProtection,
} from '../middleware/auth.middleware.js';
import { createRequireWorkspaceAccessMiddleware } from '../contracts/workspaceAuth.contract.js';
import { validateRequest, requireJsonContentType } from '../middleware/validateRequest.js';
import {
  selectWorkspaceSchema,
  SELECT_WORKSPACE_VALIDATION_POLICY,
} from '../validators/workspace.validator.js';
import { createWorkspaceControllers } from '../controllers/workspace.controller.js';

/**
 * Factory creating OpsFlow's authenticated workspace discovery and selection router.
 *
 * @param {Object} [dependencies]
 */
export function createWorkspaceRouter(dependencies = {}) {
  const router = Router();

  const authMiddleware = dependencies.getAuthenticatedSessionFn
    ? createAuthenticateSessionMiddleware({
        getAuthenticatedSessionFn: dependencies.getAuthenticatedSessionFn,
      })
    : defaultAuthenticateSession;

  const csrfMiddleware = dependencies.csrfProtectionMiddleware || defaultRequireCsrfProtection;

  const workspaceAccessMiddleware = createRequireWorkspaceAccessMiddleware({
    resolveMembershipFn: dependencies.resolveMembershipFn,
  });

  const controllers = createWorkspaceControllers({
    listUserWorkspacesFn: dependencies.listUserWorkspacesFn,
    selectWorkspaceFn: dependencies.selectWorkspaceFn,
  });

  router.get('/workspaces', authMiddleware, controllers.listWorkspacesController);

  router.get(
    '/workspaces/current',
    authMiddleware,
    workspaceAccessMiddleware,
    controllers.getCurrentWorkspaceController
  );

  router.post(
    '/workspaces/select',
    csrfMiddleware,
    authMiddleware,
    requireJsonContentType(),
    validateRequest(selectWorkspaceSchema, SELECT_WORKSPACE_VALIDATION_POLICY),
    controllers.selectWorkspaceController
  );

  return router;
}

const workspaceRoutes = createWorkspaceRouter();

export default workspaceRoutes;
