import {
  listUserWorkspaces as defaultListUserWorkspaces,
  selectWorkspace as defaultSelectWorkspace,
} from '../services/workspace.service.js';
import { BUSINESS_ERROR_CODES, BusinessError } from '../utils/businessError.js';

/**
 * Factory creating HTTP controllers for workspace discovery, selection, and validation.
 *
 * @param {Object} [dependencies]
 */
export function createWorkspaceControllers(dependencies = {}) {
  const listUserWorkspacesFn =
    dependencies.listUserWorkspacesFn || defaultListUserWorkspaces;
  const selectWorkspaceFn = dependencies.selectWorkspaceFn || defaultSelectWorkspace;

  async function listWorkspacesController(req, res, next) {
    try {
      const userId = req?.auth?.user?.id;
      if (typeof userId !== 'string' || userId.length === 0) {
        return next(
          new BusinessError(BUSINESS_ERROR_CODES.UNAUTHENTICATED, 'Authentication required.', 401)
        );
      }

      const workspaces = await listUserWorkspacesFn(userId);
      return res.status(200).json({
        success: true,
        data: {
          workspaces,
        },
      });
    } catch (err) {
      return next(err);
    }
  }

  async function selectWorkspaceController(req, res, next) {
    try {
      const userId = req?.auth?.user?.id;
      if (typeof userId !== 'string' || userId.length === 0) {
        return next(
          new BusinessError(BUSINESS_ERROR_CODES.UNAUTHENTICATED, 'Authentication required.', 401)
        );
      }

      const organizationId = req?.validatedBody?.organizationId;
      const resolved = await selectWorkspaceFn(userId, organizationId);

      return res.status(200).json({
        success: true,
        message: 'Workspace authorized.',
        data: {
          organization: resolved.organization,
          membership: resolved.membership,
        },
      });
    } catch (err) {
      return next(err);
    }
  }

  async function getCurrentWorkspaceController(req, res, next) {
    try {
      if (!req?.workspace?.organization || !req?.workspace?.membership) {
        return next(
          new BusinessError(
            BUSINESS_ERROR_CODES.FORBIDDEN,
            'Active membership in the selected workspace is required.',
            403
          )
        );
      }

      return res.status(200).json({
        success: true,
        data: {
          organization: req.workspace.organization,
          membership: req.workspace.membership,
        },
      });
    } catch (err) {
      return next(err);
    }
  }

  return {
    listWorkspacesController,
    selectWorkspaceController,
    getCurrentWorkspaceController,
  };
}

const defaultWorkspaceControllers = createWorkspaceControllers();

export const {
  listWorkspacesController,
  selectWorkspaceController,
  getCurrentWorkspaceController,
} = defaultWorkspaceControllers;
