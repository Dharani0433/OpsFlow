/**
 * Standard static public error payload returned when any OpsFlow rate limit is exceeded.
 */
export const RATE_LIMIT_ERROR_RESPONSE = Object.freeze({
  success: false,
  code: 'RATE_LIMIT_EXCEEDED',
  message: 'Too many requests. Please try again later.',
});

/**
 * Authoritative fixed-window rate-limit policy for public organization registration:
 * POST /api/auth/register — 5 requests per 15 minutes (900000 ms) per trusted client IP.
 */
export const REGISTRATION_RATE_LIMIT = Object.freeze({
  name: 'auth-registration',
  windowMs: 15 * 60 * 1000, // 900000 ms
  limit: 5,
  ipv6Subnet: 56,
  standardHeaders: 'draft-7',
  message: RATE_LIMIT_ERROR_RESPONSE,
});

/**
 * Fixed-window rate-limit policy for email verification token submission:
 * POST /api/auth/verify-email — 10 requests per 15 minutes per client IP.
 */
export const VERIFY_EMAIL_RATE_LIMIT = Object.freeze({
  name: 'auth-verify-email',
  windowMs: 15 * 60 * 1000,
  limit: 10,
  ipv6Subnet: 56,
  standardHeaders: 'draft-7',
  message: RATE_LIMIT_ERROR_RESPONSE,
});

/**
 * Fixed-window rate-limit policy for verification email resend:
 * POST /api/auth/resend-verification — 5 requests per 15 minutes per client IP.
 */
export const RESEND_VERIFICATION_RATE_LIMIT = Object.freeze({
  name: 'auth-resend-verification',
  windowMs: 15 * 60 * 1000,
  limit: 5,
  ipv6Subnet: 56,
  standardHeaders: 'draft-7',
  message: RATE_LIMIT_ERROR_RESPONSE,
});

/**
 * Fixed-window rate-limit policy for user login attempts:
 * POST /api/auth/login — 10 requests per 15 minutes per client IP.
 */
export const LOGIN_RATE_LIMIT = Object.freeze({
  name: 'auth-login',
  windowMs: 15 * 60 * 1000,
  limit: 10,
  ipv6Subnet: 56,
  standardHeaders: 'draft-7',
  message: RATE_LIMIT_ERROR_RESPONSE,
});

/**
 * Fixed-window rate-limit policy for session logout:
 * POST /api/auth/logout — 30 requests per 15 minutes per client IP.
 */
export const LOGOUT_RATE_LIMIT = Object.freeze({
  name: 'auth-logout',
  windowMs: 15 * 60 * 1000,
  limit: 30,
  ipv6Subnet: 56,
  standardHeaders: 'draft-7',
  message: RATE_LIMIT_ERROR_RESPONSE,
});

/**
 * Fixed-window rate-limit policy for forgot-password initiation:
 * POST /api/auth/forgot-password — 5 requests per 15 minutes per client IP.
 */
export const FORGOT_PASSWORD_RATE_LIMIT = Object.freeze({
  name: 'auth-forgot-password',
  windowMs: 15 * 60 * 1000,
  limit: 5,
  ipv6Subnet: 56,
  standardHeaders: 'draft-7',
  message: RATE_LIMIT_ERROR_RESPONSE,
});

/**
 * Fixed-window rate-limit policy for password reset token submission:
 * POST /api/auth/reset-password — 10 requests per 15 minutes per client IP.
 */
export const RESET_PASSWORD_RATE_LIMIT = Object.freeze({
  name: 'auth-reset-password',
  windowMs: 15 * 60 * 1000,
  limit: 10,
  ipv6Subnet: 56,
  standardHeaders: 'draft-7',
  message: RATE_LIMIT_ERROR_RESPONSE,
});

/**
 * Fixed-window rate-limit policy for public invitation token preview:
 * GET /api/invitations/preview — 20 requests per 15 minutes per client IP.
 */
export const INVITATION_PREVIEW_RATE_LIMIT = Object.freeze({
  name: 'invitations-preview',
  windowMs: 15 * 60 * 1000,
  limit: 20,
  ipv6Subnet: 56,
  standardHeaders: 'draft-7',
  message: RATE_LIMIT_ERROR_RESPONSE,
});

/**
 * Fixed-window rate-limit policy for invitation acceptance:
 * POST /api/invitations/accept* — 10 requests per 15 minutes per client IP.
 */
export const INVITATION_ACCEPT_RATE_LIMIT = Object.freeze({
  name: 'invitations-accept',
  windowMs: 15 * 60 * 1000,
  limit: 10,
  ipv6Subnet: 56,
  standardHeaders: 'draft-7',
  message: RATE_LIMIT_ERROR_RESPONSE,
});

/**
 * Fixed-window rate-limit policy for authenticated invitation management:
 * POST/GET /api/invitations* — 20 requests per 15 minutes per client IP.
 */
export const INVITATION_MANAGE_RATE_LIMIT = Object.freeze({
  name: 'invitations-manage',
  windowMs: 15 * 60 * 1000,
  limit: 20,
  ipv6Subnet: 56,
  standardHeaders: 'draft-7',
  message: RATE_LIMIT_ERROR_RESPONSE,
});

/**
 * Fixed-window rate-limit policy for authenticated workspace discovery & selection:
 * GET/POST /api/workspaces* — 60 requests per 15 minutes per client IP.
 */
export const WORKSPACE_RATE_LIMIT = Object.freeze({
  name: 'workspaces-access',
  windowMs: 15 * 60 * 1000,
  limit: 60,
  ipv6Subnet: 56,
  standardHeaders: 'draft-7',
  message: RATE_LIMIT_ERROR_RESPONSE,
});

/**
 * Fixed-window rate-limit policy for authenticated business modules & dashboards:
 * /api/team, /api/issues, /api/incidents, /api/notifications, /api/dashboards — 200 req / 15 min per IP.
 */
export const BUSINESS_API_RATE_LIMIT = Object.freeze({
  name: 'business-api-access',
  windowMs: 15 * 60 * 1000,
  limit: 200,
  ipv6Subnet: 56,
  standardHeaders: 'draft-7',
  message: RATE_LIMIT_ERROR_RESPONSE,
});

/**
 * Fixed-window rate-limit policy for authenticated session status check:
 * GET /api/auth/me — 120 requests per 15 minutes per IP.
 */
export const SESSION_ME_RATE_LIMIT = Object.freeze({
  name: 'auth-session-me',
  windowMs: 15 * 60 * 1000,
  limit: 120,
  ipv6Subnet: 56,
  standardHeaders: 'draft-7',
  message: RATE_LIMIT_ERROR_RESPONSE,
});

/**
 * Fixed-window rate-limit policy for Google OAuth start, callback, and pending actions:
 * /api/auth/google/*, /api/auth/reauth/*, /api/auth/account/password — 20 req / 15 min per IP.
 */
export const GOOGLE_AUTH_RATE_LIMIT = Object.freeze({
  name: 'auth-google-oauth',
  windowMs: 15 * 60 * 1000,
  limit: 20,
  ipv6Subnet: 56,
  standardHeaders: 'draft-7',
  message: RATE_LIMIT_ERROR_RESPONSE,
});
