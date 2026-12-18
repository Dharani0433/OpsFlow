import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import CenteredAuthLayout from '../../layouts/CenteredAuthLayout';
import AuthCard from '../../components/auth/AuthCard';
import WorkspaceCard from '../../components/auth/WorkspaceCard';
import AuthStatus from '../../components/auth/AuthStatus';
import Icon from '../../components/common/Icon';
import { useAuth } from '../../context/AuthContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import { authApi } from '../../services/apiClient';
import { filterWorkspaces, validateSafeRedirect } from '../../utils/authValidation';

const AVATAR_COLORS = [
  'bg-primary text-on-primary',
  'bg-[#6366f1] text-white',
  'bg-[#1e293b] text-white',
  'bg-emerald-700 text-white',
];

/**
 * OpsFlow Choose Your Workspace Page
 * Route: /select-workspace
 */
export default function SelectWorkspace() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { user, isAuthenticated, isLoading: authLoading, logout, clearAuth } = useAuth();
  const { organizationId: activeOrgId, setWorkspaceAuth, clearWorkspace } = useWorkspace();

  const safeRedirect = validateSafeRedirect(searchParams.get('redirect'), '/dashboard');
  const autoSelect = searchParams.get('auto') === '1';

  const [workspaces, setWorkspaces] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectingOrgId, setSelectingOrgId] = useState(null);
  const [error, setError] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSignoutModal, setShowSignoutModal] = useState(false);
  const cancelButtonRef = useRef(null);

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      const target = `${location.pathname}${location.search || ''}`;
      navigate(`/login?redirect=${encodeURIComponent(target)}`, { replace: true });
    }
  }, [authLoading, isAuthenticated, location.pathname, location.search, navigate]);

  const loadWorkspaces = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    setError(null);
    try {
      const res = await authApi.workspaces.list();
      const list = Array.isArray(res?.data?.workspaces) ? res.data.workspaces : [];
      if (autoSelect && list.length === 1 && list[0]?.organization?.id) {
        try {
          const selectRes = await authApi.workspaces.select(list[0].organization.id);
          if (selectRes?.data?.organization && selectRes?.data?.membership) {
            setWorkspaceAuth(selectRes.data);
            navigate(safeRedirect, { replace: true });
            return;
          }
        } catch {
          // Fall back to workspace selection list if auto-selection fails
        }
      }
      setWorkspaces(list);
    } catch (err) {
      if (err?.status === 401) {
        clearWorkspace();
        clearAuth();
        navigate('/login', { replace: true });
        return;
      }
      setError(err?.message || 'Unable to load your workspaces.');
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, autoSelect, safeRedirect, setWorkspaceAuth, clearWorkspace, clearAuth, navigate]);

  useEffect(() => {
    if (!authLoading && isAuthenticated) {
      loadWorkspaces();
    }
  }, [authLoading, isAuthenticated, loadWorkspaces]);

  useEffect(() => {
    if (!showSignoutModal) return;
    cancelButtonRef.current?.focus();

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setShowSignoutModal(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showSignoutModal]);

  const handleSelectWorkspace = async (entry) => {
    const orgId = entry?.organization?.id;
    if (!orgId || selectingOrgId) return;

    setSelectingOrgId(orgId);
    setError(null);
    try {
      const res = await authApi.workspaces.select(orgId);
      const authorized = res?.data;
      setWorkspaceAuth(authorized);
      navigate(safeRedirect, { replace: true });
    } catch (err) {
      if (err?.status === 401) {
        clearWorkspace();
        clearAuth();
        navigate('/login', { replace: true });
        return;
      }
      setError(err?.message || 'You do not have active access to this workspace.');
    } finally {
      setSelectingOrgId(null);
    }
  };

  const confirmSignOut = async () => {
    setShowSignoutModal(false);
    try {
      await logout();
    } finally {
      clearWorkspace();
      navigate('/login', {
        replace: true,
        state: { notice: 'You have been signed out safely.' },
      });
    }
  };

  const searchableList = workspaces.map((entry, idx) => ({
    id: entry.organization.id,
    name: entry.organization.name,
    slug: entry.organization.slug,
    role: entry.membership.role.replace(/_/g, ' '),
    avatarColor: AVATAR_COLORS[idx % AVATAR_COLORS.length],
    raw: entry,
  }));

  const filteredWorkspaces = filterWorkspaces(searchableList, searchQuery);

  return (
    <CenteredAuthLayout
      headerAction="signout"
      onHeaderActionClick={() => setShowSignoutModal(true)}
    >
      <AuthCard
        icon="workspaces"
        iconBg="bg-primary-fixed/40"
        iconColor="text-primary"
        title="Choose your workspace"
        subtitle="Select the organization you want to work in."
      >
        <div className="w-full flex flex-col gap-4">
          <div className="flex items-center justify-center">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-surface-container-high/80 border border-outline-variant/40 text-xs font-medium text-on-surface">
              <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
              <span>
                Signed in as{' '}
                <strong className="font-semibold">{user?.email || 'Authenticated user'}</strong>
              </span>
            </div>
          </div>

          {error && (
            <AuthStatus
              type="error"
              title="Workspace authorization error"
              message={error}
              onDismiss={() => setError(null)}
            />
          )}

          {loading || authLoading ? (
            <div className="w-full py-10 flex flex-col items-center justify-center gap-2 text-sm text-on-surface-variant">
              <span className="w-6 h-6 rounded-full border-2 border-primary border-t-transparent animate-spin" />
              <span>Loading your authorized workspaces...</span>
            </div>
          ) : workspaces.length === 0 ? (
            <div className="w-full py-8 px-4 rounded-xl bg-surface-container-lowest border border-dashed border-outline-variant text-center flex flex-col items-center gap-3">
              <div className="w-11 h-11 rounded-full bg-surface-container-high flex items-center justify-center text-outline">
                <Icon name="domain_disabled" size={22} />
              </div>
              <div className="text-sm font-semibold text-on-surface">
                No active workspaces found
              </div>
              <p className="text-xs text-on-surface-variant max-w-xs leading-relaxed">
                Your account does not currently belong to any active organization. Ask your
                organization administrator for an invitation or sign in with another account.
              </p>
              <Link
                to="/account"
                className="mt-1 text-xs font-semibold text-primary hover:underline"
              >
                View account session
              </Link>
            </div>
          ) : (
            <>
              {workspaces.length > 1 && (
                <div className="relative w-full">
                  <label htmlFor="workspace-search" className="sr-only">
                    Search workspaces
                  </label>
                  <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-outline pointer-events-none flex items-center">
                    <Icon name="search" size={18} />
                  </div>
                  <input
                    id="workspace-search"
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search workspaces..."
                    className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-surface-container-high/60 border border-outline-variant/50 text-on-surface text-sm placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-outline hover:text-on-surface rounded-full transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                      aria-label="Clear search input"
                    >
                      <Icon name="close" size={16} />
                    </button>
                  )}
                </div>
              )}

              <div className="flex flex-col gap-2.5 w-full">
                {filteredWorkspaces.length > 0 ? (
                  filteredWorkspaces.map((ws) => (
                    <WorkspaceCard
                      key={ws.id}
                      name={ws.name}
                      slug={ws.slug}
                      role={ws.role}
                      avatarColor={ws.avatarColor}
                      selected={activeOrgId === ws.id || selectingOrgId === ws.id}
                      disabled={Boolean(selectingOrgId && selectingOrgId !== ws.id)}
                      onClick={() => handleSelectWorkspace(ws.raw)}
                    />
                  ))
                ) : (
                  <div className="w-full py-8 px-4 rounded-xl bg-surface-container-lowest border border-dashed border-outline-variant text-center flex flex-col items-center gap-2">
                    <div className="w-10 h-10 rounded-full bg-surface-container-high flex items-center justify-center text-outline">
                      <Icon name="search" size={20} />
                    </div>
                    <div className="text-sm font-semibold text-on-surface">
                      No workspaces found
                    </div>
                    <p className="text-xs text-on-surface-variant max-w-xs">
                      No organization matching &ldquo;{searchQuery}&rdquo; was found.
                    </p>
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="mt-1 text-xs text-primary font-semibold hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded p-1"
                    >
                      Clear search
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          <div className="text-center pt-1">
            <Link
              to="/account"
              className="text-xs text-on-surface-variant hover:text-primary font-medium"
            >
              Manage account session
            </Link>
          </div>
        </div>
      </AuthCard>

      {showSignoutModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="signout-modal-title"
          aria-describedby="signout-modal-desc"
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
        >
          <div className="bg-surface rounded-2xl max-w-sm w-full p-6 shadow-xl border border-outline-variant flex flex-col gap-4 text-center">
            <div className="w-12 h-12 rounded-full bg-error-container/40 text-error mx-auto flex items-center justify-center">
              <Icon name="logout" size={24} />
            </div>
            <div>
              <h3
                id="signout-modal-title"
                className="font-headline-sm text-base font-bold text-on-surface"
              >
                Sign out of OpsFlow?
              </h3>
              <p
                id="signout-modal-desc"
                className="font-body-md text-xs text-on-surface-variant mt-1.5 leading-relaxed"
              >
                Your active server session will be terminated and you will return to Sign In.
              </p>
            </div>
            <div className="flex items-center gap-2 pt-2">
              <button
                ref={cancelButtonRef}
                type="button"
                onClick={() => setShowSignoutModal(false)}
                className="flex-1 py-2 px-3 rounded-xl border border-outline-variant hover:bg-surface-container-high text-on-surface text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmSignOut}
                className="flex-1 py-2 px-3 rounded-xl bg-error hover:bg-error/90 text-on-error text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-error cursor-pointer shadow-sm"
              >
                Sign out
              </button>
            </div>
          </div>
        </div>
      )}
    </CenteredAuthLayout>
  );
}
