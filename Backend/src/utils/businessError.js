export const BUSINESS_ERROR_CODES = Object.freeze({
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  FORBIDDEN: 'FORBIDDEN',
  SELF_APPROVAL_FORBIDDEN: 'SELF_APPROVAL_FORBIDDEN',
  INVALID_STATE_TRANSITION: 'INVALID_STATE_TRANSITION',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  WORKSPACE_AUTH_NOT_CONFIGURED: 'WORKSPACE_AUTH_NOT_CONFIGURED',
  INTERNAL_SERVER_ERROR: 'INTERNAL_SERVER_ERROR',
});

/**
 * Sanitized domain error for OpsFlow core business modules.
 * Never embeds credentials, token hashes, stack traces, or raw SQL errors.
 */
export class BusinessError extends Error {
  /**
   * @param {string} code - One of BUSINESS_ERROR_CODES
   * @param {string} message - Safe client-facing error message
   * @param {number} [statusCode=400]
   */
  constructor(code, message, statusCode = 400) {
    super(message);
    this.name = 'BusinessError';
    this.code = code;
    this.statusCode = statusCode;
  }
}
