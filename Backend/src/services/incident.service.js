import {
  ActivityEntityType,
  IncidentStatus,
  MembershipRole,
  MembershipStatus,
  NotificationType,
  Priority,
  ProjectStatus,
} from '@prisma/client';
import { prisma as defaultPrisma } from '../config/database.js';
import { BUSINESS_ERROR_CODES, BusinessError } from '../utils/businessError.js';
import { assertValidUuid, authorizeProjectAccess } from './authorization.service.js';

const DEFAULT_PAGE_LIMIT = 25;
const MAX_PAGE_LIMIT = 50;

const ALLOWED_INCIDENT_TRANSITIONS = Object.freeze({
  [IncidentStatus.OPEN]: new Set([
    IncidentStatus.INVESTIGATING,
    IncidentStatus.MITIGATED,
    IncidentStatus.RESOLVED,
  ]),
  [IncidentStatus.INVESTIGATING]: new Set([
    IncidentStatus.OPEN,
    IncidentStatus.MITIGATED,
    IncidentStatus.RESOLVED,
  ]),
  [IncidentStatus.MITIGATED]: new Set([
    IncidentStatus.INVESTIGATING,
    IncidentStatus.RESOLVED,
  ]),
  [IncidentStatus.RESOLVED]: new Set([
    IncidentStatus.OPEN,
    IncidentStatus.INVESTIGATING,
  ]),
});

const INCIDENT_MEMBER_SELECT = {
  id: true,
  role: true,
  user: { select: { id: true, fullName: true, email: true } },
};

function parsePagination(query = {}) {
  const rawPage = Number.parseInt(query.page, 10);
  const rawLimit = Number.parseInt(query.limit, 10);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.min(rawPage, 10_000) : 1;
  const limit =
    Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, MAX_PAGE_LIMIT) : DEFAULT_PAGE_LIMIT;
  return { page, limit, skip: (page - 1) * limit };
}

function formatMember(m) {
  if (!m) return null;
  return {
    membershipId: m.id,
    role: m.role,
    fullName: m.user.fullName,
    email: m.user.email,
  };
}

function formatIncident(inc) {
  return {
    id: inc.id,
    organizationId: inc.organizationId,
    projectId: inc.projectId,
    project: inc.project
      ? { id: inc.project.id, name: inc.project.name, code: inc.project.code }
      : null,
    title: inc.title,
    description: inc.description,
    status: inc.status,
    priority: inc.priority,
    mitigatedAt: inc.mitigatedAt,
    resolvedAt: inc.resolvedAt,
    createdAt: inc.createdAt,
    updatedAt: inc.updatedAt,
    reporter: formatMember(inc.reporterMembership),
    commander: formatMember(inc.commanderMembership),
  };
}

export function createIncidentService(dependencies = {}) {
  const prisma = dependencies.prisma || defaultPrisma;
  const nowFn = dependencies.nowFn || (() => new Date());

  async function validateCommander(tx, organizationId, projectId, commanderMembershipId) {
    if (!commanderMembershipId) return null;
    assertValidUuid(commanderMembershipId, 'Commander ID');

    const member = await tx.membership.findFirst({
      where: {
        id: commanderMembershipId,
        organizationId,
        status: MembershipStatus.ACTIVE,
      },
      select: {
        id: true,
        role: true,
        user: { select: { id: true, fullName: true, email: true } },
      },
    });

    if (!member) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.FORBIDDEN,
        'Incident commander must be an active member of the organization.',
        403
      );
    }

    if (projectId) {
      const projectMember = await tx.projectMembership.findUnique({
        where: {
          projectId_membershipId: {
            projectId,
            membershipId: member.id,
          },
        },
        select: { id: true },
      });

      if (!projectMember) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.FORBIDDEN,
          'Incident commander must be an active member of the selected project.',
          403
        );
      }
    }

    return member;
  }

  async function authorizeIncidentRead(workspace, incident, db = prisma) {
    const orgMembership = workspace.membership;
    if (incident.projectId) {
      const projectAuth = await authorizeProjectAccess(db, workspace, incident.projectId);
      return projectAuth;
    }

    if (orgMembership.role === MembershipRole.OWNER) {
      return null;
    }

    if (
      orgMembership.role !== MembershipRole.PROJECT_MANAGER &&
      incident.reporterMembershipId !== orgMembership.id &&
      incident.commanderMembershipId !== orgMembership.id
    ) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.FORBIDDEN,
        'You do not have access to this incident.',
        403
      );
    }

    return null;
  }

  /**
   * Lists incidents scoped strictly to the caller's tenant and authorized projects.
   */
  async function listIncidents(workspace, query = {}) {
    const organizationId = workspace.organizationId;
    const orgMembership = workspace.membership;
    const { page, limit, skip } = parsePagination(query);

    const projectFilter =
      typeof query.projectId === 'string' && query.projectId.trim().length > 0
        ? query.projectId.trim()
        : null;
    if (projectFilter) {
      await authorizeProjectAccess(prisma, workspace, projectFilter);
    }

    const statusFilter =
      typeof query.status === 'string' && Object.values(IncidentStatus).includes(query.status)
        ? query.status
        : null;
    const priorityFilter =
      typeof query.priority === 'string' && Object.values(Priority).includes(query.priority)
        ? query.priority
        : null;
    const search =
      typeof query.search === 'string' ? query.search.replace(/\0/g, '').trim() : '';

    const accessScope =
      orgMembership.role === MembershipRole.OWNER
        ? {}
        : {
            OR: [
              { project: { members: { some: { membershipId: orgMembership.id } } } },
              ...(orgMembership.role === MembershipRole.PROJECT_MANAGER
                ? [{ projectId: null }]
                : []),
              { AND: [{ projectId: null }, { reporterMembershipId: orgMembership.id }] },
              { AND: [{ projectId: null }, { commanderMembershipId: orgMembership.id }] },
            ],
          };

    const where = {
      organizationId,
      ...(projectFilter ? { projectId: projectFilter } : {}),
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(priorityFilter ? { priority: priorityFilter } : {}),
      ...(search.length > 0 ? { title: { contains: search, mode: 'insensitive' } } : {}),
      ...accessScope,
    };

    const [total, incidents] = await Promise.all([
      prisma.incident.count({ where }),
      prisma.incident.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: limit,
        select: {
          id: true,
          organizationId: true,
          projectId: true,
          title: true,
          description: true,
          status: true,
          priority: true,
          mitigatedAt: true,
          resolvedAt: true,
          createdAt: true,
          updatedAt: true,
          project: { select: { id: true, name: true, code: true } },
          reporterMembership: { select: INCIDENT_MEMBER_SELECT },
          commanderMembership: { select: INCIDENT_MEMBER_SELECT },
        },
      }),
    ]);

    return {
      items: incidents.map(formatIncident),
      pagination: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  /**
   * Retrieves details for a single incident after verifying tenant & project access.
   */
  async function getIncidentDetails(workspace, incidentId) {
    assertValidUuid(incidentId, 'Incident ID');

    const incident = await prisma.incident.findFirst({
      where: {
        id: incidentId,
        organizationId: workspace.organizationId,
      },
      select: {
        id: true,
        organizationId: true,
        projectId: true,
        reporterMembershipId: true,
        commanderMembershipId: true,
        title: true,
        description: true,
        status: true,
        priority: true,
        mitigatedAt: true,
        resolvedAt: true,
        createdAt: true,
        updatedAt: true,
        project: { select: { id: true, name: true, code: true } },
        reporterMembership: { select: INCIDENT_MEMBER_SELECT },
        commanderMembership: { select: INCIDENT_MEMBER_SELECT },
      },
    });

    if (!incident) {
      throw new BusinessError(BUSINESS_ERROR_CODES.NOT_FOUND, 'Incident not found.', 404);
    }

    await authorizeIncidentRead(workspace, incident);
    return formatIncident(incident);
  }

  /**
   * Creates an incident inside the authorized workspace (and optional authorized project),
   * recording ActivityLog and Incident Commander Notification atomically.
   */
  async function createIncident(workspace, input) {
    if (input.projectId) {
      const auth = await authorizeProjectAccess(prisma, workspace, input.projectId);
      if (auth.project.status === ProjectStatus.ARCHIVED) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.INVALID_STATE_TRANSITION,
          'Incidents cannot be declared on an archived project.',
          409
        );
      }
    }

    if (
      input.commanderMembershipId &&
      workspace.membership.role === MembershipRole.DEVELOPER
    ) {
      throw new BusinessError(
        BUSINESS_ERROR_CODES.FORBIDDEN,
        'Developers cannot assign incident commanders.',
        403
      );
    }

    const now = nowFn();
    const created = await prisma.$transaction(async (tx) => {
      const commander = await validateCommander(
        tx,
        workspace.organizationId,
        input.projectId ?? null,
        input.commanderMembershipId ?? null
      );

      const incident = await tx.incident.create({
        data: {
          organizationId: workspace.organizationId,
          projectId: input.projectId ?? null,
          title: input.title,
          description: input.description ?? null,
          status: IncidentStatus.OPEN,
          priority: input.priority || Priority.HIGH,
          reporterMembershipId: workspace.membership.id,
          commanderMembershipId: commander ? commander.id : null,
        },
        select: {
          id: true,
          organizationId: true,
          projectId: true,
          title: true,
          description: true,
          status: true,
          priority: true,
          mitigatedAt: true,
          resolvedAt: true,
          createdAt: true,
          updatedAt: true,
          project: { select: { id: true, name: true, code: true } },
          reporterMembership: { select: INCIDENT_MEMBER_SELECT },
          commanderMembership: { select: INCIDENT_MEMBER_SELECT },
        },
      });

      await tx.activityLog.create({
        data: {
          organizationId: workspace.organizationId,
          projectId: incident.projectId,
          actorMembershipId: workspace.membership.id,
          entityType: ActivityEntityType.INCIDENT,
          entityId: incident.id,
          action: 'INCIDENT_CREATED',
          summary: `Declared incident "${incident.title}" (${incident.priority})`,
          metadata: { priority: incident.priority, status: incident.status },
          createdAt: now,
        },
      });

      if (commander && commander.id !== workspace.membership.id) {
        await tx.notification.create({
          data: {
            organizationId: workspace.organizationId,
            recipientMembershipId: commander.id,
            type: NotificationType.INCIDENT_ASSIGNED,
            title: 'Incident commander assignment',
            message: `You were assigned commander for incident "${incident.title}" (${incident.priority})`,
            entityType: ActivityEntityType.INCIDENT,
            entityId: incident.id,
            createdAt: now,
          },
        });
      }

      return incident;
    });

    return formatIncident(created);
  }

  /**
   * Updates an incident's details, severity/priority, commander, or status.
   */
  async function updateIncident(workspace, incidentId, input) {
    assertValidUuid(incidentId, 'Incident ID');

    const now = nowFn();
    const updated = await prisma.$transaction(async (tx) => {
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`SELECT "id" FROM "incidents" WHERE "id" = ${incidentId}::uuid AND "organization_id" = ${workspace.organizationId}::uuid FOR UPDATE`;
      }

      const existing = await tx.incident.findFirst({
        where: {
          id: incidentId,
          organizationId: workspace.organizationId,
        },
        select: {
          id: true,
          organizationId: true,
          projectId: true,
          reporterMembershipId: true,
          commanderMembershipId: true,
          title: true,
          status: true,
          priority: true,
          mitigatedAt: true,
          resolvedAt: true,
        },
      });

      if (!existing) {
        throw new BusinessError(BUSINESS_ERROR_CODES.NOT_FOUND, 'Incident not found.', 404);
      }

      const projectAuth = await authorizeIncidentRead(workspace, existing, tx);
      if (projectAuth?.project?.status === ProjectStatus.ARCHIVED) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.INVALID_STATE_TRANSITION,
          'Incidents belonging to an archived project cannot be modified.',
          409
        );
      }

      const role = workspace.membership.role;
      const isCommander = existing.commanderMembershipId === workspace.membership.id;
      const isProjectManagerOrLead = projectAuth
        ? role === MembershipRole.OWNER || projectAuth.canManageTasks
        : role === MembershipRole.OWNER ||
          role === MembershipRole.PROJECT_MANAGER ||
          role === MembershipRole.TEAM_LEAD;
      const canManageIncident = isProjectManagerOrLead || isCommander;

      if (!canManageIncident) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.FORBIDDEN,
          'Only an Incident Commander, Team Lead, Project Manager, or Owner can update incidents.',
          403
        );
      }

      if (input.commanderMembershipId !== undefined && !isProjectManagerOrLead) {
        throw new BusinessError(
          BUSINESS_ERROR_CODES.FORBIDDEN,
          'Developers cannot reassign incident commanders.',
          403
        );
      }

      const nextStatus = input.status ?? existing.status;
      if (input.status !== undefined && input.status !== existing.status) {
        const allowed = ALLOWED_INCIDENT_TRANSITIONS[existing.status];
        if (!allowed || !allowed.has(input.status)) {
          throw new BusinessError(
            BUSINESS_ERROR_CODES.INVALID_STATE_TRANSITION,
            `Cannot transition incident from ${existing.status} to ${input.status}.`,
            409
          );
        }
      }

      let nextMitigatedAt = existing.mitigatedAt;
      let nextResolvedAt = existing.resolvedAt;

      if (nextStatus === IncidentStatus.MITIGATED) {
        nextMitigatedAt = existing.mitigatedAt || now;
        nextResolvedAt = null;
      } else if (nextStatus === IncidentStatus.RESOLVED) {
        nextMitigatedAt = existing.mitigatedAt || now;
        nextResolvedAt = existing.resolvedAt || now;
      } else {
        nextMitigatedAt = null;
        nextResolvedAt = null;
      }

      let nextCommanderId = existing.commanderMembershipId;
      let commanderRecord = null;
      if (input.commanderMembershipId !== undefined) {
        commanderRecord = await validateCommander(
          tx,
          workspace.organizationId,
          existing.projectId,
          input.commanderMembershipId
        );
        nextCommanderId = commanderRecord ? commanderRecord.id : null;
      }

      const row = await tx.incident.update({
        where: { id: existing.id },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.commanderMembershipId !== undefined
            ? { commanderMembershipId: nextCommanderId }
            : {}),
          status: nextStatus,
          mitigatedAt: nextMitigatedAt,
          resolvedAt: nextResolvedAt,
        },
        select: {
          id: true,
          organizationId: true,
          projectId: true,
          title: true,
          description: true,
          status: true,
          priority: true,
          mitigatedAt: true,
          resolvedAt: true,
          createdAt: true,
          updatedAt: true,
          project: { select: { id: true, name: true, code: true } },
          reporterMembership: { select: INCIDENT_MEMBER_SELECT },
          commanderMembership: { select: INCIDENT_MEMBER_SELECT },
        },
      });

      await tx.activityLog.create({
        data: {
          organizationId: workspace.organizationId,
          projectId: row.projectId,
          actorMembershipId: workspace.membership.id,
          entityType: ActivityEntityType.INCIDENT,
          entityId: row.id,
          action:
            nextStatus !== existing.status
              ? 'INCIDENT_STATUS_UPDATED'
              : 'INCIDENT_UPDATED',
          summary: `Updated incident "${row.title}" (${row.status})`,
          metadata: { fromStatus: existing.status, toStatus: row.status },
          createdAt: now,
        },
      });

      if (
        commanderRecord &&
        commanderRecord.id !== existing.commanderMembershipId &&
        commanderRecord.id !== workspace.membership.id
      ) {
        await tx.notification.create({
          data: {
            organizationId: workspace.organizationId,
            recipientMembershipId: commanderRecord.id,
            type: NotificationType.INCIDENT_ASSIGNED,
            title: 'Incident commander assignment',
            message: `You were assigned commander for incident "${row.title}" (${row.priority})`,
            entityType: ActivityEntityType.INCIDENT,
            entityId: row.id,
            createdAt: now,
          },
        });
      }

      return row;
    });

    return formatIncident(updated);
  }

  return {
    listIncidents,
    getIncidentDetails,
    createIncident,
    updateIncident,
  };
}

const defaultIncidentService = createIncidentService();

export const { listIncidents, getIncidentDetails, createIncident, updateIncident } =
  defaultIncidentService;
