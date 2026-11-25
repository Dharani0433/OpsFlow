import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import CenteredAuthLayout from '../../layouts/CenteredAuthLayout';
import AuthCard from '../../components/auth/AuthCard';
import PasswordInput from '../../components/auth/PasswordInput';
import PasswordStrength from '../../components/auth/PasswordStrength';
import AuthButton from '../../components/auth/AuthButton';
import AuthStatus from '../../components/auth/AuthStatus';
import Icon from '../../components/common/Icon';
import {
  validateResetToken,
  validateNewPassword,
  validatePasswordConfirmation,
} from '../../utils/authValidation';

/**
 * OpsFlow Reset Password Page
 * Route: /reset-password
 * Reference: reset-password.png
 *
 * Implements:
 * - CenteredAuthLayout with shared Logo and Help & Support header
 * - Centered AuthCard with lock_reset icon
 * - Missing or invalid token alert state with "Request new link" action
 * - New password and Confirm password inputs with accessible visibility toggles
 * - Dynamic PasswordStrength meter implementing approved 15–128 character passphrase policy
 * - Matching password confirmation validation
 * - Secure token handling (not logged, not cached in localStorage/sessionStorage)
 * - Prototype preview feedback on successful submission
 * - No outdated "256-bit encrypted credential recovery" claim
 */
export default function ResetPassword() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  // Check token presence (without logging or persisting to storage)
  const tokenError = validateResetToken(token);

  const handleSubmit = (e) => {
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
    setLoading(true);

    // Simulate async network request
    setTimeout(() => {
      setLoading(false);
      setSubmitted(true);
    }, 600);
  };

  // Case 1: Missing or Invalid Token State
  if (tokenError) {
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

  // Case 2: Reset Form with Token Present
  return (
    <CenteredAuthLayout>
      <AuthCard
        icon="lock_reset"
        iconBg="bg-primary-fixed/40"
        iconColor="text-primary"
        title="Create a new password"
        subtitle="Choose a strong password to regain access to your OpsFlow account."
      >
        <div className="w-full flex flex-col gap-5">
          {submitted ? (
            <div className="flex flex-col items-center gap-4 text-center">
              <AuthStatus
                type="info"
                title="Reset unavailable"
                message="Password updates are not available in this preview. Your password has not been changed."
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
              {/* New Password Input */}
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
                  placeholder="Enter a strong passphrase (15+ chars)"
                  required
                  autoComplete="new-password"
                  error={errors.newPassword}
                />

                {/* Dynamic Password Strength Guidance */}
                <div className="mt-2.5">
                  <PasswordStrength password={newPassword} />
                </div>
              </div>

              {/* Confirm Password Input */}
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
