import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import SplitAuthLayout from '../../layouts/SplitAuthLayout';
import Icon from '../../components/common/Icon';
import AuthInput from '../../components/auth/AuthInput';
import PasswordInput from '../../components/auth/PasswordInput';
import PasswordStrength from '../../components/auth/PasswordStrength';
import AuthButton from '../../components/auth/AuthButton';
import AuthStatus from '../../components/auth/AuthStatus';
import {
  validateCompanyName,
  validateFullName,
  validateEmail,
  validateNewPassword,
  validatePasswordConfirmation,
  validateTermsAgreement,
} from '../../utils/authValidation';

/**
 * OpsFlow Company Registration Page
 * Reference: register.png
 *
 * Implements:
 * - SplitAuthLayout with 'register' preview panel
 * - Multi-tenant workspace onboarding form
 * - Implements approved passphrase security policy (min 15 chars, max 128)
 * - Dynamic PasswordStrength guidance indicator
 * - Matching password confirmation validation
 * - Unchecked Terms of Service and Privacy Policy checkbox
 * - Excludes role selection dropdown (owner role assigned by backend)
 * - Clear frontend-only informational message on submission
 */
export default function Register() {
  const [companyName, setCompanyName] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState(null);

  const handleSubmit = (e) => {
    e.preventDefault();
    setStatusMessage(null);

    // Validate all fields
    const companyError = validateCompanyName(companyName);
    const nameError = validateFullName(fullName);
    const emailError = validateEmail(email);
    const passwordError = validateNewPassword(password);
    const confirmError = validatePasswordConfirmation(password, confirmPassword);
    const termsError = validateTermsAgreement(agreedToTerms);

    const validationErrors = {};
    if (companyError) validationErrors.companyName = companyError;
    if (nameError) validationErrors.fullName = nameError;
    if (emailError) validationErrors.email = emailError;
    if (passwordError) validationErrors.password = passwordError;
    if (confirmError) validationErrors.confirmPassword = confirmError;
    if (termsError) validationErrors.terms = termsError;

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
        title: 'Registration unavailable',
        message: 'Workspace creation is not available in this preview. Your information has not been submitted.',
      });
    }, 400);
  };

  return (
    <SplitAuthLayout previewMode="register">
      <div className="flex flex-col gap-6">
        {/* Header Copy */}
        <div className="flex flex-col gap-1.5">
          <h1 className="font-headline-xl text-2xl sm:text-3xl font-bold text-on-surface tracking-tight">
            Create your workspace
          </h1>
          <p className="font-body-md text-on-surface-variant text-sm sm:text-base">
            Bring your team, projects and workflows together in one place.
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

        {/* Registration Form */}
        <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
          <AuthInput
            label="Company name"
            id="register-company"
            name="companyName"
            icon="business"
            value={companyName}
            onChange={(e) => {
              setCompanyName(e.target.value);
              if (errors.companyName) setErrors((prev) => ({ ...prev, companyName: null }));
            }}
            placeholder="Acme Technologies"
            error={errors.companyName}
            required
            disabled={loading}
          />

          <AuthInput
            label="Full name"
            id="register-fullname"
            name="fullName"
            icon="person"
            value={fullName}
            onChange={(e) => {
              setFullName(e.target.value);
              if (errors.fullName) setErrors((prev) => ({ ...prev, fullName: null }));
            }}
            placeholder="Alex Morgan"
            error={errors.fullName}
            autoComplete="name"
            required
            disabled={loading}
          />

          <AuthInput
            label="Work email"
            id="register-email"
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

          <div>
            <PasswordInput
              label="Password"
              id="register-password"
              name="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (errors.password) setErrors((prev) => ({ ...prev, password: null }));
              }}
              placeholder="Create a strong password (15+ chars)"
              error={errors.password}
              autoComplete="new-password"
              required
              disabled={loading}
            />
            {/* Dynamic Passphrase Guidance */}
            <PasswordStrength password={password} />
          </div>

          <PasswordInput
            label="Confirm password"
            id="register-confirm-password"
            name="confirmPassword"
            value={confirmPassword}
            onChange={(e) => {
              setConfirmPassword(e.target.value);
              if (errors.confirmPassword) setErrors((prev) => ({ ...prev, confirmPassword: null }));
            }}
            placeholder="Confirm your password"
            error={errors.confirmPassword}
            leadingIcon="refresh"
            autoComplete="new-password"
            required
            disabled={loading}
          />

          {/* Terms Agreement Checkbox (Unchecked by default) */}
          <div className="flex flex-col gap-1 pt-1">
            <label className="flex items-start gap-2.5 cursor-pointer text-xs sm:text-sm text-on-surface-variant select-none">
              <input
                type="checkbox"
                checked={agreedToTerms}
                onChange={(e) => {
                  setAgreedToTerms(e.target.checked);
                  if (errors.terms) setErrors((prev) => ({ ...prev, terms: null }));
                }}
                disabled={loading}
                className="w-4 h-4 rounded text-primary focus:ring-primary border-outline-variant/60 mt-0.5 shrink-0"
              />
              <span>
                I agree to the{' '}
                <button
                  type="button"
                  onClick={() => alert('OpsFlow Terms of Service preview')}
                  className="text-primary hover:underline font-medium focus:outline-none"
                >
                  Terms of Service
                </button>{' '}
                and{' '}
                <button
                  type="button"
                  onClick={() => alert('OpsFlow Privacy Policy preview')}
                  className="text-primary hover:underline font-medium focus:outline-none"
                >
                  Privacy Policy
                </button>
                .
              </span>
            </label>
            {errors.terms && (
              <p role="alert" className="font-body-sm text-error text-[12px] mt-0.5">
                {errors.terms}
              </p>
            )}
          </div>

          {/* Create Workspace CTA */}
          <div className="pt-2">
            <AuthButton type="submit" loading={loading} icon="arrow_forward">
              Create workspace
            </AuthButton>
          </div>
        </form>

        {/* Footer Navigation Helpers */}
        <div className="flex flex-col items-center gap-3 pt-2 text-center text-sm">
          <p className="text-on-surface-variant">
            Already have an account?{' '}
            <Link to="/login" className="text-primary font-semibold hover:underline">
              Sign in
            </Link>
          </p>

          <div className="p-3.5 rounded-xl bg-primary-fixed/20 border border-primary-fixed/30 flex items-start gap-2.5 text-xs text-on-surface-variant text-left mt-2 w-full">
            <span className="text-primary shrink-0 mt-0.5">
              <Icon name="group" size={18} />
            </span>
            <p>
              Joining an existing team? Ask your workspace administrator for an invitation link to bypass registration.
            </p>
          </div>
        </div>
      </div>
    </SplitAuthLayout>
  );
}
