import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AppShell from '../../layouts/AppShell';
import { useWorkspace } from '../../context/WorkspaceContext';
import { authApi } from '../../services/apiClient';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  SectionCard,
} from '../../components/business/StatePanels';

function resolveEntityRoute(notification) {
  if (!notification?.entityType) return null;
  switch (notification.entityType) {
    case 'TASK':
      return notification.entityId ? `/tasks/${notification.entityId}` : '/tasks';
    case 'PROJECT':
      return notification.entityId ? `/projects/${notification.entityId}` : '/projects';
    case 'ISSUE':
      return '/issues';
    case 'INCIDENT':
      return '/incidents';
    default:
      return null;
  }
}

export default function NotificationsPage() {
  const { organizationId } = useWorkspace();

  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, totalPages: 0 });
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [markingId, setMarkingId] = useState(null);

  const notifyBadgeRefresh = () => {
    window.dispatchEvent(new Event('opsflow:notifications-updated'));
  };

  const loadNotifications = useCallback(
    async (page = 1) => {
      if (!organizationId) return;
      setLoading(true);
      setError(null);
      try {
        const res = await authApi.notifications.list(organizationId, {
          unreadOnly: unreadOnly ? 'true' : undefined,
          page,
          limit: 25,
        });
        setItems(res?.data?.items || []);
        setUnreadCount(Number(res?.data?.unreadCount ?? 0));
        setPagination(res?.data?.pagination || { page: 1, limit: 25, total: 0, totalPages: 0 });
      } catch (err) {
        setError(err?.message || 'Unable to load notifications.');
      } finally {
        setLoading(false);
      }
    },
    [organizationId, unreadOnly]
  );

  useEffect(() => {
    loadNotifications(1);
  }, [loadNotifications]);

  const handleMarkRead = async (notificationId) => {
    setMarkingId(notificationId);
    try {
      await authApi.notifications.markRead(organizationId, notificationId);
      notifyBadgeRefresh();
      const targetPage =
        unreadOnly && items.length <= 1 && pagination.page > 1
          ? pagination.page - 1
          : pagination.page;
      await loadNotifications(targetPage);
    } catch (err) {
      setError(err?.message || 'Unable to mark notification as read.');
    } finally {
      setMarkingId(null);
    }
  };

  const handleMarkAllRead = async () => {
    setMarkingAll(true);
    try {
      await authApi.notifications.markAllRead(organizationId);
      notifyBadgeRefresh();
      await loadNotifications(1);
    } catch (err) {
      setError(err?.message || 'Unable to mark notifications as read.');
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <AppShell breadcrumbs={[{ label: 'Notifications' }]}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Notifications</h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Personal alerts for task assignments, issues, incidents, and workspace updates ({unreadCount} unread).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setUnreadOnly(false)}
                className={`px-3 py-1.5 rounded-md transition-colors ${
                  !unreadOnly ? 'bg-[#4F46E5] text-white' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setUnreadOnly(true)}
                className={`px-3 py-1.5 rounded-md transition-colors ${
                  unreadOnly ? 'bg-[#4F46E5] text-white' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                Unread ({unreadCount})
              </button>
            </div>
            <button
              type="button"
              disabled={unreadCount === 0 || markingAll}
              onClick={handleMarkAllRead}
              className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 disabled:opacity-40"
            >
              {markingAll ? 'Updating...' : 'Mark All Read'}
            </button>
          </div>
        </div>

        <SectionCard title="Inbox" subtitle="Only persisted notifications addressed to your workspace membership appear here">
          {loading ? (
            <LoadingState message="Loading notifications..." />
          ) : error ? (
            <ErrorState message={error} onRetry={() => loadNotifications(pagination.page)} />
          ) : items.length === 0 ? (
            <EmptyState
              icon="notifications_off"
              title={unreadOnly ? 'You are all caught up' : 'No notifications yet'}
              description={
                unreadOnly
                  ? 'All notifications in this workspace have been marked as read.'
                  : 'Events like task assignments, issues, incidents, and role updates will appear here.'
              }
            />
          ) : (
            <ul className="divide-y divide-slate-100">
              {items.map((item) => {
                const isUnread = !item.readAt;
                const route = resolveEntityRoute(item);
                return (
                  <li
                    key={item.id}
                    className={`py-3.5 px-3 rounded-lg transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      isUnread ? 'bg-indigo-50/50' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        {isUnread && (
                          <span
                            className="w-2 h-2 rounded-full bg-[#4F46E5] shrink-0"
                            title="Unread"
                          />
                        )}
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          {item.type.replaceAll('_', ' ')}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {new Date(item.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-slate-900 mt-1">{item.title}</p>
                      <p className="text-sm text-slate-600 mt-0.5">{item.message}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {route && (
                        <Link
                          to={route}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Open
                        </Link>
                      )}
                      {isUnread ? (
                        <button
                          type="button"
                          disabled={markingId === item.id}
                          onClick={() => handleMarkRead(item.id)}
                          className="px-3 py-1.5 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-60"
                        >
                          {markingId === item.id ? 'Saving...' : 'Mark Read'}
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400 px-2">Read</span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {pagination.totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between text-xs text-slate-600">
              <span>
                Page {pagination.page} of {pagination.totalPages}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => loadNotifications(pagination.page - 1)}
                  className="px-2.5 py-1 rounded border border-slate-300 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => loadNotifications(pagination.page + 1)}
                  className="px-2.5 py-1 rounded border border-slate-300 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </SectionCard>
      </div>
    </AppShell>
  );
}
