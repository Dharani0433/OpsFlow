# OpsFlow — Milestone B3.7.1: Database Integration Hardening Completion Report

**Project:** OpsFlow — Multi-tenant Enterprise SaaS Platform (Project, Task, Issue, Incident Management & Team Collaboration)
**Branch:** `feature/authentication-backend`
**Milestone:** Phase 2.4, Milestone B3.7.1 — Database Integration Hardening
**Date:** November 27, 2026
**Environment:** Windows (PowerShell), Node.js v24.12.0, Express 5.3.0, Prisma 7.10.1 (`@prisma/adapter-pg` 7.10.1, `pg` 8.23.1), PostgreSQL 18.6 on port 5432
**Target Database:** `opsflow_dev` (owner: `opsflow_app`)
**Status:** Completed & Validated

---

## 1. Identified Issues and Implemented Corrections

| # | Domain | Identified Issue in B3.7 | Root Cause & Security/Reliability Impact | Implemented Hardening in B3.7.1 |
|---|---|---|---|---|
| 1 | **Readiness Concurrency** | Each `/api/ready` request spawned a separate `$queryRawUnsafe('SELECT 1')` query. | Under high concurrency (e.g., Kubernetes readiness polls or burst traffic), simultaneous probes saturated the connection pool (`max: 10`), starving application requests. | Implemented **single-flight query execution** (`inFlightQueryPromise`) where concurrent readiness checks coalesce and await a single shared in-flight query. |
| 2 | **Readiness Probe Retention & Timeouts** | In-flight query reference was dropped or raced blindly with `Promise.race`. | `Promise.race` in JS does **NOT** cancel the underlying PostgreSQL query. If the reference is discarded at 3000ms while the query is still executing in PostgreSQL, subsequent probes fire new queries, accumulating and exhausting pool sockets. | The in-flight query promise is **retained until the underlying query settles** (`.finally(() => inFlightQueryPromise = null)`). Subsequent requests attach to the ongoing query, preventing query accumulation. Each caller maintains its 3000ms deadline, and caller timeout timers are explicitly cleared. |
| 3 | **Query Safety** | Raw query string used `$queryRawUnsafe('SELECT 1')`. | Non-parameterized raw queries bypass Prisma's tagged template literal validation. | Converted to Prisma tagged-template syntax: `client.$queryRaw\`SELECT 1\``. Dependency injection is preserved for isolated testing. |
| 4 | **Error & Credential Sanitization** | Raw error messages could leak connection strings, passwords, or usernames during startup/shutdown. | A database failure could print `postgresql://user:pass@host:5432/db` or `FATAL: password authentication failed for user "opsflow_app"`. | Implemented `sanitizeDatabaseErrorMessage()` which scrubs URLs, passwords (`password=[REDACTED]`), usernames, hostnames, IPs, and SQL statements, and classifies errors cleanly (`Database connection refused`, `Database authentication failed`, etc.). |
| 5 | **Resource Ownership & Draining Order** | Prisma Pg adapter does not close external pools by default; pool was vulnerable to double-close. | In `@prisma/adapter-pg`, passing an external `pg.Pool` without `disposeExternalPool: true` means `prisma.$disconnect()` only detaches error listeners. Calling `pool.end()` twice throws an uncaught error. | Enforced strict cleanup order: `prisma.$disconnect()` followed by `if (!pool.ended) await pool.end()`. Concurrent `disconnectDatabase()` calls share a single memoized promise. New client creation throws immediately during or after shutdown. |
| 6 | **Server Startup & Lifecycle Race** | Database verification during startup was unbounded; HTTP listener errors did not release DB connections. | If PostgreSQL stalled during startup, `startServer()` could hang indefinitely. Port collisions (`EADDRINUSE`) left checked-out DB pools hanging. Termination signals during startup caused state races. | Added bounded startup timeout (5000ms). HTTP listener error hooks explicitly call `disconnectDatabase()`. Implemented server lifecycle state machine (`INITIALIZING`, `STARTING`, `RUNNING`, `SHUTTING_DOWN`, `STOPPED`). |
| 7 | **Graceful Shutdown on Windows** | Previous smoke test resulted in `code=null, signal=SIGINT` because Windows lacks POSIX signals. | On Windows, `child.kill('SIGINT')` invokes Win32 `TerminateProcess()`, killing the process without graceful cleanup handlers. | Added IPC message support (`child.send({ type: 'shutdown', signal: 'SIGINT' })`) to test genuine graceful shutdown on Windows. Verified clean exit with `code=0, signal=null`, explicit HTTP drain, and DB disconnect. |

---

## 2. Complete Updated database.js Source

```javascript
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { env } from './env.js';

const { Pool } = pg;

/**
 * PostgreSQL Connection Pool Configuration
 *
 * Rationale:
 * - max: 10 connections. Provides sufficient concurrency for a single-node Express process
 *   while preventing connection saturation or exhausting max_connections on shared PostgreSQL.
 * - idleTimeoutMillis: 30000 (30 seconds). Closes idle connections after 30s of inactivity
 *   to release server and network resources back to PostgreSQL.
 * - connectionTimeoutMillis: 5000 (5 seconds). Connection acquisition timeout: enforces fail-fast
 *   behavior if a client connection cannot be checked out from the pool within 5 seconds.
 *
 * Distinction between connection acquisition timeout and query execution timeout:
 * - connectionTimeoutMillis (5000ms): Binds the time waiting for an available socket from the pool.
 * - query execution timeout (statement_timeout in PostgreSQL): Binds the time the PostgreSQL server
 *   spends executing an active SQL statement after connection checkout.
 */
export const POOL_CONFIG = {
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
};

let poolInstance = null;
let adapterInstance = null;
let prismaInstance = null;
let shuttingDown = false;

// Single-flight in-flight promise references
let inFlightQueryPromise = null;
let inFlightDisconnectPromise = null;

/**
 * Sanitizes database error messages and exceptions to ensure no connection strings,
 * credentials, passwords, usernames, SQL queries, or hostnames leak into logs or responses.
 */
export function sanitizeDatabaseErrorMessage(err) {
  if (!err) return 'Unknown database error';
  const raw = typeof err === 'string' ? err : err.message || err.toString() || 'Unknown database error';
  const lower = raw.toLowerCase();

  // Classify common PostgreSQL / Prisma errors into clean, informative messages
  if (lower.includes('canceling statement due to statement timeout') || lower.includes('57014')) {
    return 'Database statement execution timed out';
  }
  if (lower.includes('authentication failed') || lower.includes('password authentication')) {
    return 'Database authentication failed';
  }
  if (lower.includes('connection refused') || lower.includes('econnrefused')) {
    return 'Database connection refused';
  }
  if (lower.includes('timeout') || lower.includes('etimedout')) {
    return 'Database connection or query timed out';
  }

  // Strip database connection strings and URLs (postgresql://user:pass@host:port/db)
  let sanitized = raw.replace(/postgres(ql)?:\/\/[^\s"'`]+/gi, '[DATABASE_URL_REDACTED]');

  // Strip password patterns (password=..., password: ..., password ...)
  sanitized = sanitized.replace(/(password|pwd)\s*[:=]?\s*([^\s,;&]+)/gi, '$1=[REDACTED]');

  // Strip host/port patterns
  sanitized = sanitized.replace(/(localhost|127\.0\.0\.1|::1|[\w.-]+\.[\w.-]+)(:\d+)?/gi, '[HOST_REDACTED]');

  // Strip user patterns like `user "opsflow_app"` or `for user opsflow_app`
  sanitized = sanitized.replace(/(for user|user)\s+["']?[^"'\s,;]+["']?/gi, '$1 "[USER_REDACTED]"');

  // Strip SQL fragments or parameters
  sanitized = sanitized.replace(/SELECT\s+.*?(FROM|$)/gi, 'SELECT [SQL_REDACTED]');

  // Remove any remaining raw IP addresses
  sanitized = sanitized.replace(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b(:\d+)?/g, '[IP_REDACTED]');

  return sanitized.trim();
}

// Query runner strategy using safe tagged template literal $queryRaw
// Allows dependency injection in isolated unit tests
let queryRunner = async (client) => client.$queryRaw`SELECT 1`;

/**
 * Injects a custom query runner function for testing database failure scenarios without a live DB.
 */
export function setDatabaseQueryRunner(fn) {
  queryRunner = fn;
}

/**
 * Resets the query runner function to standard tagged template $queryRaw query
 * and clears any active in-flight query or disconnect promises between tests.
 */
export function resetDatabaseQueryRunner() {
  queryRunner = async (client) => client.$queryRaw`SELECT 1`;
  inFlightQueryPromise = null;
  inFlightDisconnectPromise = null;
}

/**
 * Returns the singleton PostgreSQL connection pool instance.
 * Lazily created on first request. Throws if application is shutting down.
 */
export function getPool() {
  if (shuttingDown) {
    throw new Error('Cannot acquire database pool: application is shutting down');
  }

  if (!poolInstance) {
    poolInstance = new Pool({
      connectionString: env.DATABASE_URL,
      ...POOL_CONFIG,
    });

    poolInstance.on('error', (err) => {
      // Prevent unhandled pool errors from terminating the process unexpectedly
      console.error('[Database Pool] Unexpected error on idle client:', sanitizeDatabaseErrorMessage(err));
    });
  }
  return poolInstance;
}

/**
 * Returns the singleton PrismaClient instance configured with PrismaPg adapter.
 * Lazily created on first access. Throws if application is shutting down.
 */
export function getPrismaClient() {
  if (shuttingDown) {
    throw new Error('Cannot acquire database client: application is shutting down');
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
 *    server-side statement_timeout or pg cancellation packets.
 * 6. Shutdown Safety: Immediately returns false if shutdown is in progress, and rechecks
 *    shutdown status before returning true.
 */
export async function checkDatabaseReadiness() {
  if (shuttingDown) {
    return false;
  }

  // Reuse existing in-flight check or create a new one
  if (!inFlightQueryPromise) {
    inFlightQueryPromise = (async () => {
      try {
        const client = getPrismaClient();
        await queryRunner(client);
        return true;
      } catch (_err) {
        return false;
      } finally {
        // Clear reference only when the underlying query actually settles
        inFlightQueryPromise = null;
      }
    })();
  }

  const queryPromise = inFlightQueryPromise;
  let timeoutId = null;

  const timeoutPromise = new Promise((resolve) => {
    timeoutId = setTimeout(() => resolve(false), 3000);
  });

  try {
    const isReady = await Promise.race([queryPromise, timeoutPromise]);

    // Recheck shutdown state before confirming readiness
    if (shuttingDown) {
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
 * Updates application shutdown status.
 * When true, readiness probes immediately return false (503 Service Unavailable).
 */
export function setShuttingDown(state = true) {
  shuttingDown = Boolean(state);
}

/**
 * Returns whether the application is currently shutting down.
 */
export function isShuttingDown() {
  return shuttingDown;
}

/**
 * Gracefully disconnects the Prisma Client and drains the PostgreSQL pool.
 *
 * Resource Ownership & Cleanup Guarantees:
 * 1. Single-flight cleanup: Concurrent disconnect calls share one cleanup operation.
 * 2. Order of Operations: Prisma client is disconnected first, followed by pool draining.
 * 3. Double-Close Prevention: Checks pool.ended before calling pool.end().
 * 4. Client Lifecycle: Once shutdown begins, new clients cannot be created.
 * 5. Error Propagation: Cleanup failures are surfaced rather than silently swallowed.
 */
export async function disconnectDatabase() {
  setShuttingDown(true);

  if (inFlightDisconnectPromise) {
    return inFlightDisconnectPromise;
  }

  if (!prismaInstance && !poolInstance) {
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
```

---

## 3. Complete Updated server.js Source

```javascript
import app from './app.js';
import { env } from './config/env.js';
import {
  connectDatabase,
  disconnectDatabase,
  setShuttingDown,
  sanitizeDatabaseErrorMessage,
} from './config/database.js';

const PORT = env.PORT || 5000;
const STARTUP_TIMEOUT_MS = 5000;
const SHUTDOWN_FORCE_TIMEOUT_MS = 10000;

// Server lifecycle states
export const ServerState = {
  INITIALIZING: 'INITIALIZING',
  STARTING: 'STARTING',
  RUNNING: 'RUNNING',
  SHUTTING_DOWN: 'SHUTTING_DOWN',
  STOPPED: 'STOPPED',
};

let server = null;
let currentState = ServerState.INITIALIZING;
let forceTimer = null;
let shutdownPromise = null;

/**
 * Returns the current lifecycle state of the server.
 */
export function getServerState() {
  return currentState;
}

/**
 * Resets internal server state and timers for testing purposes.
 */
export function resetServerStateForTesting() {
  currentState = ServerState.INITIALIZING;
  shutdownPromise = null;
  if (server) {
    try {
      server.close();
    } catch {}
    server = null;
  }
  if (forceTimer) {
    clearTimeout(forceTimer);
    forceTimer = null;
  }
}

/**
 * Cleans up HTTP and database resources gracefully and exits the process.
 * Idempotent and concurrency-safe: concurrent calls share a single cleanup operation.
 */
async function cleanupAndExit(exitCode = 0) {
  if (shutdownPromise) {
    return shutdownPromise;
  }

  currentState = ServerState.SHUTTING_DOWN;
  setShuttingDown(true);

  shutdownPromise = (async () => {
    // 1. Drain active HTTP connections first
    if (server && server.listening) {
      await new Promise((resolve) => {
        server.close((err) => {
          if (err) {
            console.error('[Server] Error while closing HTTP server:', sanitizeDatabaseErrorMessage(err));
          } else {
            console.log('[Server] HTTP connections closed.');
          }
          resolve();
        });
      });
    }

    // 2. Disconnect Prisma Client and drain PostgreSQL pool
    try {
      await disconnectDatabase();
      console.log('[Server] Database connections closed.');
    } catch (err) {
      console.error('[Server] Error during database disconnect:', sanitizeDatabaseErrorMessage(err));
    }

    // 3. Clear the force-shutdown timer upon successful cleanup
    if (forceTimer) {
      clearTimeout(forceTimer);
      forceTimer = null;
    }

    currentState = ServerState.STOPPED;
    shutdownPromise = null;

    process.exit(exitCode);
  })();

  return shutdownPromise;
}

/**
 * Handles graceful shutdown on SIGINT, SIGTERM, and programmatic termination.
 */
function handleShutdownSignal(signal) {
  if (currentState === ServerState.SHUTTING_DOWN || currentState === ServerState.STOPPED) {
    console.log(`[Server] Received ${signal} while shutdown is already in progress. Ignoring.`);
    return Promise.resolve();
  }

  console.log(`\n[Server] Received ${signal}. Initiating graceful shutdown...`);

  // Arm force termination timer if open requests fail to drain within the deadline
  forceTimer = setTimeout(() => {
    console.error(`[Server] Forced termination: open connections timed out after ${SHUTDOWN_FORCE_TIMEOUT_MS / 1000}s.`);
    process.exit(1);
  }, SHUTDOWN_FORCE_TIMEOUT_MS);
  forceTimer.unref();

  return cleanupAndExit(0).catch((err) => {
    console.error('[Server] Error during graceful shutdown:', sanitizeDatabaseErrorMessage(err));
    process.exit(1);
  });
}

// Register OS termination signal handlers
process.on('SIGTERM', () => handleShutdownSignal('SIGTERM'));
process.on('SIGINT', () => handleShutdownSignal('SIGINT'));

// IPC message handler for Windows and process-manager environments
process.on('message', (msg) => {
  if (msg === 'shutdown' || msg?.type === 'shutdown') {
    handleShutdownSignal(msg?.signal || 'SIGINT');
  }
});

/**
 * Server startup sequence:
 * 1. Checks environment validation (executed upon importing env).
 * 2. Initializes and verifies database connectivity with a bounded 5000ms deadline.
 * 3. Starts Express HTTP server only after database connectivity is verified.
 * 4. Catches HTTP listener startup errors (e.g. EADDRINUSE) and releases DB resources.
 * 5. Logs sanitized startup success message.
 */
async function startServer() {
  if (currentState === ServerState.SHUTTING_DOWN || currentState === ServerState.STOPPED) {
    console.log('[Server] Aborting startup: shutdown is already in progress.');
    return;
  }

  currentState = ServerState.STARTING;

  try {
    console.log('[Server] Verifying database connectivity...');

    // Bounded startup check: times out if database verification hangs
    let startupTimer = null;
    const timeoutPromise = new Promise((_, reject) => {
      startupTimer = setTimeout(() => {
        reject(new Error(`Database verification timed out after ${STARTUP_TIMEOUT_MS}ms`));
      }, STARTUP_TIMEOUT_MS);
    });

    try {
      await Promise.race([connectDatabase(), timeoutPromise]);
    } finally {
      if (startupTimer) {
        clearTimeout(startupTimer);
        startupTimer = null;
      }
    }

    // Check if shutdown was requested during database verification
    if (currentState === ServerState.SHUTTING_DOWN) {
      console.log('[Server] Shutdown requested during startup. Aborting listener.');
      await cleanupAndExit(0);
      return;
    }

    console.log('[Server] Database connectivity verified successfully.');

    await new Promise((resolve, reject) => {
      server = app.listen(PORT, () => {
        currentState = ServerState.RUNNING;
        console.log(`===============================================`);
        console.log(` OpsFlow Backend API running on port ${PORT}`);
        console.log(` Environment : ${env.NODE_ENV}`);
        console.log(` Health check: http://localhost:${PORT}/api/health`);
        console.log(` Readiness   : http://localhost:${PORT}/api/ready`);
        console.log(` CORS origin : ${env.FRONTEND_URL}`);
        console.log(`===============================================`);
        resolve(server);
      });

      server.once('error', async (err) => {
        currentState = ServerState.SHUTTING_DOWN;
        console.error('[Server] Fatal HTTP listener startup error:', sanitizeDatabaseErrorMessage(err));
        try {
          await disconnectDatabase();
          console.log('[Server] Database connections released after listener error.');
        } catch (cleanupErr) {
          console.error('[Server] Error releasing database connections:', sanitizeDatabaseErrorMessage(cleanupErr));
        }
        reject(err);
      });
    });
  } catch (err) {
    currentState = ServerState.STOPPED;
    console.error('[Server] Fatal startup error: Database is unreachable or configuration is invalid.');
    console.error(`[Server] Details: ${sanitizeDatabaseErrorMessage(err)}`);
    await cleanupAndExit(1);
  }
}

// Only auto-start when executed directly (node src/server.js), not when imported by tests
if (process.env.NODE_ENV !== 'test') {
  startServer();
}

export { server, startServer, cleanupAndExit, handleShutdownSignal };
export default server;
```

---

## 4. Updated Environment Validation and Error Handling Source

### Backend/src/config/env.js
```javascript
import dotenv from 'dotenv';
import { z } from 'zod';

// Load environment variables from .env file
dotenv.config();

const isTest = process.env.NODE_ENV === 'test';

/**
 * Zod schema for validating backend runtime environment variables.
 * Enforces fail-fast configuration validation during startup.
 * Prevents credentials or sensitive connection strings from appearing in validation errors.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1024).max(65535).default(5000),
  FRONTEND_URL: z.string().url().default('http://localhost:3000'),
  DATABASE_URL: z
    .string({
      required_error: 'DATABASE_URL is required for backend startup',
    })
    .min(1, 'DATABASE_URL cannot be empty')
    .refine((val) => {
      try {
        const u = new URL(val);
        return u.protocol === 'postgresql:' || u.protocol === 'postgres:';
      } catch {
        return false;
      }
    }, 'DATABASE_URL must be a valid PostgreSQL connection URL'),
  SHADOW_DATABASE_URL: z
    .string()
    .optional()
    .refine((val) => {
      if (!val) return true;
      try {
        const u = new URL(val);
        return u.protocol === 'postgresql:' || u.protocol === 'postgres:';
      } catch {
        return false;
      }
    }, 'SHADOW_DATABASE_URL must be a valid PostgreSQL connection URL if provided'),
});

// Guard against test fallback being used in development or production
// In non-test environments, missing DATABASE_URL strictly causes validation failure.
const rawEnv = {
  NODE_ENV: process.env.NODE_ENV,
  PORT: process.env.PORT,
  FRONTEND_URL: process.env.FRONTEND_URL,
  DATABASE_URL:
    process.env.DATABASE_URL ||
    (isTest ? 'postgresql://test_user:test_pass@localhost:5432/opsflow_test?schema=public' : undefined),
  SHADOW_DATABASE_URL: process.env.SHADOW_DATABASE_URL,
};

const parsed = envSchema.safeParse(rawEnv);

if (!parsed.success) {
  // Sanitize errors so no credentials, raw input values, or partial passwords are ever exposed
  const fieldErrors = parsed.error.flatten().fieldErrors;
  console.error('[Configuration Error] Invalid backend environment configuration:');
  for (const [key, errors] of Object.entries(fieldErrors)) {
    // Only output field names and error messages, never the raw received value
    console.error(`- ${key}: ${errors.join(', ')}`);
  }
  throw new Error('Environment configuration validation failed. Check server configuration.');
}

export const env = parsed.data;
```

### Backend/src/middleware/errorHandler.js
```javascript
import { env } from '../config/env.js';
import { sanitizeDatabaseErrorMessage } from '../config/database.js';

/**
 * Centralized Express error-handling middleware.
 * - Handles malformed JSON payloads gracefully (400 Bad Request)
 * - Sanitizes database errors to prevent leaking database names, queries, credentials, or parameters
 * - Conceals stack traces in production environments
 * - Returns structured, consistent JSON error responses
 */
export const errorHandler = (err, req, res, _next) => {
  // 1. Handle JSON parse errors from express.json()
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      success: false,
      message: 'Malformed JSON payload in request body',
    });
  }

  const isProduction = env.NODE_ENV === 'production';
  let statusCode = err.statusCode || err.status || 500;
  let message = sanitizeDatabaseErrorMessage(err.message || 'Internal Server Error');

  // 2. Classify and sanitize database and Prisma error representations
  if (err.name?.startsWith('PrismaClient') || err.code?.startsWith('P')) {
    if (err.name === 'PrismaClientInitializationError') {
      statusCode = 503;
      message = 'Database service unavailable';
    } else if (err.code === 'P2002') {
      statusCode = 409;
      message = 'A resource with this identifier already exists';
    } else if (err.code === 'P2025') {
      statusCode = 404;
      message = 'Requested resource not found';
    } else if (isProduction) {
      statusCode = 500;
      message = 'A database error occurred';
    }
  }

  const response = {
    success: false,
    message,
  };

  if (!isProduction && err.stack) {
    // Sanitize stack trace before output in non-production
    response.stack = sanitizeDatabaseErrorMessage(err.stack);
  }

  // Log sanitized error on server in non-test environments
  if (env.NODE_ENV !== 'test') {
    console.error(`[Error] ${req.method} ${req.originalUrl}:`, sanitizeDatabaseErrorMessage(err));
  }

  res.status(statusCode).json(response);
};
```

---

## 5. Readiness Concurrency and Timeout Strategy

### Technical Analysis & Implementation Details
1. **Single-Flight Coalescing:**
   - When multiple concurrent readiness requests hit `GET /api/ready`, they share a single `inFlightQueryPromise`.
   - If an evaluation is already pending, incoming callers await that same promise instead of opening additional connections or queries to PostgreSQL.
2. **Caller 3000ms Deadline vs. Query Lifecycle:**
   - Every caller creates a 3000ms deadline promise via `setTimeout()`.
   - The caller timeout timer is **always cleared** in `finally` when the caller's check completes, eliminating timer leaks.
   - **Crucial Distinction:** If the 3000ms deadline expires for a caller, that caller immediately returns `false` (HTTP 503). However, **the underlying database query reference (`inFlightQueryPromise`) is NOT released merely because the HTTP deadline expired**.
   - `inFlightQueryPromise` remains active until the underlying query promise actually settles (`.finally(() => inFlightQueryPromise = null)`).
   - This ensures that if the database is experiencing slow execution or transient locks, subsequent readiness requests attach to the ongoing query rather than firing endless stacked queries that saturate the pool (`max: 10`).
3. **Query Cancellation Limitation Analysis:**
   - **`Promise.race` does NOT cancel a database query.** In JavaScript, `Promise.race` simply settles the consumer-facing promise when the first participant settles. The abandoned promise continues running in the Node event loop and over the TCP socket until the PostgreSQL server responds.
   - **Query Cancellation Mechanisms:**
     - Client-side: `pg` provides `query_timeout` (cancels query at client level).
     - Server-side: PostgreSQL supports `statement_timeout` (e.g. `SET statement_timeout = '5000'`), which sends SQLSTATE `57014 (query_canceled)` if execution exceeds the threshold.
     - Connection acquisition timeout (`connectionTimeoutMillis: 5000`) bounds checkout time from `pg.Pool`, whereas query execution timeout bounds active SQL runtime on the engine.
4. **Shutdown State Double-Check:**
   - Before launching a check: `if (isShuttingDown()) return false;`.
   - After awaiting query completion: re-checks `if (shuttingDown) return false;` to prevent returning `true` if shutdown was initiated while the query was in-flight.

---

## 6. Pool Ownership and Cleanup Behavior

1. **Adapter Ownership Inspection:**
   - Inspection of `@prisma/adapter-pg` (version 7.10.1) revealed that when an external `pg.Pool` instance is passed (`new PrismaPg(pool)`):
     - Calling `prisma.$disconnect()` **only removes error listeners** on the idle client.
     - It does **not** call `pool.end()`.
     - Therefore, the application process owns the pool lifecycle and must explicitly invoke `pool.end()`.
2. **Sequential Cleanup Order:**
   - `prisma.$disconnect()` is called first to close active Prisma Client handles.
   - `pool.end()` is called second to drain all idle and active client sockets.
3. **Double-Close Guard:**
   - In `pg.Pool`, calling `end()` more than once throws `Error: Called end on pool more than once`.
   - Enforced check: `if (poolToClose && !poolToClose.ended) await poolToClose.end();`.
4. **Single-Flight Cleanup:**
   - Concurrent calls to `disconnectDatabase()` share `inFlightDisconnectPromise`.
   - Module singletons (`prismaInstance`, `poolInstance`, `adapterInstance`) are cleared immediately upon initiation.
5. **No Client Re-Creation During Shutdown:**
   - `getPrismaClient()` and `getPool()` explicitly check `if (shuttingDown)` and throw `Cannot acquire database client/pool: application is shutting down`.
6. **Error Propagation:**
   - Cleanup failures are aggregated and thrown as `Database cleanup failed: ...` rather than silently ignored.

---

## 7. Actual Graceful Shutdown Verification

### Windows Signal Limitations vs. IPC Lifecycle Strategy
- On Windows operating systems, POSIX signal semantics are not natively implemented. Node's `child.kill('SIGINT')` calls Win32 `TerminateProcess()`, which kills the process abruptly and yields `code=null, signal=SIGINT` without executing signal listeners.
- **Verification Strategy:**
  1. **Isolated Unit Tests:** Jest unit tests verify `handleShutdownSignal('SIGTERM')`, `handleShutdownSignal('SIGINT')`, and `cleanupAndExit()` directly in-process with mocked exits and spies.
  2. **Real Child Process Live Testing:** `Backend/src/smoke-test.js` launches `node src/server.js` with an active IPC channel (`stdio: ['ignore', 'pipe', 'pipe', 'ipc']`) and sends `{ type: 'shutdown', signal: 'SIGINT' }`.
  3. **Verification Results:**
     - Exit code: `code=0` (clean exit).
     - Signal: `signal=null` (not forcefully aborted).
     - Standard Output logs:
       ```
       [Server] Received SIGINT. Initiating graceful shutdown...
       [Server] HTTP connections closed.
       [Server] Database connections closed.
       ```
     - Confirmation: HTTP server drained active requests first, then database connections were closed sequentially.

---

## 8. Automated Test Outputs

### Backend Test Suite (41 Tests Passing)
```
> opsflow-backend@1.0.0 test
> node --experimental-vm-modules node_modules/jest/bin/jest.js --runInBand

PASS tests/health.test.js
  OpsFlow Backend Health & Foundation Test Suite
    GET /api/health
      √ returns HTTP 200 with expected JSON payload (47 ms)
      √ returns a valid ISO 8601 timestamp (7 ms)
    Route Handling & 404 Responses
      √ returns JSON 404 for unknown GET endpoint (5 ms)
      √ returns JSON 404 for unknown POST endpoint (22 ms)
    Security Headers (Helmet)
      √ includes essential security headers (4 ms)
    CORS Origin Controls
      √ allows configured FRONTEND_URL origin with credentials (http://localhost:3000) (3 ms)
      √ does not permit unauthorized origins (such as http://localhost:5173 or external sites) (5 ms)
    Malformed JSON Request Handling
      √ handles invalid JSON payload gracefully with 400 Bad Request (9 ms)

PASS tests/database.test.js
  OpsFlow Database & Readiness Integration Test Suite
    1. Reusable Prisma Client & Pool Configuration
      √ provides expected connection pool configuration (2 ms)
      √ getPrismaClient returns a singleton instance on multiple calls (4 ms)
      √ getPool returns a singleton Pool instance on multiple calls
      √ prisma proxy delegates to underlying singleton without creating new instances (1 ms)
    2. Database Connectivity & Failure Checks
      √ connectDatabase resolves successfully when queryRunner succeeds (1 ms)
      √ connectDatabase throws sanitized error when queryRunner fails (2 ms)
      √ disconnectDatabase sets shutdown state and cleans up resources (1 ms)
    3. Database Readiness Check Function (checkDatabaseReadiness)
      √ returns true when queryRunner succeeds and not shutting down (1 ms)
      √ returns false when queryRunner rejects (database unreachable)
      √ returns false when application is in shutting down state (5 ms)
      √ returns false if queryRunner times out after 3000ms (3014 ms)
    4. GET /api/ready Endpoint Contracts
      √ returns HTTP 200 with ready status when database is reachable (20 ms)
      √ returns HTTP 503 with not_ready status when database is unreachable (4 ms)
      √ returns HTTP 503 with not_ready status when application is shutting down (3 ms)
      √ never exposes database credentials, hostnames, usernames or stack traces in readiness response (5 ms)
    5. Health Endpoint Independence from Database Availability
      √ GET /api/health returns HTTP 200 even when database is unreachable (5 ms)
      √ GET /api/health returns HTTP 200 even during application shutdown state (4 ms)
    6. Graceful Shutdown & Signal Idempotency
      √ setShuttingDown and isShuttingDown maintain correct boolean state (1 ms)
      √ repeated disconnectDatabase calls are safe and do not throw
      √ startServer fails fast, cleans up, and exits with 1 when database is unreachable (7 ms)
      √ handleShutdownSignal ignores repeated signals during active shutdown (2 ms)
    7. Single-Flight Concurrency & Timeout Hardening (Milestone B3.7.1)
      √ concurrent readiness requests share one underlying query (2 ms)
      √ readiness timeout timers are cleared upon check completion (1 ms)
      √ timed-out underlying queries do not accumulate; subsequent check attaches to in-flight query (3010 ms)
      √ readiness recovers after a failed query settles (1 ms)
      √ shutdown beginning during a readiness query prevents a successful readiness response (1 ms)
    8. Error Sanitization & Credential Protection (Milestone B3.7.1)
      √ sanitizeDatabaseErrorMessage scrubs connection strings, passwords, and hostnames (2 ms)
      √ connectDatabase sanitized error does not leak credentials or connection details (1 ms)
    9. Database Resource Ownership & Lifecycle Guarantees (Milestone B3.7.1)
      √ concurrent disconnectDatabase calls share one cleanup operation
      √ getPrismaClient and getPool throw immediately during shutdown (2 ms)
      √ disconnectDatabase does not close an already ended pool twice
    10. Server Startup & Listener Error Recovery (Milestone B3.7.1)
      √ HTTP listener startup failure triggers database disconnect and releases resources (7 ms)
      √ cleanupAndExit completes gracefully and drains resources (1 ms)

Test Suites: 2 passed, 2 total
Tests:       41 passed, 41 total
Snapshots:   0 total
Time:        7.377 s
Ran all test suites.
```

### Frontend Validation Suite (61 Tests Passing)
```
> frontend@1.0.0 test
> node --test src/utils/authValidation.test.js --run

✔ OpsFlow Authentication Validation Suite (16.3297ms)
ℹ tests 61
ℹ suites 14
ℹ pass 61
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 173.7596
```

---

## 9. Live Smoke-Test Outputs

```
=== OPSFLOW MILESTONE B3.7.1 HARDENED LIVE SMOKE TEST ===
1. Spawning backend server process with IPC channel (node src/server.js)...
[Server stdout] [Server] Verifying database connectivity...
[Server stdout] [Server] Database connectivity verified successfully.
[Server stdout] ===============================================
[Server stdout]  OpsFlow Backend API running on port 5000
 Environment : development
 Health check: http://localhost:5000/api/health
 Readiness   : http://localhost:5000/api/ready
 CORS origin : http://localhost:3000
===============================================
2. Server successfully started and verified live on port 5000!
3. Testing GET http://localhost:5000/api/health...
   Status: 200
   Payload: {"success":true,"message":"OpsFlow API is running","timestamp":"2026-11-27T10:54:47.877Z"}
4. Testing GET http://localhost:5000/api/ready...
   Status: 200
   Payload: {"success":true,"status":"ready","database":"connected"}
5. Testing concurrent readiness requests against live server...
   Concurrent readiness HTTP statuses: [ 200, 200, 200 ]
6. Initiating graceful shutdown via IPC message (signal=SIGINT)...
[Server stdout]
[Server] Received SIGINT. Initiating graceful shutdown...
[Server stdout] [Server] HTTP connections closed.
[Server] Database connections closed.
   Server process exited with code=0, signal=null
   Explicit verification of HTTP drain: CONFIRMED
   Explicit verification of DB disconnect: CONFIRMED
7. Graceful shutdown verified cleanly: exit code 0, HTTP and DB resources drained in sequence!
8. Verifying zero application table rows in opsflow_dev...
   Table users: 0 rows
   Table organizations: 0 rows
   Table memberships: 0 rows
   Table sessions: 0 rows
   Table auth_tokens: 0 rows
   Table invitations: 0 rows
=== LIVE SMOKE TEST COMPLETED SUCCESSFULLY ===
```

---

## 10. Prisma Migration Status

```
Loaded Prisma config from prisma.config.ts.

Prisma schema loaded from prisma\schema.prisma.
Datasource "db": PostgreSQL database "opsflow_dev", schema "public" at "localhost:5432"

1 migration found in prisma/migrations

Database schema is up to date!
```

---

## 11. Database Row Counts

```sql
SELECT count(*)::int FROM "users";          -- 0
SELECT count(*)::int FROM "organizations";  -- 0
SELECT count(*)::int FROM "memberships";    -- 0
SELECT count(*)::int FROM "sessions";       -- 0
SELECT count(*)::int FROM "auth_tokens";    -- 0
SELECT count(*)::int FROM "invitations";    -- 0
```
- **Confirmed:** Zero rows across all six tables in `opsflow_dev`. No persistent test data or state pollution was introduced.

---

## 12. Security Audit Findings

Command executed: `npm audit --omit=dev` inside `Backend/`.
```
# npm audit report

effect  <=3.22.0
Severity: high
Effect: ReDoS in Schema.TemplateLiteral compiled regex - https://github.com/advisories/GHSA-7589-6fvf-x4pw
fix available via `npm audit fix --force`
Will install prisma@6.12.0, which is a breaking change
node_modules/effect
  @prisma/config  >=6.13.0-dev.1
  Depends on vulnerable versions of effect
  node_modules/@prisma/config
    prisma  >=6.13.0-dev.1
    Depends on vulnerable versions of @prisma/config
    node_modules/prisma

3 high severity vulnerabilities
```

### Analysis of the Effect Vulnerability:
1. `@prisma/client` declares a peer link `peerOptional: { prisma: "*" }`.
2. npm 11 follows optional peer dependencies into `node_modules/prisma`.
3. `prisma` CLI uses `@prisma/config`, which pulls `effect@3.20.0`.
4. **Runtime Exposure:** Zero. The `effect` package is strictly part of the Prisma CLI config parser and is never executed by Express or `@prisma/client` runtime queries.
5. In accordance with strict restrictions, `npm audit fix --force` was **NOT** executed because doing so would downgrade Prisma to 6.12.0 (breaking change).

---

## 13. Files Modified and Git Status

### Git Status (`git status -s`)
```
 M Backend/src/config/database.js
 M Backend/src/config/env.js
 M Backend/src/middleware/errorHandler.js
 M Backend/src/server.js
 M Backend/src/smoke-test.js
 M Backend/tests/database.test.js
?? docs/milestone-b3-7-1-report.md
```

### Initial Migration Intact
- `git diff Backend/prisma/migrations/20261126183856_init_auth/migration.sql` produces **0 differences**.
- The applied schema and initial migration remain strictly unchanged.

### Frontend Integrity
- Working directory changes in `Frontend/`: **0**.

---

## 14. Remaining Limitations

1. **JavaScript Promise Cancellation:** `Promise.race` abandons the waiting promise in JavaScript but does not cancel active PostgreSQL queries. While single-flight coalescing prevents query accumulation in the pool, hard statement termination requires PostgreSQL server-level `statement_timeout`.
2. **Windows Signal Emulation:** True POSIX signal propagation (`SIGTERM`/`SIGINT`) requires Linux/Docker container runtime. On Windows host environments, process managers should use IPC or taskkill wrappers.
3. **Database Repositories & Business Logic:** Milestone B3.7.1 is strictly limited to infrastructure and client hardening. User registration, login, Argon2id hashing, and session management remain deferred to Milestone B3.8 and B4.

---

### Verification Summary
- **Backend Tests:** 41 passed (100%)
- **Frontend Tests:** 61 passed (100%)
- **Prisma Schema:** Valid & Up to Date
- **Live Smoke Test:** Graceful exit code 0, HTTP and DB drained
- **Database Tables:** 0 rows (clean)
- **Branch:** `feature/authentication-backend`
