import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import SplitAuthLayout from '../../layouts/SplitAuthLayout';
import AuthInput from '../../components/auth/AuthInput';
import PasswordInput from '../../components/auth/PasswordInput';
import AuthButton from '../../components/auth/AuthButton';
import GoogleSignInButton from '../../components/auth/GoogleSignInButton';
import AuthStatus from '../../components/auth/AuthStatus';
import { useAuth } from '../../context/AuthContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import { authApi } from '../../services/apiClient';
import {
  validateEmail,
  validateLoginPassword,
  validateSafeRedirect,
} from '../../utils/authValidation';

const GOOGLE_LOGIN_ERROR_MESSAGES = {
  cancelled: 'Google sign-in was cancelled before completion.',
  challenge_invalid: 'Your Google sign-in session expired. Please try again.',
  verification_failed: 'We could not verify your Google sign-in. Please try again.',
  google_email_unverified: 'Your Google account email address is not verified.',
  email_not_verified: 'Please verify your OpsFlow work email before signing in.',
  invite_invalid: 'This workspace invitation link is invalid or has expired.',
  invite_email_mismatch: 'The selected Google account does not match the invited email address.',
  already_member: 'You are already a member of that workspace.',
  server_error: 'Unable to complete Google sign-in right now. Please try again.',
};

/**
 * OpsFlow Login Page
 * Route: /login
 */
export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { login, refreshAuth, isAuthenticated } = useAuth();
  const { setWorkspaceAuth } = useWorkspace();
  const submittingRef = useRef(false);

  const rawRedirectParam = searchParams.get('redirect');
  const hasExplicitRedirect = Boolean(rawRedirectParam);
  const safeRedirect = validateSafeRedirect(rawRedirectParam, '/select-workspace');
  const googleActionParam = searchParams.get('googleAction');
  const googleErrorParam = searchParams.get('googleError');

  const [email, setEmail] = useState(location.state?.email || '');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [googleAuthEnabled, setGoogleAuthEnabled] = useState(false);
  const [googleRedirecting, setGoogleRedirecting] = useState(false);
  const [pendingGoogleLink, setPendingGoogleLink] = useState(null);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [statusMessage, setStatusMessage] = useState(() =>
    location.state?.notice
      ? {
          type: 'info',
          title: 'Signed out',
          message: location.state.notice,
        }
      : null
  );

  useEffect(() => {
    if (isAuthenticated && !submittingRef.current) {
      navigate(safeRedirect, { replace: true });
    }
  }, [isAuthenticated, navigate, safeRedirect]);

  useEffect(() => {
    let active = true;
    authApi
      .getGoogleAuthStatus?.()
      .then((res) => {
        if (active) {
          setGoogleAuthEnabled(Boolean(res?.data?.googleAuthEnabled));
        }
      })
      .catch(() => {
        if (active) setGoogleAuthEnabled(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (googleErrorParam) {
      setStatusMessage({
        type: googleErrorParam === 'email_not_verified' ? 'warning' : 'error',
        title:
          googleErrorParam === 'email_not_verified'
            ? 'Verify your work email'
            : 'Google sign-in unavailable',
        message:
          GOOGLE_LOGIN_ERROR_MESSAGES[googleErrorParam] ||
          'Unable to complete Google sign-in right now.',
      });
      if (googleErrorParam === 'email_not_verified') {
        setNeedsVerification(true);
      }
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('googleError');
      setSearchParams(nextParams, { replace: true });
    }
  }, [googleErrorParam, searchParams, setSearchParams]);

  useEffect(() => {
    if (googleActionParam !== 'link') return;
    let active = true;
    authApi
      .googlePending?.()
      .then((res) => {
        if (!active) return;
        if (res?.data?.action === 'link') {
          setPendingGoogleLink(res.data);
          setStatusMessage({
            type: 'info',
            title: 'Confirm your OpsFlow password',
            message: `An existing OpsFlow account uses ${res.data.email}. Enter your password once to link Google Sign-In.`,
          });
        }
      })
      .catch((err) => {
        if (!active) return;
        setStatusMessage({
          type: 'warning',
          title: 'Linking session expired',
          message: err?.message || 'Please start Google sign-in again.',
        });
      });
    return () => {
      active = false;
    };
  }, [googleActionParam]);

  const finishAuthenticatedNavigation = async () => {
    if (hasExplicitRedirect && safeRedirect !== '/login') {
      navigate(safeRedirect, { replace: true });
      return;
    }

    try {
      const wsRes = await authApi.workspaces.list();
      const workspaces = Array.isArray(wsRes?.data?.workspaces) ? wsRes.data.workspaces : [];
      if (workspaces.length === 1 && workspaces[0]?.organization?.id) {
        const selectRes = await authApi.workspaces.select(workspaces[0].organization.id);
        if (selectRes?.data?.organization && selectRes?.data?.membership) {
          setWorkspaceAuth(selectRes.data);
          navigate('/dashboard', { replace: true });
          return;
        }
      }
    } catch {
      // Fall through cleanly
    }

    navigate('/select-workspace', { replace: true });
  };

  const handleGoogleLogin = () => {
    if (!googleAuthEnabled || googleRedirecting || loading) return;
    setGoogleRedirecting(true);
    window.location.assign(
      authApi.getGoogleStartUrl({
        intent: 'login',
        redirect: safeRedirect,
        rememberMe,
      })
    );
  };

  const handleGoogleLinkSubmit = async (e) => {
    e.preventDefault();
    setStatusMessage(null);
    const passwordError = validateLoginPassword(password);
    if (passwordError) {
      setErrors({ password: passwordError });
      return;
    }

    setErrors({});
    setLoading(true);
    submittingRef.current = true;
    try {
      const res = await authApi.googleLink({ password, rememberMe });
      setPassword('');
      if (res?.data?.requiresEmailVerification) {
        setPendingGoogleLink(null);
        navigate('/verify-email', {
          replace: true,
          state: {
            email: res.data.email || pendingGoogleLink?.email,
            justRegistered: false,
            notice:
              'Google account linked. Please complete OpsFlow email verification because Google is not authoritative for third-party email ownership.',
          },
        });
        return;
      }

      setPendingGoogleLink(null);
      await refreshAuth();
      await finishAuthenticatedNavigation();
    } catch (err) {
      setStatusMessage({
        type: err?.status === 429 ? 'warning' : 'error',
        title: 'Unable to link Google account',
        message: err?.message || 'Incorrect password. Please try again.',
      });
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  const handleCancelGoogleLink = async () => {
    try {
      await authApi.googleCancelPending?.();
    } catch {
      // Ignore cleanup errors
    }
    setPendingGoogleLink(null);
    setPassword('');
    setErrors({});
    setStatusMessage(null);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('googleAction');
    setSearchParams(nextParams, { replace: true });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setStatusMessage(null);
    setNeedsVerification(false);

    // Validate fields
    const emailError = validateEmail(email);
    const passwordError = validateLoginPassword(password);

    const validationErrors = {};
    if (emailError) validationErrors.email = emailError;
    if (passwordError) validationErrors.password = passwordError;

    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    setErrors({});
    setLoading(true);
    submittingRef.current = true;

    try {
      await login({
        email: email.trim(),
        password,
        rememberMe,
      });

      if (hasExplicitRedirect && safeRedirect !== '/login') {
        navigate(safeRedirect, { replace: true });
        return;
      }

      try {
        const wsRes = await authApi.workspaces.list();
        const workspaces = Array.isArray(wsRes?.data?.workspaces) ? wsRes.data.workspaces : [];
        if (workspaces.length === 1 && workspaces[0]?.organization?.id) {
          const selectRes = await authApi.workspaces.select(workspaces[0].organization.id);
          if (selectRes?.data?.organization && selectRes?.data?.membership) {
            setWorkspaceAuth(selectRes.data);
            navigate('/dashboard', { replace: true });
            return;
          }
        }
      } catch {
        // Fall through to workspace selection screen cleanly if discovery fails
      }

      navigate('/select-workspace', { replace: true });
    } catch (err) {
      if (err?.code === 'EMAIL_NOT_VERIFIED') {
        setNeedsVerification(true);
        setStatusMessage({
          type: 'warning',
          title: 'Verify your work email',
          message: err.message || 'Please verify your email address before signing in.',
        });
      } else if (err?.code === 'RATE_LIMIT_EXCEEDED' || err?.status === 429) {
        setStatusMessage({
          type: 'warning',
          title: 'Too many sign-in attempts',
          message: err?.message || 'Too many attempts. Please try again later.',
        });
      } else {
        setStatusMessage({
          type: 'error',
          title: 'Sign in failed',
          message: err?.message || 'Invalid email or password.',
        });
      }
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  return (
    <SplitAuthLayout previewMode="login">
      <div className="flex flex-col gap-6">
        {/* Header Copy */}
        <div className="flex flex-col gap-1.5">
          <h1 className="font-headline-xl text-2xl sm:text-3xl font-bold text-on-surface tracking-tight">
            Welcome back
          </h1>
          <p className="font-body-md text-on-surface-variant text-sm sm:text-base">
            Sign in to your workspace and keep your team moving forward.
          </p>
        </div>

        {/* Status Feedback Banner */}
        {statusMessage && (
          <div className="flex flex-col gap-2">
            <AuthStatus
              type={statusMessage.type}
              title={statusMessage.title}
              message={statusMessage.message}
              onDismiss={() => setStatusMessage(null)}
            />
            {needsVerification && (
              <div className="text-right">
                <Link
                  to="/verify-email"
                  state={{ email: email.trim().toLowerCase() }}
                  className="text-xs font-semibold text-primary hover:underline"
                >
                  Go to email verification &rarr;
                </Link>
              </div>
            )}
          </div>
        )}

        {/* Login Form or Pending Google Account Link Confirmation */}
        {pendingGoogleLink ? (
          <form onSubmit={handleGoogleLinkSubmit} className="flex flex-col gap-4" noValidate>
            <AuthInput
              label="Account to link"
              id="google-link-email"
              name="googleLinkEmail"
              type="email"
              icon="mail"
              value={pendingGoogleLink.email || ''}
              onChange={() => {}}
              disabled
            />

            {pendingGoogleLink.hasPassword === false ? (
              <div className="flex flex-col gap-3">
                <AuthStatus
                  type="warning"
                  title="Password required to link"
                  message="This account does not have an active password set. Reset your password first or sign in via your primary method."
                />
                <Link
                  to="/forgot-password"
                  className="text-xs font-semibold text-primary hover:underline text-center"
                >
                  Reset your password &rarr;
                </Link>
              </div>
            ) : (
              <>
                <PasswordInput
                  label="Current OpsFlow password"
                  id="google-link-password"
                  name="password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errors.password) setErrors((prev) => ({ ...prev, password: null }));
                  }}
                  placeholder="Enter your existing OpsFlow password"
                  error={errors.password}
                  autoComplete="current-password"
                  required
                  disabled={loading}
                />

                <AuthButton type="submit" loading={loading} icon="link">
                  Confirm password &amp; link Google
                </AuthButton>
              </>
            )}

            <button
              type="button"
              onClick={handleCancelGoogleLink}
              className="text-xs font-medium text-on-surface-variant hover:text-primary underline self-center"
            >
              Cancel and return to sign in
            </button>
          </form>
        ) : (
          <>
            <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
              <AuthInput
                label="Work email"
                id="login-email"
                name="email"
                type="email"
                icon="mail"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (errors.email) setErrors((prev) => ({ ...prev, email: null }));
                }}
                placeholder="you@company.com"
                error={errors.email}
                autoComplete="email"
                required
                disabled={loading}
              />

              <PasswordInput
                label="Password"
                id="login-password"
                name="password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errors.password) setErrors((prev) => ({ ...prev, password: null }));
                }}
                placeholder="Enter your password"
                error={errors.password}
                autoComplete="current-password"
                required
                disabled={loading}
                forgotPasswordLink={
                  <Link
                    to="/forgot-password"
                    className="font-label-sm text-xs sm:text-sm text-primary hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
                  >
                    Forgot password?
                  </Link>
                }
              />

              {/* Remember Me */}
              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-2 cursor-pointer select-none text-on-surface text-sm">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    disabled={loading}
                    className="w-4 h-4 rounded text-primary focus:ring-primary border-outline-variant/60"
                  />
                  <span>Remember me</span>
                </label>
              </div>

              {/* Sign In CTA */}
              <div className="pt-2">
                <AuthButton type="submit" loading={loading} icon="arrow_forward">
                  Sign in
                </AuthButton>
              </div>
            </form>

            {googleAuthEnabled && (
              <div className="flex flex-col gap-3">
                <div className="relative flex items-center py-0.5">
                  <div className="grow border-t border-outline-variant/50" />
                  <span className="shrink-0 px-3 text-xs font-medium text-on-surface-variant uppercase tracking-wider">
                    or
                  </span>
                  <div className="grow border-t border-outline-variant/50" />
                </div>

                <GoogleSignInButton
                  onClick={handleGoogleLogin}
                  loading={googleRedirecting}
                  disabled={loading}
                >
                  Continue with Google
                </GoogleSignInButton>
              </div>
            )}
          </>
        )}

        {/* Footer Navigation Helpers */}
        <div className="flex flex-col items-center gap-3 pt-2 text-center text-sm">
          <p className="text-on-surface-variant">
            New to OpsFlow?{' '}
            <Link to="/register" className="text-primary font-semibold hover:underline">
              Create a workspace
            </Link>
          </p>

          <p className="text-xs text-outline max-w-sm">
            Joining an existing team? Contact your workspace administrator for an invitation link.
          </p>
        </div>
      </div>
    </SplitAuthLayout>
  );
}
