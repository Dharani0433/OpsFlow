import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import CenteredAuthLayout from '../../layouts/CenteredAuthLayout';
import AuthCard from '../../components/auth/AuthCard';
import AuthStatus from '../../components/auth/AuthStatus';
import PasswordInput from '../../components/auth/PasswordInput';
import PasswordStrength from '../../components/auth/PasswordStrength';
import AuthButton from '../../components/auth/AuthButton';
import GoogleSignInButton from '../../components/auth/GoogleSignInButton';
import { useAuth } from '../../context/AuthContext';
import { authApi } from '../../services/apiClient';
import {
  validateLoginPassword,
  validateNewPassword,
  validatePasswordConfirmation,
} from '../../utils/authValidation';

const ACCOUNT_GOOGLE_MESSAGES = {
  linked: {
    type: 'success',
    title: 'Google Sign-In linked',
    message: 'You can now sign in with your linked Google account.',
  },
  reauth: {
    type: 'info',
    title: 'Identity confirmed',
    message: 'Recent Google verification confirmed. You can complete your account update now.',
  },
  reauth_required: {
    type: 'warning',
    title: 'Confirmation required',
    message: 'Please re-confirm your identity before modifying sign-in methods.',
  },
  email_mismatch: {
    type: 'error',
    title: 'Google email mismatch',
    message: 'Select the Google account matching your OpsFlow account email to link it.',
  },
  already_linked: {
    type: 'error',
    title: 'Google account already linked',
    message: 'That Google identity or OpsFlow account is already linked.',
  },
  session_mismatch: {
    type: 'error',
    title: 'Session mismatch',
    message: 'Your session changed during verification. Please try again.',
  },
  google_email_unverified: {
    type: 'error',
    title: 'Google email not verified',
    message: 'Your Google account email address must be verified before linking or reauthenticating.',
  },
  verification_failed: {
    type: 'error',
    title: 'Google verification failed',
    message: 'We could not verify your Google account. Please try again.',
  },
  account_mismatch: {
    type: 'error',
    title: 'Wrong Google account selected',
    message: 'Please choose the Google account currently linked to this OpsFlow profile.',
  },
};

/**
 * Authenticated Account Session Page (/account).
 * Displays /api/auth/me identity/session status, sign-in method management (v1.2.0), and sign-out controls.
 */
export default function AccountSession() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, session, logout } = useAuth();

  const [logoutError, setLogoutError] = useState(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const [methods, setMethods] = useState(null);
  const [methodsLoading, setMethodsLoading] = useState(true);
  const [methodNotice, setMethodNotice] = useState(null);

  const [showReauthPassword, setShowReauthPassword] = useState(false);
  const [reauthPasswordInput, setReauthPasswordInput] = useState('');
  const [reauthSubmitting, setReauthSubmitting] = useState(false);
  const [pendingActionAfterReauth, setPendingActionAfterReauth] = useState(null);

  const [showSetPassword, setShowSetPassword] = useState(() => searchParams.get('action') === 'set-password');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordErrors, setPasswordErrors] = useState({});
  const [savingPassword, setSavingPassword] = useState(false);
  const [unlinkingGoogle, setUnlinkingGoogle] = useState(false);

  const loadMethods = useCallback(async () => {
    setMethodsLoading(true);
    try {
      const res = await authApi.getAccountMethods();
      setMethods(res?.data || null);
    } catch {
      setMethods(null);
    } finally {
      setMethodsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMethods();
  }, [loadMethods]);

  useEffect(() => {
    const statusKey = searchParams.get('googleStatus');
    const errorKey = searchParams.get('googleError');
    const reauthKey = searchParams.get('reauth');

    const key = statusKey || errorKey || (reauthKey === 'google' ? 'reauth' : null);
    if (key && ACCOUNT_GOOGLE_MESSAGES[key]) {
      setMethodNotice(ACCOUNT_GOOGLE_MESSAGES[key]);
      const next = new URLSearchParams(searchParams);
      next.delete('googleStatus');
      next.delete('googleError');
      next.delete('reauth');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const handleLinkGoogleClick = () => {
    setMethodNotice(null);
    if (methods?.recentlyReauthenticated) {
      window.location.assign(authApi.getGoogleStartUrl({ intent: 'link_authenticated', redirect: '/account' }));
      return;
    }
    setPendingActionAfterReauth('link_google');
    setShowReauthPassword(true);
  };

  const handleUnlinkGoogleClick = async () => {
    setMethodNotice(null);
    if (!methods?.hasPassword) {
      setMethodNotice({
        type: 'warning',
        title: 'Password required first',
        message: 'Set an OpsFlow password before disconnecting Google Sign-In so you do not lose account access.',
      });
      return;
    }
    if (!methods?.recentlyReauthenticated) {
      setPendingActionAfterReauth('unlink_google');
      if (methods?.hasPassword) {
        setShowReauthPassword(true);
      }
      return;
    }

    setUnlinkingGoogle(true);
    try {
      await authApi.googleUnlink();
      setMethodNotice({
        type: 'success',
        title: 'Google Sign-In disconnected',
        message: 'Your Google account is no longer linked.',
      });
      await loadMethods();
    } catch (err) {
      if (err?.code === 'REAUTH_REQUIRED') {
        setPendingActionAfterReauth('unlink_google');
        setShowReauthPassword(true);
      } else {
        setMethodNotice({
          type: 'error',
          title: 'Unable to disconnect Google',
          message: err?.message || 'Unable to disconnect Google right now.',
        });
      }
    } finally {
      setUnlinkingGoogle(false);
    }
  };

  const handleReauthPasswordSubmit = async (e) => {
    e.preventDefault();
    const err = validateLoginPassword(reauthPasswordInput);
    if (err) {
      setMethodNotice({ type: 'error', title: 'Password required', message: err });
      return;
    }

    setReauthSubmitting(true);
    setMethodNotice(null);
    try {
      await authApi.reauthPassword(reauthPasswordInput);
      setReauthPasswordInput('');
      setShowReauthPassword(false);
      await loadMethods();

      if (pendingActionAfterReauth === 'link_google') {
        setPendingActionAfterReauth(null);
        window.location.assign(authApi.getGoogleStartUrl({ intent: 'link_authenticated', redirect: '/account' }));
        return;
      }
      if (pendingActionAfterReauth === 'unlink_google') {
        setPendingActionAfterReauth(null);
        await authApi.googleUnlink();
        setMethodNotice({
          type: 'success',
          title: 'Google Sign-In disconnected',
          message: 'Your Google account is no longer linked.',
        });
        await loadMethods();
      }
    } catch (apiErr) {
      setMethodNotice({
        type: 'error',
        title: 'Verification failed',
        message: apiErr?.message || 'Incorrect password.',
      });
    } finally {
      setReauthSubmitting(false);
    }
  };

  const handleSetInitialPasswordSubmit = async (e) => {
    e.preventDefault();
    const nextErrors = {};
    const pwErr = validateNewPassword(newPassword);
    if (pwErr) nextErrors.newPassword = pwErr;
    const confErr = validatePasswordConfirmation(newPassword, confirmPassword);
    if (confErr) nextErrors.confirmPassword = confErr;

    if (Object.keys(nextErrors).length > 0) {
      setPasswordErrors(nextErrors);
      return;
    }

    setPasswordErrors({});
    setSavingPassword(true);
    setMethodNotice(null);
    try {
      await authApi.setInitialPassword({ newPassword, confirmPassword });
      setNewPassword('');
      setConfirmPassword('');
      setShowSetPassword(false);
      setMethodNotice({
        type: 'success',
        title: 'OpsFlow password configured',
        message: 'You can now sign in using either your OpsFlow password or Google.',
      });
      await loadMethods();
    } catch (err) {
      if (err?.code === 'REAUTH_REQUIRED') {
        setMethodNotice({
          type: 'warning',
          title: 'Recent verification required',
          message: 'Please re-verify with Google first to configure your initial password.',
        });
      } else {
        setMethodNotice({
          type: 'error',
          title: 'Unable to set password',
          message: err?.message || 'Unable to set your initial password.',
        });
      }
    } finally {
      setSavingPassword(false);
    }
  };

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

          {methodNotice && (
            <AuthStatus
              type={methodNotice.type}
              title={methodNotice.title}
              message={methodNotice.message}
              onDismiss={() => setMethodNotice(null)}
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

          {!methodsLoading && methods && (
            <div className="rounded-xl bg-surface-container-low border border-outline-variant/40 p-4 flex flex-col gap-3 text-sm">
              <div className="font-semibold text-on-surface text-xs uppercase tracking-wider text-on-surface-variant">
                Sign-in methods
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="flex flex-col">
                  <span className="font-medium text-on-surface">OpsFlow Password</span>
                  <span className="text-xs text-on-surface-variant">
                    {methods.hasPassword ? 'Configured' : 'Not set (Google-only account)'}
                  </span>
                </div>
                {!methods.hasPassword && (
                  <button
                    type="button"
                    onClick={() => setShowSetPassword((prev) => !prev)}
                    className="text-xs font-semibold text-primary hover:underline"
                  >
                    {showSetPassword ? 'Cancel' : 'Set password'}
                  </button>
                )}
              </div>

              <div className="border-t border-outline-variant/30 pt-2.5 flex items-center justify-between gap-3">
                <div className="flex flex-col min-w-0">
                  <span className="font-medium text-on-surface">Google Sign-In</span>
                  <span className="text-xs text-on-surface-variant truncate">
                    {methods.google?.linked
                      ? `Linked (${methods.google.email})`
                      : methods.googleAuthEnabled
                        ? 'Not linked'
                        : 'Not configured on this server'}
                  </span>
                </div>
                {methods.google?.linked ? (
                  <button
                    type="button"
                    disabled={unlinkingGoogle || !methods.hasPassword}
                    title={
                      methods.hasPassword
                        ? 'Disconnect Google Sign-In'
                        : 'Set an OpsFlow password first'
                    }
                    onClick={handleUnlinkGoogleClick}
                    className="text-xs font-semibold text-error hover:underline disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                  >
                    {unlinkingGoogle ? 'Disconnecting...' : 'Disconnect'}
                  </button>
                ) : methods.googleAuthEnabled ? (
                  <button
                    type="button"
                    onClick={handleLinkGoogleClick}
                    className="text-xs font-semibold text-primary hover:underline shrink-0"
                  >
                    Link Google
                  </button>
                ) : null}
              </div>

              {showReauthPassword && (
                <form
                  onSubmit={handleReauthPasswordSubmit}
                  className="border-t border-outline-variant/30 pt-3 flex flex-col gap-3"
                  noValidate
                >
                  <PasswordInput
                    label="Confirm your password to continue"
                    id="account-reauth-password"
                    name="reauthPassword"
                    value={reauthPasswordInput}
                    onChange={(e) => setReauthPasswordInput(e.target.value)}
                    placeholder="Enter your current password"
                    autoComplete="current-password"
                    required
                    disabled={reauthSubmitting}
                  />
                  <div className="flex gap-2">
                    <AuthButton type="submit" loading={reauthSubmitting} icon="verified_user">
                      Confirm password
                    </AuthButton>
                    <button
                      type="button"
                      onClick={() => {
                        setShowReauthPassword(false);
                        setPendingActionAfterReauth(null);
                      }}
                      className="px-3 py-2 text-xs font-medium text-on-surface-variant hover:text-on-surface"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {showSetPassword && !methods.hasPassword && (
                <div className="border-t border-outline-variant/30 pt-3 flex flex-col gap-3">
                  {!methods.recentlyReauthenticated && methods.googleAuthEnabled ? (
                    <div className="flex flex-col gap-2">
                      <p className="text-xs text-on-surface-variant">
                        For your security, re-verify with Google before configuring your initial OpsFlow password.
                      </p>
                      <GoogleSignInButton
                        onClick={() =>
                          window.location.assign(
                            authApi.getGoogleStartUrl({
                              intent: 'reauth',
                              redirect: '/account?action=set-password',
                            })
                          )
                        }
                      >
                        Re-verify with Google
                      </GoogleSignInButton>
                    </div>
                  ) : (
                    <form onSubmit={handleSetInitialPasswordSubmit} className="flex flex-col gap-3" noValidate>
                      <div>
                        <PasswordInput
                          label="New OpsFlow password"
                          id="account-new-password"
                          name="newPassword"
                          value={newPassword}
                          onChange={(e) => {
                            setNewPassword(e.target.value);
                            if (passwordErrors.newPassword) {
                              setPasswordErrors((p) => ({ ...p, newPassword: null }));
                            }
                          }}
                          placeholder="Create a strong password (8+ chars)"
                          error={passwordErrors.newPassword}
                          autoComplete="new-password"
                          required
                          disabled={savingPassword}
                        />
                        <PasswordStrength password={newPassword} />
                      </div>
                      <PasswordInput
                        label="Confirm new password"
                        id="account-confirm-new-password"
                        name="confirmPassword"
                        value={confirmPassword}
                        onChange={(e) => {
                          setConfirmPassword(e.target.value);
                          if (passwordErrors.confirmPassword) {
                            setPasswordErrors((p) => ({ ...p, confirmPassword: null }));
                          }
                        }}
                        placeholder="Repeat your new password"
                        error={passwordErrors.confirmPassword}
                        autoComplete="new-password"
                        required
                        disabled={savingPassword}
                      />
                      <AuthButton type="submit" loading={savingPassword} icon="lock">
                        Save initial password
                      </AuthButton>
                    </form>
                  )}
                </div>
              )}
            </div>
          )}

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
