import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import CenteredAuthLayout from '../../layouts/CenteredAuthLayout';
import AuthCard from '../../components/auth/AuthCard';
import AuthInput from '../../components/auth/AuthInput';
import AuthButton from '../../components/auth/AuthButton';
import AuthStatus from '../../components/auth/AuthStatus';
import Icon from '../../components/common/Icon';
import { validateForgotPasswordEmail } from '../../utils/authValidation';
import { authApi } from '../../services/apiClient';

/**
 * OpsFlow Forgot Password Page
 * Route: /forgot-password
 */
export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState(null);
  const [statusError, setStatusError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (loading) return;

    const validationError = validateForgotPasswordEmail(email);
    if (validationError) {
      setError(validationError);
      return;
    }

    setError(null);
    setStatusError(null);
    setLoading(true);

    try {
      await authApi.forgotPassword(email.trim());
      setSubmitted(true);
    } catch (err) {
      if (err?.status === 429 || err?.code === 'RATE_LIMIT_EXCEEDED') {
        setStatusError({
          type: 'warning',
          title: 'Too many requests',
          message: err?.message || 'Too many password reset requests. Please try again later.',
        });
      } else if (err?.status === 400) {
        const emailFieldErr = err?.errors?.find((item) => item.field === 'email')?.message;
        setError(emailFieldErr || err?.message || 'Please provide a valid email address.');
      } else {
        setStatusError({
          type: 'error',
          title: 'Request unavailable',
          message: err?.message || 'Unable to submit password reset request. Please try again.',
        });
      }
    } finally {
      setLoading(false);
    }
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
              <AuthStatus
                type="info"
                title="Check your inbox"
                message="If an account exists for this email address, you will receive a password reset link shortly."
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
                  onClick={() => {
                    setSubmitted(false);
                    setStatusError(null);
                  }}
                  className="text-xs text-on-surface-variant hover:text-on-surface underline mt-1"
                >
                  Try another email address
                </button>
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
