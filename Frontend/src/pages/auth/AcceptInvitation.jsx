import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import CenteredAuthLayout from '../../layouts/CenteredAuthLayout';
import AuthCard from '../../components/auth/AuthCard';
import AuthInput from '../../components/auth/AuthInput';
import PasswordInput from '../../components/auth/PasswordInput';
import PasswordStrength from '../../components/auth/PasswordStrength';
import AuthButton from '../../components/auth/AuthButton';
import GoogleSignInButton from '../../components/auth/GoogleSignInButton';
import AuthStatus from '../../components/auth/AuthStatus';
import Icon from '../../components/common/Icon';
import { useAuth } from '../../context/AuthContext';
import { authApi } from '../../services/apiClient';
import {
  isStrictAuthTokenFormat,
  validateAcceptInvitationForm,
  validateFullName,
  validateLoginPassword,
  validateTermsAgreement,
  validateInvitationToken,
} from '../../utils/authValidation';

function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'OF';
  return parts
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
}

/**
 * OpsFlow Accept Employee Invitation Page
 * Route: /accept-invitation
 */
export default function AcceptInvitation() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [token] = useState(() => searchParams.get('token') || '');
  const googleModeParam = searchParams.get('google');
  const googleActionParam = searchParams.get('googleAction');
  const googleErrorParam = searchParams.get('googleError');
  const { user, isAuthenticated, refreshAuth, logout } = useAuth();

  const isPendingGoogleMode = googleModeParam === 'complete' || googleActionParam === 'link';

  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(true);
  const [previewError, setPreviewError] = useState(null);
  const [googleAuthEnabled, setGoogleAuthEnabled] = useState(false);
  const [googlePending, setGooglePending] = useState(null);
  const [googleRedirecting, setGoogleRedirecting] = useState(false);

  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [errors, setErrors] = useState({});
  const [statusError, setStatusError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);

  const tokenFormatError = isPendingGoogleMode
    ? null
    : validateInvitationToken(token) ||
      (!isStrictAuthTokenFormat(token)
        ? 'Invalid invitation token format. Please request a new invitation.'
        : null);

  useEffect(() => {
    let active = true;
    authApi
      .getGoogleAuthStatus?.()
      .then((res) => {
        if (active) setGoogleAuthEnabled(Boolean(res?.data?.googleAuthEnabled));
      })
      .catch(() => {
        if (active) setGoogleAuthEnabled(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (isPendingGoogleMode) {
      let active = true;
      setPreviewLoading(true);
      setPreviewError(null);
      authApi
        .googlePending?.()
        .then((res) => {
          if (!active) return;
          const data = res?.data;
          if (!data || (data.action !== 'accept_invite' && data.action !== 'link_invite')) {
            setPreviewError('This invitation session has expired or is invalid.');
            return;
          }
          setGooglePending(data);
          setPreview({
            organization: { name: data.invitation?.organizationName || 'OpsFlow Workspace' },
            role: data.invitation?.role,
            invitedEmail: data.email,
            invitedByName: data.invitation?.invitedByName || 'Workspace Administrator',
            hasExistingAccount: data.action === 'link_invite',
          });
          if (data.suggestedFullName) {
            setFullName(data.suggestedFullName);
          }
        })
        .catch((err) => {
          if (!active) return;
          setPreviewError(err?.message || 'This Google invitation session has expired.');
        })
        .finally(() => {
          if (active) setPreviewLoading(false);
        });
      return () => {
        active = false;
      };
    }

    if (googleErrorParam && !token) {
      setPreviewLoading(false);
      setPreviewError(
        googleErrorParam === 'invite_email_mismatch'
          ? 'The Google account you signed in with does not match the invited email address. Please reopen your invitation link from Gmail and choose the matching Google account.'
          : 'Unable to continue this invitation with Google. Please reopen your invitation link from Gmail.'
      );
      return;
    }

    if (tokenFormatError) {
      setPreviewLoading(false);
      return;
    }

    const controller = new AbortController();
    setPreviewLoading(true);
    setPreviewError(null);

    authApi.invitations
      .preview(token, { signal: controller.signal })
      .then((res) => {
        setPreview(res?.data || null);
      })
      .catch((err) => {
        if (err?.name === 'AbortError' || controller.signal.aborted) return;
        setPreviewError(err?.message || 'This invitation link is invalid or has expired.');
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setPreviewLoading(false);
        }
      });

    return () => controller.abort();
  }, [isPendingGoogleMode, googleErrorParam, token, tokenFormatError]);

  const handleStartGoogleInvitation = async () => {
    if (!googleAuthEnabled || !token || googleRedirecting || loading) return;
    setStatusError(null);
    setGoogleRedirecting(true);
    try {
      const res = await authApi.googleStartInvitation(token);
      if (res?.data?.authorizationUrl) {
        window.location.assign(res.data.authorizationUrl);
        return;
      }
      throw new Error('Missing Google authorization URL.');
    } catch (err) {
      setGoogleRedirecting(false);
      setStatusError({
        type: 'error',
        title: 'Unable to start Google Sign-In',
        message: err?.message || 'Unable to initiate Google invitation sign-in.',
      });
    }
  };

  const handleGoogleAcceptNewUser = async (e) => {
    e.preventDefault();
    if (loading || result) return;
    const nameError = validateFullName(fullName);
    const termsError = validateTermsAgreement(termsAgreed);
    const validationErrors = {};
    if (nameError) validationErrors.fullName = nameError;
    if (termsError) validationErrors.termsAgreed = termsError;
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    setErrors({});
    setStatusError(null);
    setLoading(true);
    try {
      const res = await authApi.googleAcceptInvite({
        fullName: fullName.trim(),
        acceptTerms: termsAgreed,
      });
      if (!res?.data?.requiresEmailVerification) {
        await refreshAuth();
      }
      setResult(res?.data || { accepted: true, requiresEmailVerification: false });
      setSearchParams({}, { replace: true });
    } catch (err) {
      setStatusError({
        type: 'error',
        title: 'Unable to accept invitation',
        message: err?.message || 'Unable to accept invitation with Google.',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLinkAndAccept = async (e) => {
    e.preventDefault();
    if (loading || result) return;
    const pwErr = validateLoginPassword(password);
    if (pwErr) {
      setErrors({ password: pwErr });
      return;
    }
    setErrors({});
    setStatusError(null);
    setLoading(true);
    try {
      const res = await authApi.googleLinkAndAcceptInvite({ password });
      setPassword('');
      await refreshAuth();
      setResult(res?.data || { accepted: true, requiresEmailVerification: false });
      setSearchParams({}, { replace: true });
    } catch (err) {
      setStatusError({
        type: 'error',
        title: 'Unable to link Google & accept invitation',
        message: err?.message || 'Unable to verify password and accept invitation.',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleExistingUserAccept = async () => {
    if (loading || result) return;
    setStatusError(null);
    setLoading(true);
    try {
      const res = await authApi.invitations.acceptAuthenticated(token);
      setResult(res?.data || { accepted: true, requiresEmailVerification: false });
      setSearchParams({}, { replace: true });
    } catch (err) {
      setStatusError({
        type: 'error',
        title: 'Unable to accept invitation',
        message: err?.message || 'Unable to accept this invitation.',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleNewUserSubmit = async (e) => {
    e.preventDefault();
    if (loading || result) return;

    const validation = validateAcceptInvitationForm({
      fullName,
      password,
      confirmPassword,
      termsAgreed,
      token,
    });

    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    setStatusError(null);
    setLoading(true);

    try {
      const res = await authApi.invitations.acceptNewUser({
        token,
        fullName: fullName.trim(),
        password,
        confirmPassword,
        acceptTerms: termsAgreed,
      });
      setResult(res?.data || { accepted: true, requiresEmailVerification: true });
      setPassword('');
      setConfirmPassword('');
      setSearchParams({}, { replace: true });
    } catch (err) {
      if (err?.status === 400 && Array.isArray(err?.errors) && err.errors.length > 0) {
        const mapped = {};
        for (const item of err.errors) {
          if (item.field === 'acceptTerms') mapped.termsAgreed = item.message;
          else if (item.field) mapped[item.field] = item.message;
        }
        setErrors(mapped);
      }
      setStatusError({
        type: 'error',
        title: 'Unable to accept invitation',
        message: err?.message || 'Unable to complete invitation acceptance.',
      });
    } finally {
      setLoading(false);
    }
  };

  if ((tokenFormatError || previewError) && !result) {
    return (
      <CenteredAuthLayout>
        <AuthCard
          icon="warning"
          iconBg="bg-amber-500/10"
          iconColor="text-amber-600"
          title="Invalid Invitation Link"
          subtitle="A valid invitation token is required to join a workspace."
        >
          <div className="w-full flex flex-col gap-4 text-center">
            <AuthStatus
              type="warning"
              title="Missing or Expired Token"
              message={
                previewError ||
                tokenFormatError ||
                'The invitation link you followed is invalid or has expired. Please contact your workspace administrator for a new invite.'
              }
            />

            <div className="pt-2 flex flex-col items-center gap-2">
              <Link
                to="/login"
                className="w-full py-2.5 px-4 rounded-xl bg-primary text-on-primary font-semibold text-sm hover:bg-primary/90 transition-colors inline-flex items-center justify-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <Icon name="arrow_back" size={18} />
                <span>Go to Sign In</span>
              </Link>
            </div>
          </div>
        </AuthCard>
      </CenteredAuthLayout>
    );
  }

  if (previewLoading) {
    return (
      <CenteredAuthLayout>
        <AuthCard
          icon="group_add"
          iconBg="bg-primary-fixed/40"
          iconColor="text-primary"
          title="Loading invitation"
          subtitle="Verifying your workspace invitation link..."
        >
          <div className="w-full py-6 flex items-center justify-center gap-2 text-sm text-on-surface-variant">
            <span className="w-4 h-4 rounded-full border-2 border-primary border-t-transparent animate-spin" />
            <span>Checking invitation details...</span>
          </div>
        </AuthCard>
      </CenteredAuthLayout>
    );
  }

  if (result) {
    const orgName = result.organization?.name || preview?.organization?.name || 'Workspace';
    return (
      <CenteredAuthLayout>
        <AuthCard
          icon="check_circle"
          iconBg="bg-emerald-500/10"
          iconColor="text-emerald-700"
          title={result.requiresEmailVerification ? 'Verify your email to continue' : `Joined ${orgName}`}
          subtitle={
            result.requiresEmailVerification
              ? 'Your account and workspace membership were created.'
              : 'Your workspace membership is now active.'
          }
        >
          <div className="w-full flex flex-col gap-5 text-center">
            {result.requiresEmailVerification ? (
              <>
                <AuthStatus
                  type="info"
                  title="Email verification required"
                  message={
                    result.verificationEmailSent
                      ? `We sent a verification link to ${result.email}. Verify your email address before signing in.`
                      : `Account created for ${result.email}, but the verification email could not be delivered right now. Request a verification email from the verification page.`
                  }
                />
                <div className="flex flex-col gap-2">
                  <Link
                    to="/verify-email"
                    state={{
                      email: result.email,
                      justRegistered: true,
                      verificationEmailSent: result.verificationEmailSent,
                    }}
                    className="w-full py-2.5 px-4 rounded-xl bg-primary text-on-primary font-semibold text-sm hover:bg-primary/90 transition-colors inline-flex items-center justify-center gap-2"
                  >
                    <span>Go to Email Verification</span>
                    <Icon name="arrow_forward" size={18} />
                  </Link>
                  <Link
                    to="/login"
                    className="text-xs text-on-surface-variant hover:text-primary font-medium pt-1"
                  >
                    Return to sign in
                  </Link>
                </div>
              </>
            ) : (
              <>
                <AuthStatus
                  type="success"
                  title="Membership activated"
                  message={`You now have ${result.membership?.role || preview?.role} access to ${orgName}.`}
                />
                <button
                  type="button"
                  onClick={() => navigate('/select-workspace', { replace: true })}
                  className="w-full py-2.5 px-4 rounded-xl bg-primary text-on-primary font-semibold text-sm hover:bg-primary/90 transition-colors inline-flex items-center justify-center gap-2"
                >
                  <span>Choose Workspace</span>
                  <Icon name="arrow_forward" size={18} />
                </button>
              </>
            )}
          </div>
        </AuthCard>
      </CenteredAuthLayout>
    );
  }

  const orgName = preview?.organization?.name || 'OpsFlow Workspace';
  const orgInitials = getInitials(orgName);
  const emailMatches =
    isAuthenticated &&
    user?.email &&
    preview?.invitedEmail &&
    user.email.toLowerCase() === preview.invitedEmail.toLowerCase();

  return (
    <CenteredAuthLayout>
      <AuthCard
        icon="group_add"
        iconBg="bg-primary-fixed/40"
        iconColor="text-primary"
        title="You're invited!"
        subtitle="Join your team and start collaborating on OpsFlow."
      >
        <div className="w-full flex flex-col gap-5">
          {statusError && (
            <AuthStatus
              type={statusError.type}
              title={statusError.title}
              message={statusError.message}
              onDismiss={() => setStatusError(null)}
            />
          )}

          {/* Organization & Role Card (Read-only, derived from backend) */}
          <div className="w-full p-4 rounded-xl bg-surface-container-high/60 border border-outline-variant/50 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-primary text-on-primary font-bold flex items-center justify-center text-base shrink-0 shadow-sm">
                {orgInitials}
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-semibold text-sm text-on-surface truncate">
                  {orgName}
                </span>
                <span className="text-xs text-on-surface-variant flex items-center gap-1">
                  <Icon name="verified_user" size={13} className="text-primary shrink-0" />
                  <span>Invited by {preview?.invitedByName || 'Workspace Administrator'}</span>
                </span>
              </div>
            </div>

            <div className="shrink-0 text-right">
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-primary-fixed text-on-primary-fixed uppercase tracking-wider">
                {preview?.role}
              </span>
              <div className="text-[10px] text-outline mt-0.5">Assigned role</div>
            </div>
          </div>

          {/* Read-only invited email */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="invited-email"
                className="font-label-md text-xs sm:text-sm font-semibold text-on-surface"
              >
                Work email
              </label>
              <span className="text-[11px] text-outline font-medium">Read-only</span>
            </div>
            <div className="relative">
              <input
                id="invited-email"
                type="email"
                readOnly
                disabled
                value={preview?.invitedEmail || ''}
                className="w-full py-2.5 px-3.5 pr-10 rounded-xl bg-surface-container-low border border-outline-variant/40 text-on-surface-variant text-sm font-medium cursor-not-allowed select-none"
              />
              <div className="absolute right-3.5 top-1/2 -translate-y-1/2 text-outline">
                <Icon name="lock" size={18} />
              </div>
            </div>
          </div>

          {googlePending?.action === 'link_invite' ? (
            <form onSubmit={handleGoogleLinkAndAccept} className="flex flex-col gap-4" noValidate>
              <AuthStatus
                type="info"
                title="Confirm existing OpsFlow password"
                message={`An OpsFlow account already exists for ${preview?.invitedEmail}. Enter your current password to link Google and accept this invitation.`}
              />
              <PasswordInput
                label="Current OpsFlow password"
                id="invite-google-link-password"
                name="password"
                placeholder="Enter your existing OpsFlow password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errors.password) setErrors((prev) => ({ ...prev, password: null }));
                }}
                error={errors.password}
                required
                autoComplete="current-password"
              />
              <AuthButton
                type="submit"
                variant="primary"
                size="lg"
                loading={loading}
                className="w-full flex items-center justify-center gap-2"
              >
                <span>Link Google &amp; accept invitation</span>
                <Icon name="arrow_forward" size={18} />
              </AuthButton>
            </form>
          ) : googlePending?.action === 'accept_invite' ? (
            <form onSubmit={handleGoogleAcceptNewUser} className="flex flex-col gap-4" noValidate>
              <AuthStatus
                type="info"
                title="Google identity confirmed"
                message={`Confirm your name and terms below to join ${orgName} using ${preview?.invitedEmail}.`}
              />
              <AuthInput
                label="Full name"
                id="invitation-google-fullname"
                name="fullName"
                type="text"
                placeholder="Alex Morgan"
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                  if (errors.fullName) setErrors((prev) => ({ ...prev, fullName: null }));
                }}
                error={errors.fullName}
                leadingIcon="person"
                required
                autoComplete="name"
              />

              <div className="flex flex-col gap-1 mt-1">
                <label className="flex items-start gap-2.5 cursor-pointer text-xs sm:text-sm text-on-surface-variant select-none">
                  <input
                    type="checkbox"
                    checked={termsAgreed}
                    onChange={(e) => {
                      setTermsAgreed(e.target.checked);
                      if (errors.termsAgreed)
                        setErrors((prev) => ({ ...prev, termsAgreed: null }));
                    }}
                    className="mt-0.5 w-4 h-4 rounded text-primary focus:ring-primary border-outline cursor-pointer"
                  />
                  <span className="leading-snug">
                    I agree to the{' '}
                    <Link
                      to="/terms"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary hover:underline font-medium"
                    >
                      Terms of Service
                    </Link>{' '}
                    and{' '}
                    <Link
                      to="/privacy"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary hover:underline font-medium"
                    >
                      Privacy Policy
                    </Link>
                    .
                  </span>
                </label>
                {errors.termsAgreed && (
                  <p className="text-xs text-error font-medium ml-6.5">{errors.termsAgreed}</p>
                )}
              </div>

              <AuthButton
                type="submit"
                variant="primary"
                size="lg"
                loading={loading}
                className="w-full flex items-center justify-center gap-2"
              >
                <span>Accept invitation</span>
                <Icon name="arrow_forward" size={18} />
              </AuthButton>
            </form>
          ) : isAuthenticated ? (
            emailMatches ? (
              <div className="flex flex-col gap-3">
                <AuthStatus
                  type="info"
                  title="Signed in with matching account"
                  message={`You are signed in as ${user.email}. Click below to join ${orgName}.`}
                />
                <AuthButton
                  type="button"
                  variant="primary"
                  size="lg"
                  loading={loading}
                  onClick={handleExistingUserAccept}
                  className="w-full flex items-center justify-center gap-2"
                >
                  <span>Accept invitation</span>
                  <Icon name="arrow_forward" size={18} />
                </AuthButton>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <AuthStatus
                  type="warning"
                  title="Signed in with a different email"
                  message={`This invitation was sent to ${preview?.invitedEmail}, but you are signed in as ${user?.email}. Sign out to accept with the invited account.`}
                />
                <AuthButton
                  type="button"
                  variant="secondary"
                  disabled={loading}
                  onClick={async () => {
                    setLoading(true);
                    try {
                      await logout();
                    } catch (err) {
                      setActionError(err?.message || 'Unable to sign out right now.');
                    } finally {
                      setLoading(false);
                    }
                  }}
                >
                  <span>{loading ? 'Signing out...' : 'Sign out to switch account'}</span>
                </AuthButton>
              </div>
            )
          ) : preview?.hasExistingAccount ? (
            <div className="flex flex-col gap-3 text-center">
              <AuthStatus
                type="info"
                title="Existing account detected"
                message={`An OpsFlow account already exists for ${preview.invitedEmail}. Sign in to accept this workspace invitation.`}
              />
              <Link
                to={`/login?redirect=${encodeURIComponent(`/accept-invitation?token=${token}`)}`}
                className="w-full py-2.5 px-4 rounded-xl bg-primary text-on-primary font-semibold text-sm hover:bg-primary/90 transition-colors inline-flex items-center justify-center gap-2"
              >
                <span>Sign in to accept invitation</span>
                <Icon name="arrow_forward" size={18} />
              </Link>
              {googleAuthEnabled && (
                <GoogleSignInButton
                  onClick={handleStartGoogleInvitation}
                  loading={googleRedirecting}
                  disabled={loading}
                >
                  Continue with Google
                </GoogleSignInButton>
              )}
            </div>
          ) : (
            <>
              <form onSubmit={handleNewUserSubmit} className="flex flex-col gap-4" noValidate>
                <AuthInput
                  label="Full name"
                  id="invitation-fullname"
                  name="fullName"
                  type="text"
                  placeholder="Alex Morgan"
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    if (errors.fullName) setErrors((prev) => ({ ...prev, fullName: null }));
                  }}
                  error={errors.fullName}
                  leadingIcon="person"
                  required
                  autoComplete="name"
                />

                <div className="flex flex-col gap-1.5">
                  <PasswordInput
                    label="Create password"
                    id="invitation-password"
                    name="password"
                    placeholder="Create a strong password or passphrase"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (errors.password) setErrors((prev) => ({ ...prev, password: null }));
                    }}
                    error={errors.password}
                    required
                    autoComplete="new-password"
                  />
                  <PasswordStrength password={password} />
                </div>

                <PasswordInput
                  label="Confirm password"
                  id="invitation-confirm-password"
                  name="confirmPassword"
                  placeholder="Repeat your password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (errors.confirmPassword)
                      setErrors((prev) => ({ ...prev, confirmPassword: null }));
                  }}
                  error={errors.confirmPassword}
                  required
                  autoComplete="new-password"
                />

                <div className="flex flex-col gap-1 mt-1">
                  <label className="flex items-start gap-2.5 cursor-pointer text-xs sm:text-sm text-on-surface-variant select-none">
                    <input
                      type="checkbox"
                      checked={termsAgreed}
                      onChange={(e) => {
                        setTermsAgreed(e.target.checked);
                        if (errors.termsAgreed)
                          setErrors((prev) => ({ ...prev, termsAgreed: null }));
                      }}
                      className="mt-0.5 w-4 h-4 rounded text-primary focus:ring-primary border-outline cursor-pointer"
                    />
                    <span className="leading-snug">
                      I agree to the{' '}
                      <Link
                        to="/terms"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary hover:underline font-medium"
                      >
                        Terms of Service
                      </Link>{' '}
                      and{' '}
                      <Link
                        to="/privacy"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary hover:underline font-medium"
                      >
                        Privacy Policy
                      </Link>
                      .
                    </span>
                  </label>
                  {errors.termsAgreed && (
                    <p className="text-xs text-error font-medium ml-6.5">{errors.termsAgreed}</p>
                  )}
                </div>

                <div className="pt-2">
                  <AuthButton
                    type="submit"
                    variant="primary"
                    size="lg"
                    loading={loading}
                    className="w-full flex items-center justify-center gap-2"
                  >
                    <span>Accept invitation</span>
                    <Icon name="arrow_forward" size={18} />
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
                    onClick={handleStartGoogleInvitation}
                    loading={googleRedirecting}
                    disabled={loading}
                  >
                    Continue with Google
                  </GoogleSignInButton>
                </div>
              )}

              <div className="w-full p-4 rounded-xl bg-surface-container-low border border-outline-variant/40 text-center flex flex-col gap-1.5">
                <p className="text-xs text-on-surface-variant font-medium">
                  Already have an active OpsFlow account?
                </p>
                <Link
                  to={`/login?redirect=${encodeURIComponent(`/accept-invitation?token=${token}`)}`}
                  className="inline-flex items-center justify-center gap-1.5 text-primary hover:underline font-semibold text-xs sm:text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded p-1"
                >
                  <span>Sign in to accept invite directly</span>
                  <Icon name="open_in_new" size={15} />
                </Link>
              </div>
            </>
          )}
        </div>
      </AuthCard>
    </CenteredAuthLayout>
  );
}
