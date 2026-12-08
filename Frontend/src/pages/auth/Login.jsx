import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import SplitAuthLayout from '../../layouts/SplitAuthLayout';
import AuthInput from '../../components/auth/AuthInput';
import PasswordInput from '../../components/auth/PasswordInput';
import AuthButton from '../../components/auth/AuthButton';
import AuthStatus from '../../components/auth/AuthStatus';
import { useAuth } from '../../context/AuthContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import { authApi } from '../../services/apiClient';
import {
  validateEmail,
  validateLoginPassword,
  validateSafeRedirect,
} from '../../utils/authValidation';

/**
 * OpsFlow Login Page
 * Route: /login
 */
export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { login, isAuthenticated } = useAuth();
  const { setWorkspaceAuth } = useWorkspace();
  const submittingRef = useRef(false);

  const rawRedirectParam = searchParams.get('redirect');
  const hasExplicitRedirect = Boolean(rawRedirectParam);
  const safeRedirect = validateSafeRedirect(rawRedirectParam, '/select-workspace');

  const [email, setEmail] = useState(location.state?.email || '');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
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

        {/* Login Form */}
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
