import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import CenteredAuthLayout from '../../layouts/CenteredAuthLayout';
import AuthCard from '../../components/auth/AuthCard';
import AuthInput from '../../components/auth/AuthInput';
import PasswordInput from '../../components/auth/PasswordInput';
import PasswordStrength from '../../components/auth/PasswordStrength';
import AuthButton from '../../components/auth/AuthButton';
import AuthStatus from '../../components/auth/AuthStatus';
import Icon from '../../components/common/Icon';
import {
  validateAcceptInvitationForm,
  validateInvitationToken,
} from '../../utils/authValidation';

/**
 * OpsFlow Accept Employee Invitation Page
 * Route: /accept-invitation
 * Reference: invitation.png
 *
 * Requirements:
 * - CenteredAuthLayout with official Logo on left and Help & Support on right
 * - Token parameter inspection (/accept-invitation?token=...)
 * - Dedicated Missing/Invalid token alert state advising user to contact workspace admin
 * - Multi-tenant isolation: invitation joins an existing organization; does NOT create one
 * - Read-only organization details: Name, initials avatar, assigned role, and invited email
 * - NO role dropdown (role is assigned strictly by workspace admin in the invitation record)
 * - Modern passphrase policy (15–128 characters, spaces and Unicode allowed)
 * - Dynamic PasswordStrength meter
 * - Required Terms of Service and Privacy Policy checkbox (unchecked by default)
 * - Existing user sign-in option ("Already have an active OpsFlow account? Sign in...")
 * - Strict omission of tabs (Valid/Expired/Accepted), profile icons, and fake encryption claims
 * - Clear development prototype indicators (no actual account or organization membership created)
 */
export default function AcceptInvitation() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');

  // Form state
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [accepted, setAccepted] = useState(false);

  // Prototype invitation fixture data (determined by server-side invitation record in Phase 2.4)
  const invitationDetails = {
    organizationName: 'Acme Technologies',
    organizationInitials: 'AT',
    assignedRole: 'Developer',
    invitedBy: 'Workspace Admin',
    invitedEmail: 'alex.morgan@acmetechnologies.com',
  };

  // Missing or empty token state
  const tokenError = validateInvitationToken(token);

  const handleSubmit = (e) => {
    e.preventDefault();

    if (loading || accepted) return;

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
    setLoading(true);

    // Simulate async invitation acceptance
    setTimeout(() => {
      setLoading(false);
      setAccepted(true);
    }, 700);
  };

  // State 1: Missing or invalid token
  if (tokenError) {
    return (
      <CenteredAuthLayout>
        <AuthCard
          icon="warning"
          iconBg="bg-amber-500/10"
          iconColor="text-amber-600"
          title="Invalid Invitation Link"
          subtitle="An invitation token is required to join a workspace."
        >
          <div className="w-full flex flex-col gap-4 text-center">
            <AuthStatus
              type="warning"
              title="Missing or Expired Token"
              message="The invitation link you followed is missing a valid security token or has expired. Please check your invitation email or contact your workspace administrator for a new invite."
            />

            <div className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant/40 text-xs text-on-surface-variant font-mono break-all text-left">
              Expected format: <span className="text-primary font-semibold">/accept-invitation?token=&lt;invitation_token&gt;</span>
            </div>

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

  // State 2: Prototype submission feedback state
  if (accepted) {
    return (
      <CenteredAuthLayout>
        <AuthCard
          icon="info"
          iconBg="bg-primary-fixed/40"
          iconColor="text-primary"
          title="Acceptance unavailable"
          subtitle="Invitation acceptance is not available in this preview. Your information has not been submitted."
        >
          <div className="w-full flex flex-col gap-5 text-center">
            <AuthStatus
              type="info"
              title="Prototype preview"
              message="Account creation and workspace membership onboarding require backend integration. No account or organization membership was created."
            />

            <div className="p-4 rounded-xl bg-surface-container-lowest border border-outline-variant/50 text-left flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-primary text-on-primary font-bold flex items-center justify-center font-headline-sm text-sm">
                  {invitationDetails.organizationInitials}
                </div>
                <div>
                  <div className="font-semibold text-on-surface text-sm">
                    {invitationDetails.organizationName}
                  </div>
                  <div className="text-xs text-on-surface-variant">
                    {invitationDetails.invitedEmail}
                  </div>
                </div>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-primary-fixed text-on-primary-fixed uppercase tracking-wider">
                {invitationDetails.assignedRole}
              </span>
            </div>

            <div className="pt-2">
              <Link
                to="/login"
                className="w-full py-2.5 px-4 rounded-xl bg-primary text-on-primary font-semibold text-sm hover:bg-primary/90 transition-colors inline-flex items-center justify-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary shadow-sm"
              >
                <span>Return to sign in</span>
                <Icon name="arrow_forward" size={18} />
              </Link>
            </div>
          </div>
        </AuthCard>
      </CenteredAuthLayout>
    );
  }

  // State 3: Active invitation acceptance form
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
          {/* Informational Prototype Status */}
          <AuthStatus
            type="info"
            title="Prototype preview"
            message="This invitation preview uses illustrative sample data. Real workspace invitations require backend confirmation."
          />

          {/* Organization & Role Preview Card (Read-only) */}
          <div className="w-full p-4 rounded-xl bg-surface-container-high/60 border border-outline-variant/50 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-primary text-on-primary font-bold flex items-center justify-center text-base shrink-0 shadow-sm">
                {invitationDetails.organizationInitials}
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-semibold text-sm text-on-surface truncate">
                  {invitationDetails.organizationName}
                </span>
                <span className="text-xs text-on-surface-variant flex items-center gap-1">
                  <Icon name="verified_user" size={13} className="text-primary shrink-0" />
                  <span>Invited by {invitationDetails.invitedBy}</span>
                </span>
              </div>
            </div>

            <div className="shrink-0 text-right">
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-primary-fixed text-on-primary-fixed uppercase tracking-wider">
                • {invitationDetails.assignedRole}
              </span>
              <div className="text-[10px] text-outline mt-0.5">Assigned role</div>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
            {/* Read-Only Invited Work Email */}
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
                  value={invitationDetails.invitedEmail}
                  className="w-full py-2.5 px-3.5 pr-10 rounded-xl bg-surface-container-low border border-outline-variant/40 text-on-surface-variant text-sm font-medium cursor-not-allowed select-none"
                />
                <div className="absolute right-3.5 top-1/2 -translate-y-1/2 text-outline">
                  <Icon name="lock" size={18} />
                </div>
              </div>
              <p className="mt-1 text-[11px] text-on-surface-variant">
                Your email is locked to this invitation record.
              </p>
            </div>

            {/* Full Name Input */}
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

            {/* Password Input (Modern Passphrase Policy) */}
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

            {/* Confirm Password Input */}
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

            {/* Terms of Service & Privacy Policy Agreement (Unchecked by default) */}
            <div className="flex flex-col gap-1 mt-1">
              <label className="flex items-start gap-2.5 cursor-pointer text-xs sm:text-sm text-on-surface-variant select-none">
                <input
                  type="checkbox"
                  checked={termsAgreed}
                  onChange={(e) => {
                    setTermsAgreed(e.target.checked);
                    if (errors.termsAgreed) setErrors((prev) => ({ ...prev, termsAgreed: null }));
                  }}
                  className="mt-0.5 w-4 h-4 rounded text-primary focus:ring-primary border-outline cursor-pointer"
                />
                <span className="leading-snug">
                  I agree to the{' '}
                  <a
                    href="#"
                    onClick={(e) => e.preventDefault()}
                    className="text-primary hover:underline font-medium"
                  >
                    Terms of Service
                  </a>{' '}
                  and{' '}
                  <a
                    href="#"
                    onClick={(e) => e.preventDefault()}
                    className="text-primary hover:underline font-medium"
                  >
                    Privacy Policy
                  </a>
                  .
                </span>
              </label>
              {errors.termsAgreed && (
                <p className="text-xs text-error font-medium ml-6.5">
                  {errors.termsAgreed}
                </p>
              )}
            </div>

            {/* Accept Invitation Action Button */}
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

          {/* Existing Account Sign-in Alternative */}
          <div className="w-full p-4 rounded-xl bg-surface-container-low border border-outline-variant/40 text-center flex flex-col gap-1.5">
            <p className="text-xs text-on-surface-variant font-medium">
              Already have an active OpsFlow account?
            </p>
            <Link
              to="/login"
              className="inline-flex items-center justify-center gap-1.5 text-primary hover:underline font-semibold text-xs sm:text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded p-1"
            >
              <span>Sign in to accept invite directly</span>
              <Icon name="open_in_new" size={15} />
            </Link>
          </div>
        </div>
      </AuthCard>
    </CenteredAuthLayout>
  );
}
