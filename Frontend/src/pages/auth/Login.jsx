import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import SplitAuthLayout from '../../layouts/SplitAuthLayout';
import AuthInput from '../../components/auth/AuthInput';
import PasswordInput from '../../components/auth/PasswordInput';
import AuthButton from '../../components/auth/AuthButton';
import AuthStatus from '../../components/auth/AuthStatus';
import { validateEmail, validateLoginPassword } from '../../utils/authValidation';

/**
 * OpsFlow Login Page
 * Reference: login.png
 *
 * Implements:
 * - SplitAuthLayout with 'login' preview panel
 * - Work email and Password inputs with accessible validation
 * - Password visibility toggle
 * - Forgot password navigation link
 * - Unchecked "Remember me" checkbox
 * - Sign in CTA with loading state
 * - Link to /register and invitation helper note
 * - Clear frontend-only informational message on submission
 */
export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState(null);

  const handleSubmit = (e) => {
    e.preventDefault();
    setStatusMessage(null);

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

    // Frontend validation succeeded - display clean prototype status
    setTimeout(() => {
      setLoading(false);
      setStatusMessage({
        type: 'info',
        title: 'Authentication unavailable',
        message: 'Sign-in is not available in this preview. Your information has not been submitted.',
      });
    }, 400);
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
          <AuthStatus
            type={statusMessage.type}
            title={statusMessage.title}
            message={statusMessage.message}
            onDismiss={() => setStatusMessage(null)}
          />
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
