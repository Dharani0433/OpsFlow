import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import CenteredAuthLayout from '../../layouts/CenteredAuthLayout';
import AuthCard from '../../components/auth/AuthCard';
import AuthInput from '../../components/auth/AuthInput';
import AuthButton from '../../components/auth/AuthButton';
import AuthStatus from '../../components/auth/AuthStatus';
import Icon from '../../components/common/Icon';
import { validateForgotPasswordEmail } from '../../utils/authValidation';

/**
 * OpsFlow Forgot Password Page
 * Route: /forgot-password
 * Reference: forgot-password.png
 *
 * Implements:
 * - CenteredAuthLayout with common Logo and Help & Support header
 * - Centered AuthCard with key icon
 * - Accessible Work email input with inline validation
 * - Neutral confirmation feedback ("If an account exists...") preventing account enumeration
 * - Explicit prototype preview notice (no actual email sent)
 * - Accessible "Back to sign in" navigation
 * - No outdated "end-to-end encrypted recovery" claim
 */
export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e) => {
    e.preventDefault();

    if (loading) return; // Prevent duplicate submissions

    const validationError = validateForgotPasswordEmail(email);
    if (validationError) {
      setError(validationError);
      return;
    }

    setError(null);
    setLoading(true);

    // Simulate async network request
    setTimeout(() => {
      setLoading(false);
      setSubmitted(true);
    }, 600);
  };

  return (
    <CenteredAuthLayout>
      <AuthCard
        icon="key"
        iconBg="bg-primary-fixed/40"
        iconColor="text-primary"
        title="Forgot your password?"
        subtitle="No worries. Enter your registered email address and we'll send you a password reset link."
      >
        <div className="w-full flex flex-col gap-5">
          {submitted ? (
            <div className="flex flex-col gap-4 text-center">
              {/* Neutral confirmation preventing account enumeration */}
              <AuthStatus
                type="info"
                title="Check your inbox"
                message="If an account exists for this email address, you will receive a password reset link shortly."
              />

              <AuthStatus
                type="warning"
                title="Prototype preview"
                message="Password reset email delivery is not available in this preview. No email has been sent."
              />

              <div className="pt-2 flex flex-col items-center gap-2">
                <Link
                  to="/login"
                  className="inline-flex items-center gap-1.5 text-primary hover:underline font-semibold text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded p-1"
                >
                  <Icon name="arrow_back" size={18} />
                  <span>Return to Sign In</span>
                </Link>
                <button
                  type="button"
                  onClick={() => setSubmitted(false)}
                  className="text-xs text-on-surface-variant hover:text-on-surface underline mt-1"
                >
                  Try another email address
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
              <AuthInput
                label="Work email"
                id="forgot-email"
                name="email"
                type="email"
                icon="mail"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="you@company.com"
                required
                autoComplete="email"
                error={error}
              />

              <AuthButton
                type="submit"
                variant="primary"
                fullWidth
                loading={loading}
                icon="arrow_forward"
              >
                <span>Send reset link</span>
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
