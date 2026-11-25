import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import CenteredAuthLayout from '../../layouts/CenteredAuthLayout';
import AuthCard from '../../components/auth/AuthCard';
import WorkspaceCard from '../../components/auth/WorkspaceCard';
import AuthStatus from '../../components/auth/AuthStatus';
import Icon from '../../components/common/Icon';
import { filterWorkspaces } from '../../utils/authValidation';

/**
 * Development Sample Workspaces Fixture Data
 *
 * For visual inspection and interaction testing only.
 * Must NOT be treated as real authenticated memberships or authorization.
 */
const SAMPLE_WORKSPACES = [
  {
    id: 'ws_acme',
    name: 'Acme Technologies',
    role: 'Developer',
    avatarColor: 'bg-primary text-on-primary',
  },
  {
    id: 'ws_nova',
    name: 'Nova Solutions',
    role: 'Team Lead',
    avatarColor: 'bg-[#6366f1] text-white',
  },
  {
    id: 'ws_sync',
    name: 'Sync Labs',
    role: 'Project Manager',
    avatarColor: 'bg-[#1e293b] text-white',
  },
];

/**
 * OpsFlow Choose Your Workspace Page
 * Route: /select-workspace
 * Reference: select-workspace.png
 *
 * Requirements:
 * - CenteredAuthLayout with official Logo on left and Sign Out action on right
 * - Organization/Workspaces icon in card header
 * - Authenticated user identity pill (e.g. "Signed in as alex@company.com")
 * - Case-insensitive workspace search input with clear button
 * - Reusable WorkspaceCard list supporting accessible keyboard interaction
 * - Zero search results state with quick "Clear search" action
 * - Create a new workspace button with informational modal/notice
 * - Missing workspace support guidance
 * - Multi-tenant security: does NOT navigate to fake dashboards or forge JWT sessions
 * - Strict omission of hardcoded subdomains, Enterprise SSO claims, and fake encryption claims
 */
export default function SelectWorkspace() {
  const navigate = useNavigate();
  const location = useLocation();

  // Retrieve authenticated email from previous routing state, or use fallback
  const userEmail = location.state?.email || 'alex@company.com';

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedWorkspace, setSelectedWorkspace] = useState(null);
  const [infoNotice, setInfoNotice] = useState(null);
  const [showSignoutModal, setShowSignoutModal] = useState(false);
  const cancelButtonRef = useRef(null);

  // Focus management and Escape key handling for accessible dialog
  useEffect(() => {
    if (!showSignoutModal) return;

    // Auto-focus cancel button on open
    cancelButtonRef.current?.focus();

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setShowSignoutModal(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showSignoutModal]);

  // Filter workspaces by search query
  const filteredWorkspaces = filterWorkspaces(SAMPLE_WORKSPACES, searchQuery);

  const handleSelectWorkspace = (workspace) => {
    setSelectedWorkspace(workspace.id);
    setInfoNotice({
      type: 'info',
      title: `Workspace preview: ${workspace.name}`,
      message: `Role: ${workspace.role}. Workspace access and session authorization are not available in this preview.`,
    });
  };

  const handleCreateWorkspace = () => {
    setInfoNotice({
      type: 'info',
      title: 'Workspace creation unavailable',
      message:
        'Creating an additional organization from an existing account is not available in this preview.',
    });
  };

  const handleSignOutClick = () => {
    setShowSignoutModal(true);
  };

  const confirmSignOut = () => {
    setShowSignoutModal(false);
    navigate('/login', {
      replace: true,
      state: { notice: 'You have been signed out from the prototype preview.' },
    });
  };

  return (
    <CenteredAuthLayout
      headerAction="signout"
      onHeaderActionClick={handleSignOutClick}
    >
      <AuthCard
        icon="workspaces"
        iconBg="bg-primary-fixed/40"
        iconColor="text-primary"
        title="Choose your workspace"
        subtitle="Select the organization you want to work in."
      >
        <div className="w-full flex flex-col gap-4">
          {/* User Identity Pill */}
          <div className="flex items-center justify-center">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-surface-container-high/80 border border-outline-variant/40 text-xs font-medium text-on-surface">
              <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
              <span>Signed in as <strong className="font-semibold">{userEmail}</strong></span>
            </div>
          </div>

          {/* Prototype Preview Banner */}
          <AuthStatus
            type="info"
            title="Prototype preview"
            message="These organization cards represent sample data for evaluation. Workspace authorization is not connected."
          />

          {/* Interactive Feedback Notice */}
          {infoNotice && (
            <div className="w-full">
              <AuthStatus
                type={infoNotice.type}
                title={infoNotice.title}
                message={infoNotice.message}
              />
            </div>
          )}

          {/* Search Workspaces Input */}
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

          {/* Workspaces List or Empty State */}
          <div className="flex flex-col gap-2.5 w-full">
            {filteredWorkspaces.length > 0 ? (
              filteredWorkspaces.map((ws) => (
                <WorkspaceCard
                  key={ws.id}
                  name={ws.name}
                  role={ws.role}
                  avatarColor={ws.avatarColor}
                  selected={selectedWorkspace === ws.id}
                  onClick={() => handleSelectWorkspace(ws)}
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

          {/* Create New Workspace Action */}
          <div className="pt-1">
            <button
              type="button"
              onClick={handleCreateWorkspace}
              className="w-full py-3 px-4 rounded-xl bg-surface-container-high/60 hover:bg-surface-container-high border border-outline-variant/60 hover:border-primary text-on-surface font-semibold text-sm transition-all flex items-center justify-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer shadow-sm"
            >
              <Icon name="add" size={18} className="text-primary" />
              <span>Create a new workspace</span>
            </button>
          </div>

          {/* Missing Workspace Helper Text */}
          <div className="text-center pt-1">
            <p className="text-xs text-on-surface-variant">
              Missing a workspace?{' '}
              <a
                href="#"
                onClick={(e) => {
                  e.preventDefault();
                  setInfoNotice({
                    type: 'info',
                    title: 'Workspace Support',
                    message:
                      'Contact your company or organization administrator to request access or verify that an invitation was sent to your email address.',
                  });
                }}
                className="text-primary hover:underline font-semibold focus:outline-none focus-visible:ring-1 focus-visible:ring-primary rounded"
              >
                Contact your organization administrator
              </a>
              .
            </p>
          </div>
        </div>
      </AuthCard>

      {/* Simulated Sign Out Confirmation Modal */}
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
              <h3 id="signout-modal-title" className="font-headline-sm text-base font-bold text-on-surface">
                Sign out of OpsFlow?
              </h3>
              <p id="signout-modal-desc" className="font-body-md text-xs text-on-surface-variant mt-1.5 leading-relaxed">
                You will be returned to the Sign In screen. Server session termination is not applicable in this preview.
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
