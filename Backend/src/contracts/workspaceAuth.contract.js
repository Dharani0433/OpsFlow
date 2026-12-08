import { MembershipRole, MembershipStatus } from '@prisma/client';
import { BUSINESS_ERROR_CODES, BusinessError } from '../utils/businessError.js';

/**
 * ============================================================================
 * OpsFlow Workspace Authorization Dependency-Injection Contract
 * ============================================================================
 *
 * Developer B owns the final shared workspace authorization implementation.
 * Business routes depend ONLY on this explicit resolver contract:
 *
 *   resolveMembershipFn({ userId, organizationId, req })
 *     => Promise<{
 *          organization: { id, name, slug },
 *          membership: { id, userId, organizationId, role, status }
 *        } | null>
 *
 * Fail-closed invariant:
 * Until Developer B connects the real workspace membership resolver via
 * `setWorkspaceMembershipResolver(fn)` (or a test double is injected via DI),
 * production business routes fail closed with HTTP 503
 * `WORKSPACE_AUTH_NOT_CONFIGURED`.
 */

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_ROLES = new Set(Object.values(MembershipRole));

let activeWorkspaceMembershipResolver = null;

/**
 * Registers Developer B's real workspace membership resolver at application wiring time.
 *
 * @param {(ctx: { userId: string, organizationId: string, req: Object }) => Promise<Object | null>} fn
 */
export function setWorkspaceMembershipResolver(fn) {
  if (fn !== null && typeof fn !== 'function') {
    throw new TypeError('Workspace membership resolver must be a function or null');
  }
  activeWorkspaceMembershipResolver = fn;
}

export function getWorkspaceMembershipResolver() {
  return activeWorkspaceMembershipResolver;
}

/**
 * Default fail-closed resolver used when Developer B's shared workspace
 * authorization provider has not yet been connected.
 */
export async function defaultFailClosedMembershipResolver() {
  throw new BusinessError(
    BUSINESS_ERROR_CODES.WORKSPACE_AUTH_NOT_CONFIGURED,
    'Workspace authorization service is not connected.',
    503
  );
}

/**
 * Extracts target organization UUID from `X-Organization-Id` header or `:organizationId` route param.
 * Never reads or trusts any client-supplied role field.
 */
export function extractOrganizationId(req) {
  const headerVal = typeof req?.get === 'function' ? req.get('x-organization-id') : undefined;
  const paramVal = req?.params?.organizationId;
  const candidate =
    typeof paramVal === 'string' && paramVal.trim().length > 0
      ? paramVal.trim()
      : typeof headerVal === 'string'
        ? headerVal.trim()
        : '';

  if (!UUID_REGEX.test(candidate)) {
    return null;
  }
  return candidate;
}

/**
 * Middleware factory enforcing active workspace membership through the injected
 * Developer B resolver contract (failing closed by default).
 *
 * Attaches sanitized `req.workspace = { organizationId, organization, membership }`.
 *
 * @param {Object} [dependencies]
 * @param {Function} [dependencies.resolveMembershipFn]
 */
export function createRequireWorkspaceAccessMiddleware(dependencies = {}) {
  return async function requireWorkspaceAccess(req, _res, next) {
    try {
      const userId = req?.auth?.user?.id;
      if (typeof userId !== 'string' || !UUID_REGEX.test(userId)) {
        return next(
          new BusinessError(BUSINESS_ERROR_CODES.UNAUTHENTICATED, 'Authentication required.', 401)
        );
      }

      const resolver =
        dependencies.resolveMembershipFn ||
        activeWorkspaceMembershipResolver ||
        defaultFailClosedMembershipResolver;

      // Fail closed immediately if no real resolver has been connected yet
      if (resolver === defaultFailClosedMembershipResolver) {
        await resolver();
      }

      const organizationId = extractOrganizationId(req);
      if (!organizationId) {
        return next(
          new BusinessError(
            BUSINESS_ERROR_CODES.FORBIDDEN,
            'Valid workspace context (X-Organization-Id) is required.',
            403
          )
        );
      }

      const resolved = await resolver({ userId, organizationId, req });
      const membership = resolved?.membership;
      const organization = resolved?.organization;

      if (
        !membership ||
        typeof membership !== 'object' ||
        typeof membership.id !== 'string' ||
        membership.userId !== userId ||
        membership.organizationId !== organizationId ||
        membership.status !== MembershipStatus.ACTIVE ||
        !VALID_ROLES.has(membership.role)
      ) {
        return next(
          new BusinessError(
            BUSINESS_ERROR_CODES.FORBIDDEN,
            'Active membership in the selected workspace is required.',
            403
          )
        );
      }

      req.workspace = {
        organizationId,
        organization: organization
          ? {
              id: organization.id,
              name: organization.name,
              slug: organization.slug,
            }
          : { id: organizationId },
        membership: {
          id: membership.id,
          userId: membership.userId,
          organizationId: membership.organizationId,
          role: membership.role,
          status: membership.status,
        },
      };

      return next();
    } catch (err) {
      if (err instanceof BusinessError) {
        return next(err);
      }
      return next(
        new BusinessError(
          BUSINESS_ERROR_CODES.FORBIDDEN,
          'Unable to verify workspace authorization.',
          403
        )
      );
    }
  };
}

export const requireWorkspaceAccess = createRequireWorkspaceAccessMiddleware();

/**
 * Role guard helper verifying `req.workspace.membership.role` against allowed org roles.
 *
 * @param {...string} allowedRoles
 */
export function requireOrganizationRole(...allowedRoles) {
  const roleSet = new Set(allowedRoles);
  return function organizationRoleGuard(req, _res, next) {
    const role = req?.workspace?.membership?.role;
    if (!role || !roleSet.has(role)) {
      return next(
        new BusinessError(
          BUSINESS_ERROR_CODES.FORBIDDEN,
          'You do not have permission to perform this action in this workspace.',
          403
        )
      );
    }
    return next();
  };
}
