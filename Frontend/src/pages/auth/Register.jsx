import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import SplitAuthLayout from '../../layouts/SplitAuthLayout';
import Icon from '../../components/common/Icon';
import AuthInput from '../../components/auth/AuthInput';
import PasswordInput from '../../components/auth/PasswordInput';
import PasswordStrength from '../../components/auth/PasswordStrength';
import AuthButton from '../../components/auth/AuthButton';
import GoogleSignInButton from '../../components/auth/GoogleSignInButton';
import AuthStatus from '../../components/auth/AuthStatus';
import { useAuth } from '../../context/AuthContext';
import { authApi } from '../../services/apiClient';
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
 * Route: /register
 */
export default function Register() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { refreshAuth } = useAuth();
  const googleCompleteParam = searchParams.get('google') === 'complete';
  const googleErrorParam = searchParams.get('googleError');

  const [companyName, setCompanyName] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState(null);
  const [registrationDisabled, setRegistrationDisabled] = useState(false);
  const [googleAuthEnabled, setGoogleAuthEnabled] = useState(false);
  const [googleRedirecting, setGoogleRedirecting] = useState(false);
  const [googlePendingData, setGooglePendingData] = useState(null);

  useEffect(() => {
    let active = true;
    authApi
      .getGoogleAuthStatus?.()
      .then((res) => {
        if (!active) return;
        setGoogleAuthEnabled(Boolean(res?.data?.googleAuthEnabled));
        if (res?.data?.publicRegistrationEnabled === false) {
          setRegistrationDisabled(true);
          setStatusMessage({
            type: 'warning',
            title: 'Public registration is currently closed',
            message:
              'New organization signups are disabled in this deployment. Existing members may sign in or accept an administrator invitation.',
          });
        }
      })
      .catch(() => {
        authApi
          .getRegistrationStatus?.()
          .then((res) => {
            if (active && res?.data?.publicRegistrationEnabled === false) {
              setRegistrationDisabled(true);
              setStatusMessage({
                type: 'warning',
                title: 'Public registration is currently closed',
                message:
                  'New organization signups are disabled in this deployment. Existing members may sign in or accept an administrator invitation.',
              });
            }
          })
          .catch(() => {});
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (googleErrorParam === 'registration_disabled') {
      setRegistrationDisabled(true);
      setStatusMessage({
        type: 'warning',
        title: 'Public registration is currently closed',
        message:
          'New organization signups are disabled in this deployment. Existing members may sign in or accept an administrator invitation.',
      });
    }
  }, [googleErrorParam]);

  useEffect(() => {
    if (!googleCompleteParam) return;
    let active = true;
    authApi
      .googlePending?.()
      .then((res) => {
        if (!active) return;
        if (res?.data?.action === 'register') {
          setGooglePendingData(res.data);
          setEmail(res.data.email || '');
          if (res.data.suggestedFullName && !fullName) {
            setFullName(res.data.suggestedFullName);
          }
          setStatusMessage({
            type: 'info',
            title: 'Complete workspace setup',
            message: `Google identity verified for ${res.data.email}. Enter your organization name to create your workspace.`,
          });
        }
      })
      .catch((err) => {
        if (!active) return;
        setStatusMessage({
          type: 'warning',
          title: 'Google registration session expired',
          message: err?.message || 'Please start Google registration again.',
        });
      });
    return () => {
      active = false;
    };
  }, [googleCompleteParam]);

  const handleGoogleRegisterStart = () => {
    if (!googleAuthEnabled || registrationDisabled || googleRedirecting || loading) return;
    setGoogleRedirecting(true);
    window.location.assign(authApi.getGoogleStartUrl({ intent: 'register' }));
  };

  const handleCancelGoogleRegister = async () => {
    try {
      await authApi.googleCancelPending?.();
    } catch {
      // Ignore cleanup errors
    }
    setGooglePendingData(null);
    setEmail('');
    setStatusMessage(null);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('google');
    setSearchParams(nextParams, { replace: true });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setStatusMessage(null);

    if (googlePendingData) {
      const companyError = validateCompanyName(companyName);
      const nameError = validateFullName(fullName);
      const termsError = validateTermsAgreement(agreedToTerms);

      const validationErrors = {};
      if (companyError) validationErrors.companyName = companyError;
      if (nameError) validationErrors.fullName = nameError;
      if (termsError) validationErrors.terms = termsError;

      if (Object.keys(validationErrors).length > 0) {
        setErrors(validationErrors);
        return;
      }

      setErrors({});
      setLoading(true);
      try {
        const res = await authApi.googleRegister({
          companyName: companyName.trim(),
          fullName: fullName.trim(),
          acceptTerms: agreedToTerms,
        });

        if (res?.data?.requiresEmailVerification) {
          navigate('/verify-email', {
            replace: true,
            state: {
              email: res?.data?.user?.email || email,
              justRegistered: true,
              verificationEmailSent: res?.verificationEmailSent !== false,
            },
          });
          return;
        }

        await refreshAuth();
        navigate('/select-workspace?auto=1', { replace: true });
        return;
      } catch (err) {
        if (err?.code === 'REGISTRATION_DISABLED') {
          setRegistrationDisabled(true);
        }
        setStatusMessage({
          type: err?.status === 429 || err?.code === 'REGISTRATION_DISABLED' ? 'warning' : 'error',
          title:
            err?.code === 'REGISTRATION_DISABLED'
              ? 'Public registration is currently closed'
              : 'Registration could not be completed',
          message: err?.message || 'Unable to complete registration with Google.',
        });
      } finally {
        setLoading(false);
      }
      return;
    }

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

    try {
      const res = await authApi.register({
        companyName: companyName.trim(),
        fullName: fullName.trim(),
        email: email.trim(),
        password,
        confirmPassword,
        acceptTerms: agreedToTerms,
      });

      const registeredEmail = res?.data?.user?.email || email.trim().toLowerCase();
      const verificationEmailSent = res?.verificationEmailSent !== false;
      navigate('/verify-email', {
        replace: true,
        state: {
          email: registeredEmail,
          justRegistered: true,
          verificationEmailSent,
        },
      });
    } catch (err) {
      if (Array.isArray(err?.errors) && err.errors.length > 0) {
        const mappedErrors = {};
        for (const item of err.errors) {
          if (!item?.field || !item?.message) continue;
          const uiField = item.field === 'acceptTerms' ? 'terms' : item.field;
          if (!mappedErrors[uiField] && uiField !== 'body') {
            mappedErrors[uiField] = item.message;
          }
        }
        setErrors(mappedErrors);
      }

      if (err?.code === 'REGISTRATION_DISABLED') {
        setRegistrationDisabled(true);
      }

      setStatusMessage({
        type: err?.status === 429 || err?.code === 'REGISTRATION_DISABLED' ? 'warning' : 'error',
        title:
          err?.code === 'RATE_LIMIT_EXCEEDED'
            ? 'Too many registration attempts'
            : err?.code === 'REGISTRATION_DISABLED'
              ? 'Public registration is currently closed'
              : 'Registration could not be completed',
        message: err?.message || 'Unable to complete registration. Please check your details.',
      });
    } finally {
      setLoading(false);
    }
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
            disabled={loading || Boolean(googlePendingData)}
          />

          {!googlePendingData && (
            <>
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
                  placeholder="Create a strong password (8+ chars)"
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
            </>
          )}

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
            <AuthButton
              type="submit"
              loading={loading}
              disabled={loading || registrationDisabled}
              icon="arrow_forward"
            >
              Create workspace
            </AuthButton>
          </div>
          {googlePendingData && (
            <button
              type="button"
              onClick={handleCancelGoogleRegister}
              className="text-xs font-medium text-on-surface-variant hover:text-primary underline self-center"
            >
              Cancel Google registration
            </button>
          )}
        </form>

        {!googlePendingData && googleAuthEnabled && !registrationDisabled && (
          <div className="flex flex-col gap-3">
            <div className="relative flex items-center py-0.5">
              <div className="grow border-t border-outline-variant/50" />
              <span className="shrink-0 px-3 text-xs font-medium text-on-surface-variant uppercase tracking-wider">
                or
              </span>
              <div className="grow border-t border-outline-variant/50" />
            </div>

            <GoogleSignInButton
              onClick={handleGoogleRegisterStart}
              loading={googleRedirecting}
              disabled={loading || registrationDisabled}
            >
              Continue with Google
            </GoogleSignInButton>
          </div>
        )}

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
