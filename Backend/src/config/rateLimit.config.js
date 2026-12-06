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
