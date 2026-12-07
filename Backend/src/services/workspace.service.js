import { MembershipRole, MembershipStatus } from '@prisma/client';
import { prisma as defaultPrisma } from '../config/database.js';
import { BUSINESS_ERROR_CODES, BusinessError } from '../utils/businessError.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_ROLES = new Set(Object.values(MembershipRole));

function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

/**
 * Factory creating OpsFlow workspace membership authorization, listing, and selection services.
 * Derives organization, membership, and role strictly from PostgreSQL records.
 *
 * @param {Object} [dependencies]
 * @param {import('@prisma/client').PrismaClient} [dependencies.prisma]
 */
export function createWorkspaceService(dependencies = {}) {
  const prisma = dependencies.prisma || defaultPrisma;

  /**
   * Production resolver matching `Backend/src/contracts/workspaceAuth.contract.js`:
   *   resolveMembershipFn({ userId, organizationId, req })
   *     => Promise<{ organization: { id, name, slug }, membership: { id, userId, organizationId, role, status } } | null>
   *
   * Fails closed (returns `null`) on invalid identifiers, missing membership,
   * non-ACTIVE membership, or unrecognized roles. Propagates DB errors so
   * `requireWorkspaceAccess` denies access cleanly.
   *
   * @param {{ userId: string, organizationId: string, req?: Object }} params
   */
  async function resolveWorkspaceMembership({ userId, organizationId } = {}) {
    if (!isValidUuid(userId) || !isValidUuid(organizationId)) {
      return null;
    }

    const record = await prisma.membership.findUnique({
      where: {
        userId_organizationId: {
          userId,
          organizationId,
        },
      },
      select: {
        id: true,
        userId: true,
        organizationId: true,
        role: true,
        status: true,
        organization: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
      },
    });

    if (
      !record ||
      record.status !== MembershipStatus.ACTIVE ||
      !VALID_ROLES.has(record.role) ||
      record.userId !== userId ||
      record.organizationId !== organizationId ||
      !record.organization ||
      record.organization.id !== organizationId
    ) {
      return null;
    }

    return {
      organization: {
        id: record.organization.id,
        name: record.organization.name,
        slug: record.organization.slug,
      },
      membership: {
        id: record.id,
        userId: record.userId,
        organizationId: record.organizationId,
        role: record.role,
        status: record.status,
      },
    };
  }

  /**
   * Lists all active workspaces belonging to the authenticated user.
   * Handles zero, one, and multiple workspace memberships safely.
   *
   * @param {string} userId
   */
  async function listUserWorkspaces(userId) {
    if (!isValidUuid(userId)) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.UNAUTHENTICATED,
        'Authentication required.',
        401
      );
    }

    const rows = await prisma.membership.findMany({
      where: {
        userId,
        status: MembershipStatus.ACTIVE,
      },
      orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        userId: true,
        organizationId: true,
        role: true,
        status: true,
        joinedAt: true,
        organization: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
      },
    });

    return rows
      .filter((row) => row.organization && VALID_ROLES.has(row.role))
      .map((row) => ({
        organization: {
          id: row.organization.id,
          name: row.organization.name,
          slug: row.organization.slug,
        },
        membership: {
          id: row.id,
          userId: row.userId,
          organizationId: row.organizationId,
          role: row.role,
          status: row.status,
          joinedAt: row.joinedAt,
        },
      }));
  }

  /**
   * Validates and authorizes workspace selection for the authenticated user.
   * Rejects non-UUID organization IDs (400) and missing/inactive memberships (403).
   *
   * @param {string} userId
   * @param {string} organizationId
   */
  async function selectWorkspace(userId, organizationId) {
    if (!isValidUuid(userId)) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.UNAUTHENTICATED,
        'Authentication required.',
        401
      );
    }

    if (!isValidUuid(organizationId)) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.VALIDATION_ERROR,
        'Organization identifier must be a valid UUID.',
        400
      );
    }

    const resolved = await resolveWorkspaceMembership({ userId, organizationId });
    if (!resolved) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.FORBIDDEN,
        'Active membership in the selected workspace is required.',
        403
      );
    }

    return resolved;
  }

  return {
    resolveWorkspaceMembership,
    listUserWorkspaces,
    selectWorkspace,
  };
}

const defaultWorkspaceService = createWorkspaceService();

export const {
  resolveWorkspaceMembership,
  listUserWorkspaces,
  selectWorkspace,
} = defaultWorkspaceService;
