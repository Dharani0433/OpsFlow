import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { attachDatabasePool } from '@vercel/functions';
import { env } from './env.js';

const { Pool } = pg;

/**
 * PostgreSQL Connection Pool Configuration
 *
 * Timeout Specifications & Distinction:
 * 1. connectionTimeoutMillis (5000ms): Connection acquisition timeout.
 *    Binds the maximum time waiting in queue to acquire an idle client from the pool.
 * 2. statement_timeout (10000ms): Statement execution timeout.
 *    Configured on PostgreSQL engine via pg.Pool options. Aborts any SQL query exceeding
 *    10 seconds with SQLSTATE 57014 (query_canceled).
 * 3. HTTP Readiness Response Deadline (3000ms): Application response deadline.
 *    Binds the HTTP response time of GET /api/ready to 3000ms to satisfy probe requirements.
 *
 * Limitation Note: statement_timeout applies only to active SQL execution inside PostgreSQL.
 * It does not handle every network failure (e.g. half-open TCP connections or OS socket stalls).
 */
export const POOL_CONFIG = {
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
  statement_timeout: 10000, // 10000ms (10 seconds) statement execution timeout
};

/**
 * Resolves bounded runtime pool options from validated environment configuration,
 * preserving canonical local defaults while supporting smaller serverless per-instance
 * pool sizes and extended Neon cold-wake timeouts in production.
 */
export function getEffectivePoolConfig(envConfig = env) {
  return {
    max: envConfig?.DB_POOL_MAX ?? POOL_CONFIG.max,
    idleTimeoutMillis: envConfig?.DB_POOL_IDLE_TIMEOUT_MS ?? POOL_CONFIG.idleTimeoutMillis,
    connectionTimeoutMillis: envConfig?.DB_CONNECT_TIMEOUT_MS ?? POOL_CONFIG.connectionTimeoutMillis,
    statement_timeout: envConfig?.DB_STATEMENT_TIMEOUT_MS ?? POOL_CONFIG.statement_timeout,
  };
}

let vercelPoolHook = attachDatabasePool;

export function setVercelPoolHookForTesting(hookFn) {
  vercelPoolHook = typeof hookFn === 'function' ? hookFn : attachDatabasePool;
}

let poolInstance = null;
let adapterInstance = null;
let prismaInstance = null;

// Lifecycle states: separate draining (HTTP shutdown) from disconnected (DB shutdown)
let draining = false;
let disconnected = false;

// Single-flight in-flight promise references
let inFlightQueryPromise = null;
let inFlightDisconnectPromise = null;

function safeReadStringProp(obj, prop) {
  try {
    const val = obj[prop];
    return typeof val === 'string' ? val : '';
  } catch (_err) {
    return '';
  }
}

function safeReadCodeProp(obj) {
  try {
    const val = obj.code;
    if (typeof val === 'string' || typeof val === 'number') {
      return String(val);
    }
    return '';
  } catch (_err) {
    return '';
  }
}

function safeReadToString(obj) {
  try {
    if (typeof obj.toString !== 'function') {
      return '';
    }
    const str = obj.toString();
    return typeof str === 'string' && str !== '[object Object]' ? str : '';
  } catch (_err) {
    return '';
  }
}

/**
 * Sanitizes database error messages and exceptions using an allowlist approach.
 * Returns safe diagnostic classifications for known errors and a safe generic
 * fallback for all unknown errors, ensuring no credentials, URLs, or table data leak.
 * Resilient against null-prototype objects, throwing getters, and malformed error shapes.
 */
export function sanitizeDatabaseErrorMessage(err) {
  if (!err) return 'Unknown database error';

  let raw = '';
  let code = '';

  if (typeof err === 'string') {
    raw = err;
  } else if (typeof err === 'object') {
    raw = safeReadStringProp(err, 'message') || safeReadToString(err);
    code = safeReadCodeProp(err);
  }

  const lower = raw.toLowerCase();

  // Allowlisted error classifications based on known error codes and standard error patterns
  if (code === '57014' || lower.includes('statement timeout') || lower.includes('57014')) {
    return 'Database statement execution timed out';
  }
  if (lower.includes('authentication failed') || lower.includes('password authentication')) {
    return 'Database authentication failed';
  }
  if (code === 'ECONNREFUSED' || lower.includes('connection refused') || lower.includes('econnrefused')) {
    return 'Database connection refused';
  }
  if (code === 'ETIMEDOUT' || lower.includes('connection timed out') || lower.includes('connect etimedout')) {
    return 'Database connection timed out';
  }
  if (lower.includes('timeout exceeded when fetching a client')) {
    return 'Database connection pool acquisition timed out';
  }
  if (code === 'P2002' || lower.includes('unique constraint')) {
    return 'A resource with this identifier already exists';
  }
  if (code === 'P2025' || lower.includes('record to update not found')) {
    return 'Requested resource not found';
  }
  if (code === 'EADDRINUSE' || lower.includes('eaddrinuse')) {
    return 'Port address already in use';
  }
  if (lower.includes('database is disconnected') || lower.includes('application is draining') || lower.includes('shutting down')) {
    return 'Cannot acquire database client: application is shutting down';
  }
  if (lower.includes('called end on pool more than once')) {
    return 'Database pool already closed';
  }
  if (lower.includes('database verification timed out')) {
    return 'Database connection verification timed out';
  }
  if (lower.includes('database cleanup failed')) {
    return 'Database cleanup failed';
  }

  // Safe generic fallback for ANY unknown error: strictly suppresses all un-allowlisted strings
  return 'Database operation failed';
}

// Query runner strategy using safe tagged template literal $queryRaw
// Allows dependency injection in isolated unit tests
let queryRunner = async (client) => client.$queryRaw`SELECT 1`;
let disconnectHook = null;

/**
 * Injects a custom query runner function for testing database failure scenarios without a live DB.
 */
export function setDatabaseQueryRunner(fn) {
  queryRunner = fn;
}

/**
 * Injects a custom disconnect hook for testing database disconnect failures without a live DB.
 */
export function setDatabaseDisconnectHook(fn) {
  disconnectHook = fn;
}

/**
 * Resets the query runner function to standard tagged template $queryRaw query,
 * resets the disconnect hook, and clears any active in-flight promises between tests.
 */
export function resetDatabaseQueryRunner() {
  queryRunner = async (client) => client.$queryRaw`SELECT 1`;
  disconnectHook = null;
  inFlightQueryPromise = null;
  inFlightDisconnectPromise = null;
}

/**
 * Returns the singleton PostgreSQL connection pool instance.
 * Allows existing instances during request draining, but blocks new creation when draining or disconnected.
 */
export function getPool() {
  if (disconnected) {
    throw new Error('Cannot acquire database pool: database is disconnected');
  }
  if (draining && !poolInstance) {
    throw new Error('Cannot create new database pool: application is draining');
  }

  if (!poolInstance) {
    poolInstance = new Pool({
      connectionString: env.DATABASE_URL,
      ...getEffectivePoolConfig(env),
    });

    if (process.env.VERCEL === '1' || process.env.VERCEL === 'true') {
      vercelPoolHook(poolInstance);
    }

    poolInstance.on('error', (err) => {
      // Prevent unhandled pool errors from terminating the process unexpectedly
      console.error('[Database Pool] Unexpected error on idle client:', sanitizeDatabaseErrorMessage(err));
    });
  }
  return poolInstance;
}

/**
 * Returns the singleton PrismaClient instance configured with PrismaPg adapter.
 * Allows existing instance during request draining, but blocks new creation when draining or disconnected.
 */
export function getPrismaClient() {
  if (disconnected) {
    throw new Error('Cannot acquire database client: database is disconnected');
  }
  if (draining && !prismaInstance) {
    throw new Error('Cannot create new database client: application is draining');
  }

  if (!prismaInstance) {
    const pool = getPool();
    adapterInstance = new PrismaPg(pool);

    // Event-based logging ensures Prisma warnings and errors are sanitized before output
    prismaInstance = new PrismaClient({
      adapter: adapterInstance,
      log: [
        { level: 'warn', emit: 'event' },
        { level: 'error', emit: 'event' },
      ],
    });

    prismaInstance.$on('warn', (e) => {
      console.warn('[Database] Warning:', sanitizeDatabaseErrorMessage(e.message));
    });

    prismaInstance.$on('error', (e) => {
      console.error('[Database] Error:', sanitizeDatabaseErrorMessage(e.message));
    });
  }
  return prismaInstance;
}

/**
 * Reusable Prisma Client proxy.
 * Lazily initializes the client upon first property access so importing the module
 * does not trigger unprompted database connections.
 */
export const prisma = new Proxy(
  {},
  {
    get(_target, prop) {
      const client = getPrismaClient();
      const value = client[prop];
      if (typeof value === 'function') {
        return value.bind(client);
      }
      return value;
    },
  }
);

/**
 * Verifies live database connectivity using a lightweight query.
 * Throws a sanitized error if the database is unreachable.
 */
export async function connectDatabase() {
  const client = getPrismaClient();
  try {
    await queryRunner(client);
  } catch (err) {
    throw new Error(`Database connection verification failed: ${sanitizeDatabaseErrorMessage(err)}`);
  }
}

/**
 * Time-bounded database readiness check for /api/ready.
 *
 * Concurrency & Timeout Strategy:
 * 1. Single-Flight Execution: Concurrent calls share one underlying in-flight query promise.
 * 2. Response Deadline: Each caller enforces a 3000ms response deadline.
 * 3. Timer Cleanup: Caller timeout timers are always cleared when checks complete.
 * 4. Query Retention: The in-flight query reference is NOT released merely because an HTTP
 *    deadline expired. It remains active until the underlying query settles (resolves or rejects),
 *    preventing slow queries from accumulating indefinitely and exhausting pool connections.
 * 5. Cancellation Limitation Note: Promise.race does NOT cancel a database query. It only
 *    abandons the awaiting promise in JavaScript. PostgreSQL statement cancellation requires
 *    server-side statement_timeout (configured in POOL_CONFIG) or pg cancellation packets.
 * 6. Shutdown Safety: Immediately returns false if draining or disconnected, and rechecks
 *    status before returning true.
 * 7. Synchronous Failure Guard: Synchronously thrown errors immediately clear inFlightQueryPromise
 *    and return false without leaving stale promises.
 */
export async function checkDatabaseReadiness() {
  if (draining || disconnected) {
    return false;
  }

  // Reuse existing in-flight check or create a new one safely
  if (!inFlightQueryPromise) {
    let p = null;
    p = (async () => {
      try {
        const client = getPrismaClient();
        await queryRunner(client);
        return true;
      } catch (_err) {
        return false;
      } finally {
        if (p && inFlightQueryPromise === p) {
          inFlightQueryPromise = null;
        }
      }
    })();

    inFlightQueryPromise = p;

    // Ensure synchronous throws also clear inFlightQueryPromise once settled
    p.finally(() => {
      if (inFlightQueryPromise === p) {
        inFlightQueryPromise = null;
      }
    });
  }

  const queryPromise = inFlightQueryPromise;
  let timeoutId = null;

  const timeoutPromise = new Promise((resolve) => {
    timeoutId = setTimeout(() => resolve(false), 3000);
  });

  try {
    const isReady = await Promise.race([queryPromise, timeoutPromise]);

    // Recheck draining/shutdown state before confirming readiness
    if (draining || disconnected) {
      return false;
    }

    return isReady;
  } catch (_err) {
    return false;
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
  }
}

/**
 * Updates application draining status (Step 1 of graceful shutdown).
 * When true, readiness probes immediately return false (503 Service Unavailable),
 * but active in-flight requests may still use the existing database client.
 */
export function setDraining(state = true) {
  draining = Boolean(state);
}

/**
 * Returns whether the application is currently draining HTTP requests.
 */
export function isDraining() {
  return draining;
}

/**
 * Updates application shutdown status.
 * Setting true marks both draining and disconnected states.
 */
export function setShuttingDown(state = true) {
  draining = Boolean(state);
  disconnected = Boolean(state);
}

/**
 * Returns whether the application is currently shutting down or draining.
 */
export function isShuttingDown() {
  return draining || disconnected;
}

/**
 * Returns whether database connections have been disconnected.
 */
export function isDisconnected() {
  return disconnected;
}

/**
 * Gracefully disconnects the Prisma Client and drains the PostgreSQL pool.
 *
 * Resource Ownership & Cleanup Guarantees:
 * 1. Single-flight cleanup: Concurrent disconnect calls share one cleanup operation.
 * 2. Order of Operations: Prisma client is disconnected first, followed by pool draining.
 * 3. Double-Close Prevention: Checks pool.ended before calling pool.end().
 * 4. Client Lifecycle: Once disconnected begins, all client access is blocked.
 * 5. Error Propagation: Cleanup failures are surfaced rather than silently swallowed.
 */
export async function disconnectDatabase() {
  disconnected = true;

  if (inFlightDisconnectPromise) {
    return inFlightDisconnectPromise;
  }

  if (!prismaInstance && !poolInstance && !disconnectHook) {
    return;
  }

  inFlightDisconnectPromise = (async () => {
    const errors = [];
    const clientToDisconnect = prismaInstance;
    const poolToClose = poolInstance;

    // Reset module references immediately to prevent any further operations
    prismaInstance = null;
    poolInstance = null;
    adapterInstance = null;

    if (disconnectHook) {
      try {
        await disconnectHook();
      } catch (err) {
        errors.push(new Error(`Disconnect hook failed: ${sanitizeDatabaseErrorMessage(err)}`));
      }
    }

    if (clientToDisconnect) {
      try {
        await clientToDisconnect.$disconnect();
      } catch (err) {
        errors.push(new Error(`Prisma disconnect failed: ${sanitizeDatabaseErrorMessage(err)}`));
      }
    }

    if (poolToClose && !poolToClose.ended) {
      try {
        await poolToClose.end();
      } catch (err) {
        errors.push(new Error(`Pool draining failed: ${sanitizeDatabaseErrorMessage(err)}`));
      }
    }

    if (errors.length > 0) {
      const combined = errors.map((e) => e.message).join('; ');
      throw new Error(`Database cleanup failed: ${combined}`);
    }
  })().finally(() => {
    inFlightDisconnectPromise = null;
  });

  return inFlightDisconnectPromise;
}

export default prisma;
