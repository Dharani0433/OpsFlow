import { prisma as defaultPrisma } from '../config/database.js';
import { BUSINESS_ERROR_CODES, BusinessError } from '../utils/businessError.js';
import { assertValidUuid } from './authorization.service.js';

const DEFAULT_PAGE_LIMIT = 25;
const MAX_PAGE_LIMIT = 50;

function parsePagination(query = {}) {
  const rawPage = Number.parseInt(query.page, 10);
  const rawLimit = Number.parseInt(query.limit, 10);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.min(rawPage, 10_000) : 1;
  const limit =
    Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, MAX_PAGE_LIMIT) : DEFAULT_PAGE_LIMIT;
  return { page, limit, skip: (page - 1) * limit };
}

export function createNotificationService(dependencies = {}) {
  const prisma = dependencies.prisma || defaultPrisma;
  const nowFn = dependencies.nowFn || (() => new Date());

  /**
   * Lists persisted notifications strictly belonging to the caller's membership
   * inside the active workspace organization.
   */
  async function listNotifications(workspace, query = {}) {
    const organizationId = workspace.organizationId;
    const recipientMembershipId = workspace.membership.id;
    const { page, limit, skip } = parsePagination(query);
    const unreadOnly = query.unreadOnly === 'true' || query.unreadOnly === true;

    const where = {
      organizationId,
      recipientMembershipId,
      ...(unreadOnly ? { readAt: null } : {}),
    };

    const [total, unreadCount, items] = await Promise.all([
      prisma.notification.count({ where }),
      prisma.notification.count({
        where: { organizationId, recipientMembershipId, readAt: null },
      }),
      prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
        select: {
          id: true,
          organizationId: true,
          recipientMembershipId: true,
          type: true,
          title: true,
          message: true,
          entityType: true,
          entityId: true,
          readAt: true,
          createdAt: true,
        },
      }),
    ]);

    return {
      items,
      unreadCount,
      pagination: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  /**
   * Returns unread notification count strictly scoped to recipient + tenant.
   */
  async function getUnreadCount(workspace) {
    const unreadCount = await prisma.notification.count({
      where: {
        organizationId: workspace.organizationId,
        recipientMembershipId: workspace.membership.id,
        readAt: null,
      },
    });
    return { unreadCount };
  }

  /**
   * Marks a single notification as read if and only if it belongs to the caller's
   * membership in the active workspace. Returns 404 for foreign or cross-tenant IDs.
   */
  async function markNotificationAsRead(workspace, notificationId) {
    assertValidUuid(notificationId, 'Notification ID');
    const organizationId = workspace.organizationId;
    const recipientMembershipId = workspace.membership.id;

    const existing = await prisma.notification.findFirst({
      where: {
        id: notificationId,
        organizationId,
        recipientMembershipId,
      },
      select: {
        id: true,
        readAt: true,
      },
    });

    if (!existing) {
      throw new BusinessError(BUSINESS_ERROR_CODES.NOT_FOUND, 'Notification not found.', 404);
    }

    const now = nowFn();
    if (!existing.readAt) {
      await prisma.notification.updateMany({
        where: {
          id: existing.id,
          organizationId,
          recipientMembershipId,
          readAt: null,
        },
        data: {
          readAt: now,
        },
      });
    }

    const updated = await prisma.notification.findFirst({
      where: {
        id: existing.id,
        organizationId,
        recipientMembershipId,
      },
      select: {
        id: true,
        type: true,
        title: true,
        message: true,
        entityType: true,
        entityId: true,
        readAt: true,
        createdAt: true,
      },
    });

    return updated;
  }

  /**
   * Marks all unread notifications for the caller in the active workspace as read.
   */
  async function markAllNotificationsAsRead(workspace) {
    const now = nowFn();
    const res = await prisma.notification.updateMany({
      where: {
        organizationId: workspace.organizationId,
        recipientMembershipId: workspace.membership.id,
        readAt: null,
      },
      data: {
        readAt: now,
      },
    });

    return { markedCount: res.count };
  }

  return {
    listNotifications,
    getUnreadCount,
    markNotificationAsRead,
    markAllNotificationsAsRead,
  };
}

const defaultNotificationService = createNotificationService();

export const {
  listNotifications,
  getUnreadCount,
  markNotificationAsRead,
  markAllNotificationsAsRead,
} = defaultNotificationService;
