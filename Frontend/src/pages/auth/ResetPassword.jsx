import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import CenteredAuthLayout from '../../layouts/CenteredAuthLayout';
import AuthCard from '../../components/auth/AuthCard';
import PasswordInput from '../../components/auth/PasswordInput';
import PasswordStrength from '../../components/auth/PasswordStrength';
import AuthButton from '../../components/auth/AuthButton';
import AuthStatus from '../../components/auth/AuthStatus';
import Icon from '../../components/common/Icon';
import {
  isStrictAuthTokenFormat,
  validateResetToken,
  validateNewPassword,
  validatePasswordConfirmation,
} from '../../utils/authValidation';
import { authApi } from '../../services/apiClient';

/**
 * OpsFlow Reset Password Page
 * Route: /reset-password
 */
export default function ResetPassword() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [token] = useState(() => searchParams.get('token') || '');

  useEffect(() => {
    if (searchParams.has('token')) {
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState({});
  const [statusError, setStatusError] = useState(null);
  const [tokenRejectedByServer, setTokenRejectedByServer] = useState(false);
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const tokenError =
    validateResetToken(token) ||
    (!isStrictAuthTokenFormat(token) ? 'This password reset link is invalid or has expired.' : null);

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (loading || submitted) return;

    const newErrors = {};
    const passError = validateNewPassword(newPassword);
    if (passError) newErrors.newPassword = passError;

    const confirmError = validatePasswordConfirmation(newPassword, confirmPassword);
    if (confirmError) newErrors.confirmPassword = confirmError;

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setErrors({});
    setStatusError(null);
    setLoading(true);

    try {
      await authApi.resetPassword({
        token,
        newPassword,
        confirmPassword,
      });
      setSubmitted(true);
      setNewPassword('');
      setConfirmPassword('');
      setSearchParams({}, { replace: true });
    } catch (err) {
      if (err?.code === 'INVALID_RESET_TOKEN') {
        setTokenRejectedByServer(true);
      } else if (err?.status === 429 || err?.code === 'RATE_LIMIT_EXCEEDED') {
        setStatusError({
          type: 'warning',
          title: 'Too many attempts',
          message: err?.message || 'Too many password reset attempts. Please try again later.',
        });
      } else if (err?.status === 400 && Array.isArray(err?.errors) && err.errors.length > 0) {
        const mapped = {};
        let tokenIssue = false;
        for (const item of err.errors) {
          if (item.field === 'token') {
            tokenIssue = true;
          } else if (item.field === 'newPassword' || item.field === 'confirmPassword') {
            mapped[item.field] = item.message;
          }
        }
        if (tokenIssue) {
          setTokenRejectedByServer(true);
        } else if (Object.keys(mapped).length > 0) {
          setErrors(mapped);
        } else {
          setStatusError({
            type: 'error',
            title: 'Unable to reset password',
            message: err?.message || 'Please check your new password and try again.',
          });
        }
      } else {
        setStatusError({
          type: 'error',
          title: 'Unable to reset password',
          message: err?.message || 'An unexpected error occurred. Please try again.',
        });
      }
    } finally {
      setLoading(false);
    }
  };

  if ((tokenError || tokenRejectedByServer) && !submitted) {
    return (
      <CenteredAuthLayout>
        <AuthCard
          icon="error"
          iconBg="bg-error-container"
          iconColor="text-on-error-container"
          title="Invalid or Missing Reset Link"
          subtitle="This password reset link is invalid, incomplete, or has expired. Password reset links are time-limited and single-use."
        >
          <div className="w-full flex flex-col items-center gap-4 text-center">
            <p className="font-body-md text-sm text-on-surface-variant max-w-sm">
              To regain access to your OpsFlow workspace, please request a new password recovery link.
            </p>

            <div className="w-full mt-2">
              <Link to="/forgot-password" className="block w-full">
                <AuthButton variant="primary" fullWidth icon="arrow_forward">
                  <span>Request a new reset link</span>
                </AuthButton>
              </Link>
            </div>

            <div className="pt-2">
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 text-on-surface-variant hover:text-primary text-body-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded p-1"
              >
                <Icon name="arrow_back" size={18} />
                <span>Back to sign in</span>
              </Link>
            </div>
          </div>
        </AuthCard>
      </CenteredAuthLayout>
    );
  }

  return (
    <CenteredAuthLayout>
      <AuthCard
        icon="lock_reset"
        iconBg="bg-primary-fixed/40"
        iconColor="text-primary"
        title={submitted ? 'Password updated' : 'Create a new password'}
        subtitle={
          submitted
            ? 'Your password has been reset and existing sessions were signed out.'
            : 'Choose a strong password to regain access to your OpsFlow account.'
        }
      >
        <div className="w-full flex flex-col gap-5">
          {submitted ? (
            <div className="flex flex-col items-center gap-4 text-center">
              <AuthStatus
                type="success"
                title="Password reset complete"
                message="Your password has been changed. Please sign in with your new password."
              />

              <div className="w-full mt-2">
                <Link to="/login" className="block w-full">
                  <AuthButton variant="primary" fullWidth icon="arrow_forward">
                    <span>Return to sign in</span>
                  </AuthButton>
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
              {statusError && (
                <AuthStatus
                  type={statusError.type}
                  title={statusError.title}
                  message={statusError.message}
                  onDismiss={() => setStatusError(null)}
                />
              )}

              <div>
                <PasswordInput
                  label="New password"
                  id="reset-new-password"
                  name="newPassword"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    if (errors.newPassword) {
                      setErrors((prev) => ({ ...prev, newPassword: null }));
                    }
                  }}
                  placeholder="Enter a strong password (8+ chars)"
                  required
                  autoComplete="new-password"
                  error={errors.newPassword}
                />

                <div className="mt-2.5">
                  <PasswordStrength password={newPassword} />
                </div>
              </div>

              <PasswordInput
                label="Confirm password"
                id="reset-confirm-password"
                name="confirmPassword"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (errors.confirmPassword) {
                    setErrors((prev) => ({ ...prev, confirmPassword: null }));
                  }
                }}
                placeholder="Confirm your new password"
                required
                autoComplete="new-password"
                leadingIcon="lock"
                error={errors.confirmPassword}
              />

              <AuthButton
                type="submit"
                variant="primary"
                fullWidth
                loading={loading}
                icon="arrow_forward"
              >
                <span>Reset password</span>
              </AuthButton>

              <div className="flex justify-center pt-2">
                <Link
                  to="/login"
                  className="inline-flex items-center gap-1.5 text-on-surface-variant hover:text-primary text-body-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded p-1"
                >
                  <Icon name="arrow_back" size={18} />
                  <span>Back to sign in</span>
                </Link>
              </div>
            </form>
          )}
        </div>
      </AuthCard>
    </CenteredAuthLayout>
  );
}
