/**
 * ============================================================================
 * OpsFlow Shared Session Revocation Service (AUTH-SESSION-001)
 * ============================================================================
 *
 * Provides transaction-scoped session revocation (`revokeAllUserSessions`) and
 * consistent per-user concurrency locking (`lockUserRowForAuth`) shared across
 * login, logout, password reset, and security remediation workflows.
 */

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const SESSION_ERROR_CODES = Object.freeze({
  INVALID_ARGUMENT: 'SESSION_INVALID_ARGUMENT',
  REVOCATION_FAILED: 'SESSION_REVOCATION_FAILED',
});

export class SessionServiceError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {number} [statusCode=400]
   */
  constructor(code, message, statusCode = 400) {
    super(message);
    this.name = 'SessionServiceError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

function assertValidUserId(userId) {
  if (typeof userId !== 'string' || !UUID_REGEX.test(userId)) {
    throw new SessionServiceError(
      SESSION_ERROR_CODES.INVALID_ARGUMENT,
      'A valid user ID (UUID) is required',
      400
    );
  }
}

function assertTransactionClient(tx, { requireRawLock = false } = {}) {
  if (
    !tx ||
    typeof tx !== 'object' ||
    !tx.session ||
    typeof tx.session.updateMany !== 'function' ||
    typeof tx.$connect === 'function' ||
    typeof tx.$disconnect === 'function'
  ) {
    throw new SessionServiceError(
      SESSION_ERROR_CODES.INVALID_ARGUMENT,
      'A transaction-scoped Prisma client (tx) is required',
      400
    );
  }

  if (requireRawLock && typeof tx.$queryRaw !== 'function') {
    throw new SessionServiceError(
      SESSION_ERROR_CODES.INVALID_ARGUMENT,
      'Transaction client must support row-level locking via $queryRaw',
      400
    );
  }
}

/**
 * Acquires an exclusive PostgreSQL row-level lock (`FOR UPDATE`) on `users` for a single
 * user inside an enclosing database transaction. Coordinates login session creation and
 * password-reset session revocation so a login using an outdated password hash cannot
 * create a valid unrevoked session after a concurrent password reset.
 *
 * @param {Object} tx - Transaction-scoped Prisma client
 * @param {string} userId - User UUID
 */
export async function lockUserRowForAuth(tx, userId) {
  assertValidUserId(userId);
  assertTransactionClient(tx, { requireRawLock: true });

  await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${userId}::uuid FOR UPDATE`;
}

/**
 * Revokes all unrevoked sessions (`revokedAt === null`) belonging to `userId`
 * inside the supplied Prisma transaction-scoped client (`tx`).
 *
 * Invariants (AUTH-SESSION-001):
 * - Uses the supplied `tx` directly; NEVER opens a nested transaction.
 * - Revokes active, other-device, and expired unrevoked sessions (`revokedAt: null`).
 * - Preserves existing `revokedAt` timestamps on previously revoked sessions.
 * - Never affects sessions belonging to other users.
 * - Zero matching sessions succeeds cleanly and returns `{ count: 0 }`.
 * - Invalid arguments and database errors reject and propagate to the enclosing transaction.
 *
 * @param {string} userId - Target user UUID
 * @param {Object} options
 * @param {Date} [options.revokedAt] - Revocation timestamp (defaults to `new Date()`)
 * @param {Object} options.tx - Enclosing Prisma transaction client
 * @returns {Promise<{ count: number }>}
 */
export async function revokeAllUserSessions(userId, options = {}) {
  assertValidUserId(userId);

  if (!options || typeof options !== 'object') {
    throw new SessionServiceError(
      SESSION_ERROR_CODES.INVALID_ARGUMENT,
      'Revocation options object containing tx is required',
      400
    );
  }

  const { revokedAt = new Date(), tx } = options;
  assertTransactionClient(tx);

  if (!(revokedAt instanceof Date) || Number.isNaN(revokedAt.getTime())) {
    throw new SessionServiceError(
      SESSION_ERROR_CODES.INVALID_ARGUMENT,
      'revokedAt must be a valid Date instance',
      400
    );
  }

  const result = await tx.session.updateMany({
    where: {
      userId,
      revokedAt: null,
    },
    data: {
      revokedAt,
    },
  });

  if (!result || typeof result.count !== 'number') {
    throw new SessionServiceError(
      SESSION_ERROR_CODES.REVOCATION_FAILED,
      'Unexpected session revocation response',
      500
    );
  }

  return { count: result.count };
}
