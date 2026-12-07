import { MembershipRole } from '@prisma/client';
import { prisma as defaultPrisma } from '../config/database.js';
import { BUSINESS_ERROR_CODES, BusinessError } from '../utils/businessError.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function assertValidUuid(value, label = 'Resource identifier') {
  if (typeof value !== 'string' || !UUID_REGEX.test(value)) {
    throw new BusinessError(
      BUSINESS_ERROR_CODES.VALIDATION_ERROR,
      `${label} must be a valid UUID.`,
      400
    );
  }
}

/**
 * Resolves tenant-scoped Project and enforces project-level authorization
 * based strictly on verified `req.workspace.membership`:
 * - OWNER: authorized for every project in their organization (read + manage).
 * - PROJECT_MANAGER / TEAM_LEAD / DEVELOPER: must hold a ProjectMembership row in that project.
 *
 * Returns `{ project, projectMembership, effectiveRole, canManageProject, canManageTasks }`
 * or throws sanitized 404/403 without leaking cross-tenant resource existence.
 *
 * @param {Object} prisma
 * @param {{ organizationId: string, membership: { id: string, role: string } }} workspace
 * @param {string} projectId
 * @param {Object} [options]
 * @param {string[]} [options.requireOrgRoles]
 * @param {boolean} [options.requireProjectManage]
 * @param {boolean} [options.requireTaskManage]
 */
export async function authorizeProjectAccess(
  prisma = defaultPrisma,
  workspace,
  projectId,
  options = {}
) {
  assertValidUuid(projectId, 'Project ID');

  const organizationId = workspace?.organizationId;
  const orgMembership = workspace?.membership;
  if (!organizationId || !orgMembership?.id || !orgMembership?.role) {
    throw new BusinessError(
      BUSINESS_ERROR_CODES.FORBIDDEN,
      'Active workspace membership is required.',
      403
    );
  }

  // Always scope by BOTH id and organizationId to prevent cross-tenant ID probing
  const project = await prisma.project.findFirst({
    where: {
      id: projectId,
      organizationId,
    },
    select: {
      id: true,
      organizationId: true,
      name: true,
      code: true,
      description: true,
      status: true,
      startDate: true,
      dueDate: true,
      completedAt: true,
      archivedAt: true,
      createdByMembershipId: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  if (!project) {
    throw new BusinessError(BUSINESS_ERROR_CODES.NOT_FOUND, 'Project not found.', 404);
  }

  const projectMembership = await prisma.projectMembership.findUnique({
    where: {
      projectId_membershipId: {
        projectId: project.id,
        membershipId: orgMembership.id,
      },
    },
    select: {
      id: true,
      role: true,
      assignedAt: true,
    },
  });

  const isOrgOwner = orgMembership.role === MembershipRole.OWNER;
  if (!isOrgOwner && !projectMembership) {
    throw new BusinessError(
      BUSINESS_ERROR_CODES.FORBIDDEN,
      'You do not have access to this project.',
      403
    );
  }

  // Never trust client role; effective role uses org OWNER privilege or verified org+project roles
  const effectiveRole = isOrgOwner ? MembershipRole.OWNER : orgMembership.role;

  const canManageProject =
    isOrgOwner ||
    (orgMembership.role === MembershipRole.PROJECT_MANAGER &&
      projectMembership?.role === MembershipRole.PROJECT_MANAGER);

  const canManageTasks =
    canManageProject ||
    (orgMembership.role === MembershipRole.TEAM_LEAD &&
      (projectMembership?.role === MembershipRole.TEAM_LEAD ||
        projectMembership?.role === MembershipRole.PROJECT_MANAGER));

  if (options.requireProjectManage && !canManageProject) {
    throw new BusinessError(
      BUSINESS_ERROR_CODES.FORBIDDEN,
      'Only an Organization Owner or assigned Project Manager can manage this project.',
      403
    );
  }

  if (options.requireTaskManage && !canManageTasks) {
    throw new BusinessError(
      BUSINESS_ERROR_CODES.FORBIDDEN,
      'You do not have permission to manage tasks or assignments on this project.',
      403
    );
  }

  if (Array.isArray(options.requireOrgRoles) && !options.requireOrgRoles.includes(orgMembership.role)) {
    throw new BusinessError(
      BUSINESS_ERROR_CODES.FORBIDDEN,
      'Your role is not permitted to perform this operation.',
      403
    );
  }

  return {
    project,
    projectMembership,
    effectiveRole,
    canManageProject,
    canManageTasks,
  };
}
