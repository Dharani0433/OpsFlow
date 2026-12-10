import app from './app.js';
import { env } from './config/env.js';
import {
  connectDatabase,
  disconnectDatabase,
  setDraining,
  setShuttingDown,
  isDraining,
  sanitizeDatabaseErrorMessage,
} from './config/database.js';

const PORT = env.PORT || 5000;
const STARTUP_TIMEOUT_MS = Math.max(5000, env.DB_CONNECT_TIMEOUT_MS || 5000);
const SHUTDOWN_FORCE_TIMEOUT_MS = 10000;
const CLEANUP_BOUNDED_TIMEOUT_MS = 5000;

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
 *
 * Explicit 8-step lifecycle:
 * 1. Mark application as draining (setDraining(true)).
 * 2. Readiness returns HTTP 503.
 * 3. Stop accepting new HTTP connections (server.close()).
 * 4. Allow existing in-flight requests to finish using existing database client.
 * 5. Begin database disconnection (disconnectDatabase()).
 * 6. Prevent database client recreation.
 * 7. Release all database resources.
 * 8. Exit with the appropriate status code (nonzero on any cleanup failure or startup error).
 */
async function cleanupAndExit(exitCode = 0) {
  if (shutdownPromise) {
    return shutdownPromise;
  }

  currentState = ServerState.SHUTTING_DOWN;
  setDraining(true);

  // Preserve non-zero initial exit code (e.g. startup failure); escalate to 1 on cleanup failure
  let finalExitCode = exitCode;

  shutdownPromise = (async () => {
    // 1. Drain active HTTP connections first while DB client remains available
    if (server && server.listening) {
      await new Promise((resolve) => {
        server.close((err) => {
          if (err) {
            console.error('[Server] Error while closing HTTP server:', sanitizeDatabaseErrorMessage(err));
            finalExitCode = 1;
          } else {
            console.log('[Server] HTTP connections closed.');
          }
          resolve();
        });
      });
    }

    // 2. Disconnect Prisma Client and drain PostgreSQL pool with bounded timeout
    try {
      let cleanupTimer = null;
      const timeoutPromise = new Promise((_, reject) => {
        cleanupTimer = setTimeout(() => {
          reject(new Error('Database cleanup timed out'));
        }, CLEANUP_BOUNDED_TIMEOUT_MS);
      });

      try {
        await Promise.race([disconnectDatabase(), timeoutPromise]);
        console.log('[Server] Database connections closed.');
      } finally {
        if (cleanupTimer) {
          clearTimeout(cleanupTimer);
          cleanupTimer = null;
        }
      }
    } catch (err) {
      console.error('[Server] Error during database disconnect:', sanitizeDatabaseErrorMessage(err));
      finalExitCode = 1;
    }

    // 3. Clear the force-shutdown timer upon successful cleanup
    if (forceTimer) {
      clearTimeout(forceTimer);
      forceTimer = null;
    }

    currentState = ServerState.STOPPED;
    setShuttingDown(true);
    shutdownPromise = null;

    process.exit(finalExitCode);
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
 * 3. Prevents startup/shutdown races if termination signal arrived during verification.
 * 4. Starts Express HTTP server only after database connectivity is verified.
 * 5. Prevents state from reverting to RUNNING if shutdown began while binding port.
 * 6. Catches HTTP listener startup errors (e.g. EADDRINUSE) and releases DB resources with bounded timeout.
 * 7. Logs sanitized startup success message.
 */
async function startServer() {
  if (currentState === ServerState.STARTING || currentState === ServerState.RUNNING) {
    console.log('[Server] Duplicate startup ignored: server is already starting or running.');
    return;
  }

  if (currentState === ServerState.SHUTTING_DOWN || currentState === ServerState.STOPPED || isDraining()) {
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
    if (currentState === ServerState.SHUTTING_DOWN || currentState === ServerState.STOPPED || isDraining()) {
      console.log('[Server] Shutdown requested during startup. Aborting listener.');
      await cleanupAndExit(0);
      return;
    }

    console.log('[Server] Database connectivity verified successfully.');

    await new Promise((resolve, reject) => {
      server = app.listen(PORT, () => {
        // Race check: do not set RUNNING if shutdown began while listening
        if (currentState === ServerState.SHUTTING_DOWN || currentState === ServerState.STOPPED || isDraining()) {
          console.log('[Server] Shutdown requested while HTTP listener was starting. Closing server.');
          if (server && typeof server.close === 'function') {
            server.close();
          }
          resolve(server);
          return;
        }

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
