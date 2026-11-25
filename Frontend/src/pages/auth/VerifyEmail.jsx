import React, { useState, useEffect } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import CenteredAuthLayout from '../../layouts/CenteredAuthLayout';
import AuthCard from '../../components/auth/AuthCard';
import AuthButton from '../../components/auth/AuthButton';
import AuthStatus from '../../components/auth/AuthStatus';
import Icon from '../../components/common/Icon';

/**
 * OpsFlow Email Verification Page
 * Route: /verify-email
 * Reference: verify-email.png
 *
 * Implements:
 * - CenteredAuthLayout with official Logo and Help & Support header
 * - Centered AuthCard with mark_email_read vector badge
 * - Graceful registered email display from location.state or fallback
 * - 30-second resend countdown cooldown with automatic unmount timer cleanup
 * - Clear development prototype indicators (no actual email delivery)
 * - Safe token handling for verification query param (/verify-email?token=...)
 * - Back to sign in navigation
 */
export default function VerifyEmail() {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');

  // Retrieve registered email if routed from registration, or use fallback
  const registeredEmail = location.state?.email || null;

  // 30-second resend cooldown timer
  const [cooldown, setCooldown] = useState(30);
  const [resending, setResending] = useState(false);
  const [statusMessage, setStatusMessage] = useState(null);

  useEffect(() => {
    if (cooldown <= 0) return;

    const timer = setInterval(() => {
      setCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);

    return () => clearInterval(timer);
  }, [cooldown]);

  const handleResend = () => {
    if (cooldown > 0 || resending) return;

    setResending(true);
    setStatusMessage(null);

    // Simulate async resend request
    setTimeout(() => {
      setResending(false);
      setCooldown(30);
      setStatusMessage({
        type: 'info',
        title: 'Resend unavailable',
        message:
          'Email delivery is not connected in this preview. A new verification link cannot be sent.',
      });
    }, 500);
  };

  return (
    <CenteredAuthLayout>
      <AuthCard
        icon="mark_email_read"
        iconBg="bg-primary-fixed/40"
        iconColor="text-primary"
        title="Check your inbox"
        subtitle="We've sent a verification link to"
      >
        <div className="w-full flex flex-col items-center gap-4 text-center min-w-0">
          {/* Registered Email Display (No hardcoded fake user data; fallback when state empty) */}
          <div className="w-full max-w-full px-3.5 py-2 rounded-xl bg-surface-container-high/70 border border-outline-variant/40 text-on-surface font-semibold text-xs sm:text-body-md break-all">
            {registeredEmail || 'your registered work email address'}
          </div>

          <p className="w-full max-w-full font-body-md text-xs sm:text-sm text-on-surface-variant leading-relaxed">
            Click the link in your email to verify your account and activate your workspace.
          </p>

          {/* Token link state indicator (when loaded with ?token=...) */}
          {token && (
            <div className="w-full my-1">
              <AuthStatus
                type="info"
                title="Verification link preview"
                message="An email verification link format was detected. Security verification requires backend integration."
              />
            </div>
          )}

          {/* Status Alert */}
          {statusMessage && (
            <div className="w-full my-1">
              <AuthStatus
                type={statusMessage.type}
                title={statusMessage.title}
                message={statusMessage.message}
                onDismiss={() => setStatusMessage(null)}
              />
            </div>
          )}

          {/* Resend Action Button */}
          <div className="w-full flex flex-col items-center gap-2 mt-2">
            <AuthButton
              type="button"
              variant="primary"
              fullWidth
              loading={resending}
              disabled={cooldown > 0 || resending}
              onClick={handleResend}
              icon="forward_to_inbox"
            >
              <span>Resend verification email</span>
            </AuthButton>

            {/* Cooldown Timer Status */}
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
          </div>

          {/* Spam / Junk Folder Guidance */}
          <p className="w-full max-w-full font-body-sm text-[11px] sm:text-xs text-on-surface-variant/80 mt-1">
            Didn't receive the email? Check your spam or junk folder.
          </p>

          {/* Back to sign in */}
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
