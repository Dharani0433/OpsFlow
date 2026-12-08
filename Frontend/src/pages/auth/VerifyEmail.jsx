import React, { useState, useEffect } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import CenteredAuthLayout from '../../layouts/CenteredAuthLayout';
import AuthCard from '../../components/auth/AuthCard';
import AuthInput from '../../components/auth/AuthInput';
import AuthButton from '../../components/auth/AuthButton';
import AuthStatus from '../../components/auth/AuthStatus';
import Icon from '../../components/common/Icon';
import { authApi } from '../../services/apiClient';
import { validateEmail } from '../../utils/authValidation';

// Deduplicates verification requests across React StrictMode dev double-invocations for the same token
const verificationPromiseCache = new Map();

function verifyTokenOnce(token) {
  if (!verificationPromiseCache.has(token)) {
    const promise = authApi.verifyEmail(token).finally(() => {
      setTimeout(() => verificationPromiseCache.delete(token), 5000);
    });
    verificationPromiseCache.set(token, promise);
  }
  return verificationPromiseCache.get(token);
}

/**
 * OpsFlow Email Verification Page
 * Route: /verify-email
 */
export default function VerifyEmail() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tokenFromUrl] = useState(() => searchParams.get('token') || '');

  const registeredEmail = location.state?.email || null;
  const justRegistered = Boolean(location.state?.justRegistered);
  const verificationEmailSent = location.state?.verificationEmailSent !== false;

  const [resendEmailInput, setResendEmailInput] = useState(registeredEmail || '');
  const [emailError, setEmailError] = useState(null);
  const [cooldown, setCooldown] = useState(justRegistered && verificationEmailSent ? 30 : 0);
  const [verifying, setVerifying] = useState(Boolean(tokenFromUrl));
  const [verified, setVerified] = useState(false);
  const [resending, setResending] = useState(false);
  const [statusMessage, setStatusMessage] = useState(() =>
    justRegistered && !verificationEmailSent
      ? {
          type: 'warning',
          title: 'Verification email was not delivered',
          message:
            'Your account was created, but we could not send the verification email right now. Please click "Resend verification email" below.',
        }
      : null
  );

  // Strip any raw verification token from the URL / browser history cleanly without cancelling verification
  useEffect(() => {
    if (searchParams.has('token')) {
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (!tokenFromUrl) return;

    let active = true;
    setVerifying(true);
    setStatusMessage(null);

    verifyTokenOnce(tokenFromUrl)
      .then(() => {
        if (!active) return;
        setVerified(true);
        setStatusMessage({
          type: 'success',
          title: 'Email verified successfully',
          message: 'Your OpsFlow work email is confirmed. You can sign in to your workspace now.',
        });
      })
      .catch((err) => {
        if (!active) return;
        setVerified(false);
        setStatusMessage({
          type: err?.status === 429 ? 'warning' : 'error',
          title: 'Verification could not be completed',
          message:
            err?.message ||
            'Verification link is invalid or has expired. Please request a new link below.',
        });
      })
      .finally(() => {
        if (active) {
          setVerifying(false);
        }
      });

    return () => {
      active = false;
    };
  }, [tokenFromUrl]);

  useEffect(() => {
    if (cooldown <= 0) return;

    const timer = setInterval(() => {
      setCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);

    return () => clearInterval(timer);
  }, [cooldown]);

  const handleResend = async () => {
    if (cooldown > 0 || resending) return;

    const targetEmail = (registeredEmail || resendEmailInput || '').trim();
    const validationErr = validateEmail(targetEmail);
    if (validationErr) {
      setEmailError(validationErr);
      return;
    }

    setEmailError(null);
    setResending(true);
    setStatusMessage(null);

    try {
      const res = await authApi.resendVerification(targetEmail);
      setCooldown(30);
      setStatusMessage({
        type: 'success',
        title: 'Verification email requested',
        message:
          res?.message ||
          'If an unverified account exists for that email, a verification link has been sent.',
      });
    } catch (err) {
      setStatusMessage({
        type: err?.status === 429 ? 'warning' : 'error',
        title:
          err?.code === 'RATE_LIMIT_EXCEEDED'
            ? 'Too many resend attempts'
            : 'Unable to resend verification email',
        message: err?.message || 'Unable to resend verification email. Please try again later.',
      });
    } finally {
      setResending(false);
    }
  };

  return (
    <CenteredAuthLayout>
      <AuthCard
        icon={verified ? 'verified' : 'mark_email_read'}
        iconBg="bg-primary-fixed/40"
        iconColor="text-primary"
        title={verified ? 'Email verified' : verifying ? 'Verifying your email' : 'Check your inbox'}
        subtitle={
          verified
            ? 'Your account is ready for sign in.'
            : verifying
              ? 'Please wait while we confirm your verification link.'
              : justRegistered && !verificationEmailSent
                ? 'Your account was created, and email verification is required for'
                : "We've sent a verification link to"
        }
      >
        <div className="w-full flex flex-col items-center gap-4 text-center min-w-0">
          {!verified && !verifying && (
            <>
              <div className="w-full max-w-full px-3.5 py-2 rounded-xl bg-surface-container-high/70 border border-outline-variant/40 text-on-surface font-semibold text-xs sm:text-body-md break-all">
                {registeredEmail || 'your registered work email address'}
              </div>

              <p className="w-full max-w-full font-body-md text-xs sm:text-sm text-on-surface-variant leading-relaxed">
                Click the link in your email to verify your account and activate your workspace.
              </p>
            </>
          )}

          {verifying && (
            <div className="w-full py-4 flex items-center justify-center gap-2 text-sm text-on-surface-variant">
              <span className="w-4 h-4 rounded-full border-2 border-primary border-t-transparent animate-spin" />
              <span>Confirming verification link...</span>
            </div>
          )}

          {statusMessage && (
            <div className="w-full my-1 text-left">
              <AuthStatus
                type={statusMessage.type}
                title={statusMessage.title}
                message={statusMessage.message}
                onDismiss={() => setStatusMessage(null)}
              />
            </div>
          )}

          {verified ? (
            <div className="w-full pt-2">
              <Link
                to="/login"
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-primary text-on-primary px-4 py-2.5 text-sm font-semibold hover:bg-primary/90 transition-colors"
              >
                <Icon name="login" size={18} />
                <span>Sign in to your account</span>
              </Link>
            </div>
          ) : (
            <div className="w-full flex flex-col items-center gap-3 mt-1">
              {!registeredEmail && (
                <div className="w-full text-left">
                  <AuthInput
                    label="Work email"
                    id="verify-resend-email"
                    name="email"
                    type="email"
                    icon="mail"
                    value={resendEmailInput}
                    onChange={(e) => {
                      setResendEmailInput(e.target.value);
                      if (emailError) setEmailError(null);
                    }}
                    placeholder="you@company.com"
                    error={emailError}
                    autoComplete="email"
                  />
                </div>
              )}

              <AuthButton
                type="button"
                variant="primary"
                fullWidth
                loading={resending}
                disabled={cooldown > 0 || resending || verifying}
                onClick={handleResend}
                icon="forward_to_inbox"
              >
                <span>Resend verification email</span>
              </AuthButton>

              <p className="font-body-sm text-xs text-outline">
                {cooldown > 0 ? (
                  <>
                    You can resend the email in{' '}
                    <strong className="text-on-surface font-semibold">{cooldown}</strong> seconds.
                  </>
                ) : (
                  "Didn't receive the email? You can request a new link now."
                )}
              </p>

              <p className="w-full max-w-full font-body-sm text-[11px] sm:text-xs text-on-surface-variant/80">
                Didn't receive the email? Check your spam or junk folder.
              </p>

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
          )}
        </div>
      </AuthCard>
    </CenteredAuthLayout>
  );
}
