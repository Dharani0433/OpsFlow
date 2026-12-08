import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import CenteredAuthLayout from '../../layouts/CenteredAuthLayout';
import AuthCard from '../../components/auth/AuthCard';
import AuthStatus from '../../components/auth/AuthStatus';
import { useAuth } from '../../context/AuthContext';

/**
 * Authenticated Account Session Page (/account).
 * Displays only /api/auth/me identity/session status and sign-out controls;
 * workspace selection and authorization belong to /select-workspace (Developer B).
 */
export default function AccountSession() {
  const navigate = useNavigate();
  const { user, session, logout } = useAuth();
  const [logoutError, setLogoutError] = useState(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const handleSignOut = async () => {
    setLogoutError(null);
    setIsLoggingOut(true);
    try {
      await logout();
      navigate('/login', {
        replace: true,
        state: { notice: 'You have been signed out safely.' },
      });
    } catch (err) {
      setLogoutError(err?.message || 'Unable to sign out cleanly. Please try again.');
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <CenteredAuthLayout
      headerAction="signout"
      onHeaderActionClick={handleSignOut}
    >
      <AuthCard
        icon="verified_user"
        iconBg="bg-primary-fixed/40"
        iconColor="text-primary"
        title={`Signed in as ${user?.fullName || 'OpsFlow user'}`}
        subtitle="Your verified session is active. Select a workspace next to continue."
      >
        <div className="w-full flex flex-col gap-4">
          {logoutError && (
            <AuthStatus
              type="error"
              title="Sign out failed"
              message={logoutError}
              onDismiss={() => setLogoutError(null)}
            />
          )}

          <div className="rounded-xl bg-surface-container-low border border-outline-variant/40 p-4 flex flex-col gap-2.5 text-sm">
            <div className="flex items-center justify-between gap-4">
              <span className="text-on-surface-variant">Account</span>
              <span className="font-medium text-on-surface">{user?.email || 'Authenticated user'}</span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-on-surface-variant">Email status</span>
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                <span className="material-symbols-outlined text-base">check_circle</span>
                Verified
              </span>
            </div>
            {session?.expiresAt && (
              <div className="flex items-center justify-between gap-4">
                <span className="text-on-surface-variant">Session expires</span>
                <span className="font-medium text-on-surface">
                  {new Date(session.expiresAt).toLocaleString()}
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <Link
              to="/select-workspace"
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-primary text-on-primary px-4 py-2.5 text-sm font-semibold hover:bg-primary/90 transition-colors"
            >
              <span className="material-symbols-outlined text-lg">workspaces</span>
              Continue to Workspaces
            </Link>

            <button
              type="button"
              onClick={handleSignOut}
              disabled={isLoggingOut}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest text-on-surface px-4 py-2.5 text-sm font-semibold hover:bg-surface-container-low transition-colors disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-lg">logout</span>
              {isLoggingOut ? 'Signing out...' : 'Sign out'}
            </button>
          </div>
        </div>
      </AuthCard>
    </CenteredAuthLayout>
  );
}
