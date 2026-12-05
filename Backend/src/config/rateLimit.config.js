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
