import React, { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useWorkspace } from '../context/WorkspaceContext';
import { authApi } from '../services/apiClient';
import { RoleBadge } from '../components/business/StatusBadges';

export default function AppShell({ breadcrumbs = [], children }) {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { organizationId, organization, role, visibleNavItems, clearWorkspace } = useWorkspace();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  const loadUnreadCount = useCallback(async () => {
    if (!organizationId) {
      setUnreadCount(0);
      return;
    }
    try {
      const res = await authApi.notifications.unreadCount(organizationId);
      const count = Number(res?.data?.unreadCount ?? 0);
      setUnreadCount(Number.isFinite(count) ? count : 0);
    } catch {
      // Ignore transient badge errors; notifications page surfaces full state.
    }
  }, [organizationId]);

  useEffect(() => {
    loadUnreadCount();
    const handleRefresh = () => loadUnreadCount();
    window.addEventListener('opsflow:notifications-updated', handleRefresh);
    return () => {
      window.removeEventListener('opsflow:notifications-updated', handleRefresh);
    };
  }, [loadUnreadCount]);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      clearWorkspace();
      navigate('/login', {
        replace: true,
        state: { notice: 'You have been signed out safely.' },
      });
    } catch {
      clearWorkspace();
      navigate('/login', { replace: true });
    } finally {
      setLoggingOut(false);
    }
  };

  const renderNavLinks = (onItemClick) => (
    <nav className="flex flex-col gap-1 px-3 py-4" aria-label="Workspace navigation">
      {visibleNavItems.map((item) => (
        <NavLink
          key={item.key}
          to={item.to}
          onClick={onItemClick}
          className={({ isActive }) =>
            `flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
              isActive
                ? 'bg-[#4F46E5] text-white shadow-sm'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`
          }
        >
          <span className="flex items-center gap-3">
            <span className="material-symbols-outlined text-[20px]">{item.icon}</span>
            <span>{item.label}</span>
          </span>
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Sidebar (#111827 Dark Navy) */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#111827] text-white border-r border-slate-800">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-slate-800">
          <div className="w-8 h-8 rounded-lg bg-[#4F46E5] flex items-center justify-center font-bold text-white text-sm">
            OF
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold tracking-tight text-white">OpsFlow</p>
            <p className="text-[11px] text-slate-400 truncate">
              {organization?.name || 'Workspace'}
            </p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">{renderNavLinks()}</div>

        <div className="p-4 border-t border-slate-800 flex flex-col gap-2">
          <Link
            to="/select-workspace"
            className="flex items-center gap-2 text-xs text-slate-300 hover:text-white px-2 py-1.5 rounded hover:bg-slate-800 transition-colors"
          >
            <span className="material-symbols-outlined text-base">swap_horiz</span>
            <span>Switch Workspace</span>
          </Link>
        </div>
      </aside>

      {/* Mobile Slide-Over Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-[#111827] text-white flex flex-col z-10">
            <div className="h-16 px-4 flex items-center justify-between border-b border-slate-800">
              <span className="font-bold text-white">OpsFlow</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded text-slate-300 hover:bg-slate-800"
                aria-label="Close navigation menu"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              {renderNavLinks(() => setMobileMenuOpen(false))}
            </div>
            <div className="p-4 border-t border-slate-800 flex flex-col gap-2">
              <Link
                to="/select-workspace"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <span className="material-symbols-outlined text-[18px]">swap_horiz</span>
                <span>Switch Workspace</span>
              </Link>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Open navigation menu"
            >
              <span className="material-symbols-outlined">menu</span>
            </button>

            <nav className="flex items-center gap-1.5 text-sm text-slate-500 min-w-0 truncate" aria-label="Breadcrumb">
              <span className="font-semibold text-slate-800 truncate">
                {organization?.name || 'Workspace'}
              </span>
              {breadcrumbs.map((crumb, idx) => (
                <React.Fragment key={`${crumb.label}-${idx}`}>
                  <span className="text-slate-400">/</span>
                  {crumb.to ? (
                    <Link to={crumb.to} className="hover:text-[#4F46E5] truncate">
                      {crumb.label}
                    </Link>
                  ) : (
                    <span className="text-slate-900 font-medium truncate">{crumb.label}</span>
                  )}
                </React.Fragment>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {role && <RoleBadge role={role} />}

            <Link
              to="/notifications"
              className="relative p-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors"
              title="Notifications"
              aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
            >
              <span className="material-symbols-outlined text-[20px]">notifications</span>
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center leading-none">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </Link>

            <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-slate-200">
              <div className="text-right">
                <p className="text-xs font-semibold text-slate-900 leading-tight">
                  {user?.fullName || 'Authenticated User'}
                </p>
                <p className="text-[11px] text-slate-500 leading-tight">{user?.email}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-base">logout</span>
              <span className="hidden sm:inline">{loggingOut ? 'Signing out...' : 'Sign out'}</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
