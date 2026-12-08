/**
 * OpsFlow Authentication & Form Validation Utilities
 *
 * Implements the approved password security policy (updated Milestone B2):
 * - Minimum 8 characters for new passwords (development-stage decision; requires security review before production)
 * - Maximum supported at least 64 characters (up to 128 supported)
 * - Allows spaces and passphrases
 * - No mandatory uppercase, lowercase, number, or special-symbol combinations
 * - No silent password trimming or truncation
 *
 * Note: Frontend validation is provided for user guidance and feedback only.
 * Full security validation will be enforced server-side by the backend API.
 */

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

/**
 * Validates required non-empty string.
 */
export function validateRequired(value, fieldName = 'This field') {
  if (value === undefined || value === null || String(value).trim() === '') {
    return `${fieldName} is required`;
  }
  return null;
}

/**
 * Validates standard email address format.
 */
export function validateEmail(email) {
  if (!email || !String(email).trim()) {
    return 'Work email is required';
  }
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(String(email).trim())) {
    return 'Please enter a valid work email address';
  }
  return null;
}

/**
 * Validates company / organization name.
 */
export function validateCompanyName(name) {
  if (!name || !String(name).trim()) {
    return 'Company name is required';
  }
  if (String(name).trim().length < 2) {
    return 'Company name must be at least 2 characters';
  }
  if (String(name).trim().length > 100) {
    return 'Company name cannot exceed 100 characters';
  }
  return null;
}

/**
 * Validates full name.
 */
export function validateFullName(name) {
  if (!name || !String(name).trim()) {
    return 'Full name is required';
  }
  const codePointLength = Array.from(String(name).trim()).length;
  if (codePointLength < 2) {
    return 'Please enter your full name';
  }
  if (codePointLength > 100) {
    return 'Full name cannot exceed 100 characters';
  }
  return null;
}

/**
 * Validates new password / passphrase according to the approved policy.
 * Uses Unicode code point length to match backend PostgreSQL/Zod validation.
 * Does NOT silently trim or modify password string.
 */
export function validateNewPassword(password) {
  if (!password) {
    return 'Password is required';
  }
  const codePointLength = Array.from(password).length;
  if (codePointLength < PASSWORD_MIN_LENGTH) {
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters`;
  }
  if (codePointLength > PASSWORD_MAX_LENGTH) {
    return `Password cannot exceed ${PASSWORD_MAX_LENGTH} characters`;
  }
  return null;
}

/**
 * Validates login password (presence check and max bound without new-password min rules).
 */
export function validateLoginPassword(password) {
  if (!password) {
    return 'Password is required';
  }
  if (Array.from(password).length > PASSWORD_MAX_LENGTH) {
    return `Password cannot exceed ${PASSWORD_MAX_LENGTH} characters`;
  }
  return null;
}

/**
 * Validates password confirmation match.
 */
export function validatePasswordConfirmation(password, confirmPassword) {
  if (!confirmPassword) {
    return 'Please confirm your password';
  }
  if (password !== confirmPassword) {
    return 'Passwords do not match';
  }
  return null;
}

/**
 * Validates agreement to Terms of Service and Privacy Policy.
 */
export function validateTermsAgreement(agreed) {
  if (!agreed) {
    return 'You must agree to the Terms of Service and Privacy Policy';
  }
  return null;
}

/**
 * Calculates dynamic password / passphrase strength.
 * Provides helpful guidance indicators without arbitrary character rules.
 *
 * @param {string} password
 * @returns {{ score: number, label: string, color: string, percent: number, checks: Array<{ label: string, met: boolean }> }}
 */
export function calculatePasswordStrength(password = '') {
  const length = password.length;

  const checks = [
    {
      id: 'length',
      label: `At least ${PASSWORD_MIN_LENGTH} characters`,
      met: length >= PASSWORD_MIN_LENGTH,
    },
    {
      id: 'spaces',
      label: 'Allows spaces & multi-word passphrases for easy memorization',
      met: password.includes(' '),
    },
    {
      id: 'extended',
      label: 'Supports long passphrases (up to 128 characters)',
      met: length >= 16,
    },
  ];

  if (length === 0) {
    return {
      score: 0,
      label: 'None',
      color: 'bg-outline-variant',
      percent: 0,
      checks,
    };
  }

  // Under minimum 8 characters: always Too short (score 1), even if it contains spaces
  if (length < PASSWORD_MIN_LENGTH) {
    return {
      score: 1,
      label: 'Too short',
      color: 'bg-error',
      percent: 25,
      checks,
    };
  }

  // 8 to 11 characters: Weak (score 2), regardless of whether it contains spaces
  if (length < 12) {
    return {
      score: 2,
      label: 'Weak',
      color: 'bg-amber-500',
      percent: 50,
      checks,
    };
  }

  // To qualify for Strong passphrase (score 4):
  // Must be at least 16 characters AND contain spaces (multi-word passphrase), OR length >= 20.
  // Short passwords with spaces (e.g. 8-15 characters) are NEVER classified as strong.
  if ((length >= 16 && password.includes(' ')) || length >= 20) {
    return {
      score: 4,
      label: 'Strong passphrase',
      color: 'bg-[#10b981]',
      percent: 100,
      checks,
    };
  }

  // 12 to 15 characters (with or without spaces), or 16-19 characters without spaces: Good (score 3)
  return {
    score: 3,
    label: 'Good',
    color: 'bg-primary-container',
    percent: 75,
    checks,
  };
}

/**
 * Validates password reset or verification token presence and format.
 *
 * @param {string} token
 * @returns {string|null} Error string if invalid, or null if present and well-formed.
 */
export function validateResetToken(token) {
  if (!token || !String(token).trim()) {
    return 'Reset token is missing or has expired';
  }
  if (String(token).trim().length < 8) {
    return 'Invalid reset token format';
  }
  return null;
}

/**
 * Validates work email for forgot password requests.
 */
export function validateForgotPasswordEmail(email) {
  return validateEmail(email);
}

/**
 * Validates complete reset password submission payload.
 */
export function validateResetPasswordForm({ newPassword, confirmPassword, token } = {}) {
  const tokenError = validateResetToken(token);
  if (tokenError) return { isValid: false, error: tokenError, field: 'token' };

  const passwordError = validateNewPassword(newPassword);
  if (passwordError) return { isValid: false, error: passwordError, field: 'newPassword' };

  const confirmError = validatePasswordConfirmation(newPassword, confirmPassword);
  if (confirmError) return { isValid: false, error: confirmError, field: 'confirmPassword' };

  return { isValid: true, error: null, field: null };
}

/**
 * Formats countdown seconds into clean user display string (e.g. 30 -> "30s").
 */
export function formatCountdown(seconds) {
  const s = Math.max(0, parseInt(seconds, 10) || 0);
  return `${s}s`;
}

/**
 * Validates employee invitation token presence and format.
 *
 * Note: Syntactic presence is NOT proof of authorization or invitation validity.
 * Actual cryptographic verification and membership record lookup must be performed
 * server-side by the backend in Phase 2.4.
 *
 * @param {string} token
 * @returns {string|null} Error string if invalid/missing, or null if syntactically valid.
 */
export function validateInvitationToken(token) {
  if (!token || !String(token).trim()) {
    return 'Invitation link is missing or invalid. Please check your link or contact your workspace administrator.';
  }
  if (String(token).trim().length < 8) {
    return 'Invalid invitation token format. Please request a new invitation.';
  }
  return null;
}

/**
 * Validates the complete employee invitation acceptance form payload.
 *
 * Enforces:
 * - Full name presence (min 2 chars)
 * - Password policy (8–128 characters, spaces and Unicode allowed)
 * - Exact matching password confirmation
 * - Explicit agreement to Terms and Privacy Policy (unchecked by default)
 * - Token presence check
 *
 * @param {Object} form
 * @returns {{ isValid: boolean, error: string|null, errors: Object }}
 */
export function validateAcceptInvitationForm({
  fullName = '',
  password = '',
  confirmPassword = '',
  termsAgreed = false,
  token = '',
} = {}) {
  const errors = {};

  const tokenError = validateInvitationToken(token);
  if (tokenError) {
    errors.token = tokenError;
  }

  const nameError = validateFullName(fullName);
  if (nameError) {
    errors.fullName = nameError;
  }

  const passwordError = validateNewPassword(password);
  if (passwordError) {
    errors.password = passwordError;
  }

  const confirmError = validatePasswordConfirmation(password, confirmPassword);
  if (confirmError) {
    errors.confirmPassword = confirmError;
  }

  const termsError = validateTermsAgreement(termsAgreed);
  if (termsError) {
    errors.termsAgreed = termsError;
  }

  const errorKeys = Object.keys(errors);
  const isValid = errorKeys.length === 0;
  const firstError = isValid ? null : errors[errorKeys[0]];

  return {
    isValid,
    error: firstError,
    errors,
  };
}

/**
 * Filters a list of workspaces by case-insensitive name matching.
 *
 * @param {Array<{ id: string|number, name: string, role: string }>} workspaces
 * @param {string} searchQuery
 * @returns {Array} Filtered list of matching workspace objects
 */
export function filterWorkspaces(workspaces = [], searchQuery = '') {
  if (!Array.isArray(workspaces)) return [];
  const q = String(searchQuery || '').trim().toLowerCase();
  if (!q) return [...workspaces];

  return workspaces.filter((ws) => {
    if (!ws || typeof ws.name !== 'string') return false;
    return ws.name.toLowerCase().includes(q);
  });
}

/**
 * Sanitizes and validates internal redirect paths to prevent open redirect vulnerabilities.
 *
 * @param {string} targetUrl - Target path to validate
 * @param {string} defaultPath - Fallback path if invalid (defaults to '/login')
 * @returns {string} Safe relative internal path
 */
export function validateSafeRedirect(targetUrl, defaultPath = '/login') {
  if (!targetUrl || typeof targetUrl !== 'string') return defaultPath;

  const trimmed = targetUrl.trim();

  // Must begin with single forward slash, not '//' (protocol-relative), and not contain scheme (e.g. 'https:', 'javascript:')
  if (
    trimmed.startsWith('/') &&
    !trimmed.startsWith('//') &&
    !trimmed.startsWith('/\\') &&
    !trimmed.includes(':')
  ) {
    return trimmed;
  }

  return defaultPath;
}

const STRICT_AUTH_TOKEN_REGEX = /^[0-9a-f]{64}$/;

/**
 * Validates exact AUTH-TOKEN-001 64-character lowercase hexadecimal token format
 * without trimming or normalization.
 *
 * @param {unknown} token
 * @returns {boolean}
 */
export function isStrictAuthTokenFormat(token) {
  return (
    typeof token === 'string' &&
    token.length === 64 &&
    !/[\s\r\n\0]/.test(token) &&
    STRICT_AUTH_TOKEN_REGEX.test(token)
  );
}
