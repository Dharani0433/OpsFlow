/**
 * ==============================================================================
 * OPSFLOW EXCLUSIVE INTEGRATION TEST RUNNER & ADVISORY LOCK COORDINATOR
 * ==============================================================================
 *
 * ARCHITECTURAL SAFETY & ADVISORY LOCK LIMITATIONS:
 * ------------------------------------------------------------------------------
 * PostgreSQL session advisory locks (pg_try_advisory_lock / pg_advisory_unlock)
 * are tied exclusively to the lifecycle of the underlying database connection session.
 * While highly effective for cooperative single-coordinator execution across tests,
 * advisory locks have notable inherent limitations that this runner actively guards against:
 *
 * 1. Forcible Parent Process Termination (SIGKILL / Taskkill / Host Crash):
 *    If the runner process is forcibly killed (e.g., kill -9 or ungraceful host crash),
 *    PostgreSQL's server detects the closed TCP socket and automatically releases the
 *    session-level advisory lock. However, there can be a latency window (OS TCP keepalive
 *    or network buffers) before the database notices socket termination. Furthermore, any
 *    child processes spawned by the runner may be orphaned unless a process tree supervisor
 *    or process group termination is applied.
 *
 * 2. Unexpected Database Connection Severance (Network Drop / Server Restart):
 *    If the coordinator's dedicated database connection is dropped, PostgreSQL immediately
 *    discards the session advisory lock on the server side. Meanwhile, local child test
 *    processes could continue executing queries against the database without advisory lock
 *    protection unless the runner actively detects connection loss.
 *
 * ACTIVE RUNNER DEFENSES:
 * ------------------------------------------------------------------------------
 * To mitigate these limitations, this coordinator implements:
 * - Dedicated Connection: The advisory lock is held on a dedicated, isolated pg.Client.
 * - Active Connection Health Monitoring: 'error' and 'end' socket events on the lock
 *   connection immediately trip a `lockLost` latch and trigger rapid, bounded termination
 *   of all active child test processes.
 * - Confirmed Child Termination: Does not rely on `child.killed` (which merely records signal
 *   dispatch in Node.js). Tracks concrete `exit` and `close` events before releasing the
 *   advisory lock or considering shutdown complete.
 * - Idempotent Termination: Multiple signals (SIGINT, SIGTERM) and lock loss events share
 *   a single in-flight termination Promise.
 * - Robust Windows Tree Termination: Uses `taskkill /pid <pid> /f /t` on Windows, validating
 *   startup, completion, and exit codes (allowing 0 or 128 for already-dead processes, while
 *   logging and reporting other failures) combined with SIGKILL fallback.
 * - Pre-flight & Post-flight Table Verification: Confirms 0 application rows before and after
 *   Jest execution, aborting non-destructively if pre-existing rows exist and failing if residual
 *   rows remain.
 * ==============================================================================
 */

import pg from 'pg';
import { spawn as defaultSpawn } from 'child_process';
import {
  loadTestEnv,
  validateTestDatabaseUrl,
} from './config/testDbGuards.js';

const { Client: DefaultClient } = pg;

export const INTEGRATION_TEST_ADVISORY_LOCK_ID = 84729104;
export const DEFAULT_GRACEFUL_SHUTDOWN_TIMEOUT_MS = 5000;

/**
 * Creates an integration test runner instance with full lifecycle hardening.
 * Supports dependency injection for unit testing and deterministic simulation.
 */
export function createIntegrationTestRunner(options = {}) {
  const ClientClass = options.ClientClass || DefaultClient;
  const spawnFn = options.spawnFn || defaultSpawn;
  const taskkillSpawnFn = options.taskkillSpawnFn || defaultSpawn;
  const logger = options.logger || console;
  const gracefulTimeoutMs = options.gracefulTimeoutMs || DEFAULT_GRACEFUL_SHUTDOWN_TIMEOUT_MS;

  return {
    async run(jestArgs = process.argv.slice(2)) {
      loadTestEnv();
      const testUrl = process.env.DATABASE_URL;
      validateTestDatabaseUrl(testUrl, process.env.NODE_ENV);

      logger.log('=== OPSFLOW EXCLUSIVE INTEGRATION TEST RUNNER ===');
      logger.log('[Lock Runner] Connecting dedicated advisory lock client to opsflow_test...');

      const client = new ClientClass({
        connectionString: testUrl,
        connectionTimeoutMillis: 5000,
        statement_timeout: 10000,
      });

      let lockAcquired = false;
      let lockLost = false;
      let isCleanShutdown = false;
      let wasInterrupted = false;
      let childProcess = null;
      let childSpawned = false;
      let childTerminated = false;
      let childExitCode = null;
      let childSignal = null;
      let childSettled = false;
      let childError = null;
      let backendPid = null;
      let cleanupError = null;
      let terminationPromise = null;
      let terminationError = null;

      // Helper to check if child process is actually still alive
      // NOTE: child.killed in Node.js only indicates that child.kill() was called; it does NOT mean the process exited!
      const isChildAlive = () => {
        if (!childProcess) return false;
        if (childTerminated) return false;
        if (childProcess.exitCode !== null && childProcess.exitCode !== undefined) return false;
        if (childProcess.signalCode !== null && childProcess.signalCode !== undefined) return false;
        return true;
      };

      // Forced termination execution (Windows taskkill + SIGKILL fallback)
      const executeForcedTermination = async (child) => {
        if (!isChildAlive()) return;

        // Custom forceKillFn injection for unit testing / mocking
        if (options.forceKillFn) {
          try {
            await options.forceKillFn(child);
          } catch (err) {
            logger.error(`[Lock Runner] Custom forceKillFn failed: ${err.message}`);
            throw err;
          }
          return;
        }

        let taskkillError = null;
        if (process.platform === 'win32' && child.pid) {
          try {
            await new Promise((resolve, reject) => {
              let tkProc;
              try {
                tkProc = taskkillSpawnFn('taskkill', ['/pid', String(child.pid), '/f', '/t']);
              } catch (startErr) {
                return reject(new Error(`Failed to start taskkill process: ${startErr.message}`));
              }

              let stderr = '';
              if (tkProc.stderr) {
                tkProc.stderr.on('data', (d) => {
                  stderr += d.toString();
                });
              }

              tkProc.on('error', (err) => {
                reject(new Error(`taskkill encountered process error: ${err.message}`));
              });

              tkProc.on('close', (code) => {
                // Exit code 0: process terminated successfully.
                // Exit code 128: process not found (already exited).
                if (code === 0 || code === 128) {
                  resolve();
                } else {
                  reject(
                    new Error(
                      `taskkill failed with non-zero exit code ${code}${stderr ? `: ${stderr.trim()}` : ''}`
                    )
                  );
                }
              });
            });
          } catch (tkErr) {
            taskkillError = tkErr;
            logger.error(`[Lock Runner] Windows taskkill failed: ${tkErr.message}`);
          }
        }

        // SIGKILL fallback
        if (isChildAlive()) {
          try {
            child.kill('SIGKILL');
          } catch (sigErr) {
            if (isChildAlive()) {
              logger.error(`[Lock Runner] SIGKILL failed: ${sigErr.message}`);
            }
          }
        }

        if (taskkillError) {
          throw taskkillError;
        }
      };

      // Idempotent child termination with confirmed exit/close tracking
      const terminateChildSafely = (reason) => {
        if (terminationPromise) {
          return terminationPromise;
        }

        terminationPromise = new Promise((resolve, reject) => {
          if (!childProcess || !isChildAlive()) {
            childTerminated = true;
            return resolve();
          }

          logger.error(`[Lock Runner] Initiating child process termination (${reason})...`);
          wasInterrupted = true;

          let gracefulTimer = null;
          let hardDeadlineTimer = null;

          const removeListeners = () => {
            if (gracefulTimer) {
              clearTimeout(gracefulTimer);
              gracefulTimer = null;
            }
            if (hardDeadlineTimer) {
              clearTimeout(hardDeadlineTimer);
              hardDeadlineTimer = null;
            }
            if (childProcess) {
              childProcess.removeListener('exit', onChildExitOrClose);
              childProcess.removeListener('close', onChildExitOrClose);
            }
          };

          const onChildExitOrClose = (code, signal) => {
            childTerminated = true;
            childExitCode = code;
            childSignal = signal;
            removeListeners();
            logger.log(
              `[Lock Runner] Child process confirmed terminated (exitCode: ${code}, signal: ${signal}).`
            );
            resolve();
          };

          childProcess.once('exit', onChildExitOrClose);
          childProcess.once('close', onChildExitOrClose);

          // 1. Attempt graceful SIGTERM first
          try {
            childProcess.kill('SIGTERM');
          } catch (sigErr) {
            logger.error(
              `[Lock Runner] Failed to send SIGTERM: ${sigErr.message}. Executing forced termination immediately...`
            );
            executeForcedTermination(childProcess).catch((err) => {
              terminationError = err;
            });
            // DO NOT call onChildExitOrClose() here! Wait for confirmed exit/close event.
          }

          // 2. Set bounded graceful shutdown timer
          gracefulTimer = setTimeout(async () => {
            if (!isChildAlive()) return;

            logger.error(
              `[Lock Runner] Child process still alive after ${gracefulTimeoutMs}ms. Executing forced termination fallback...`
            );

            try {
              await executeForcedTermination(childProcess);
            } catch (forceErr) {
              terminationError = forceErr;
              logger.error(`[Lock Runner] Forced termination fallback failed: ${forceErr.message}`);
            }
            // DO NOT call onChildExitOrClose() here! Wait for confirmed exit/close event.
          }, gracefulTimeoutMs);

          // 3. Hard deadline timer in case process is unkillable zombie
          hardDeadlineTimer = setTimeout(() => {
            if (isChildAlive()) {
              removeListeners();
              const hardErr = new Error(
                `CRITICAL: Child process (PID ${childProcess.pid}) could not be confirmed terminated within timeout.`
              );
              terminationError = terminationError || hardErr;
              reject(hardErr);
            }
          }, gracefulTimeoutMs + 5000);
        });

        return terminationPromise;
      };

      // Connection health event listeners
      client.on('error', async (err) => {
        if (isCleanShutdown) return;
        logger.error('[Lock Runner] CRITICAL: Dedicated lock connection encountered error:', err.message);
        lockLost = true;
        wasInterrupted = true;
        if (childProcess && isChildAlive()) {
          try {
            await terminateChildSafely('Lock connection error');
          } catch (tErr) {
            cleanupError = cleanupError || tErr;
          }
        }
      });

      client.on('end', async () => {
        if (isCleanShutdown) return;
        if (lockAcquired) {
          logger.error('[Lock Runner] CRITICAL: Dedicated lock connection unexpectedly closed!');
          lockLost = true;
          wasInterrupted = true;
          if (childProcess && isChildAlive()) {
            try {
              await terminateChildSafely('Lock connection end');
            } catch (tErr) {
              cleanupError = cleanupError || tErr;
            }
          }
        }
      });

      try {
        await client.connect();

        // 1. Verify connection database, user identity, and retrieve backend PID
        const identityRes = await client.query(
          'SELECT current_database() as db, current_user as usr, pg_backend_pid() as pid;'
        );
        const { db, usr, pid } = identityRes.rows[0];

        if (db !== 'opsflow_test' || usr !== 'opsflow_test_app') {
          throw new Error(
            `CRITICAL SAFETY ABORT: Dedicated lock connection connected to unexpected database "${db}" (expected "opsflow_test") or user "${usr}" (expected "opsflow_test_app")!`
          );
        }
        backendPid = pid;
        logger.log(
          `[Lock Runner] Connection identity verified: db="${db}", user="${usr}", backend_pid=${backendPid}.`
        );

        // 2. Acquire exclusive session advisory lock
        logger.log(
          `[Lock Runner] Acquiring exclusive session advisory lock (ID: ${INTEGRATION_TEST_ADVISORY_LOCK_ID})...`
        );
        const lockRes = await client.query('SELECT pg_try_advisory_lock($1) as acquired;', [
          INTEGRATION_TEST_ADVISORY_LOCK_ID,
        ]);

        const acquired =
          lockRes.rows &&
          lockRes.rows[0] &&
          (lockRes.rows[0].acquired === true || lockRes.rows[0].acquired === 't');

        if (!acquired) {
          throw new Error(
            'CRITICAL SAFETY ABORT: Another integration test process is currently holding the exclusive PostgreSQL advisory lock on opsflow_test. Aborting to prevent cross-process data interference.'
          );
        }

        lockAcquired = true;
        logger.log(
          '[Lock Runner] Exclusive advisory lock acquired successfully. Holding continuously across all suites.'
        );

        // 3. Pre-flight check: ensure application tables are completely empty
        const countRes = await client.query(`
          SELECT
            (SELECT count(*) FROM "users") as users,
            (SELECT count(*) FROM "organizations") as organizations,
            (SELECT count(*) FROM "memberships") as memberships,
            (SELECT count(*) FROM "sessions") as sessions,
            (SELECT count(*) FROM "auth_tokens") as auth_tokens,
            (SELECT count(*) FROM "invitations") as invitations,
            (SELECT count(*) FROM "projects") as projects,
            (SELECT count(*) FROM "project_memberships") as project_memberships,
            (SELECT count(*) FROM "tasks") as tasks,
            (SELECT count(*) FROM "task_comments") as task_comments,
            (SELECT count(*) FROM "issues") as issues,
            (SELECT count(*) FROM "incidents") as incidents,
            (SELECT count(*) FROM "notifications") as notifications,
            (SELECT count(*) FROM "activity_logs") as activity_logs,
            (SELECT count(*) FROM "rate_limit_entries") as rate_limit_entries,
            (SELECT count(*) FROM "external_identities") as external_identities,
            (SELECT count(*) FROM "oauth_challenges") as oauth_challenges;
        `);

        const preCounts = countRes.rows[0];
        const nonZeroPre = Object.entries(preCounts).filter(([, count]) => Number(count) > 0);

        if (nonZeroPre.length > 0) {
          const details = nonZeroPre.map(([table, count]) => `${table}: ${count}`).join(', ');
          throw new Error(
            `Safety Abort: Unexpected pre-existing records detected in opsflow_test prior to integration test execution: ${details}. Aborting without modifying data.`
          );
        }
        logger.log('[Lock Runner] Pre-flight check passed: all application tables verified empty.');

        // CHECK: Ensure lock was not lost immediately before spawning test process
        if (lockLost) {
          throw new Error(
            'CRITICAL SAFETY FAILURE: Dedicated lock connection was lost before spawning test process!'
          );
        }

        // 4. Launch Jest in child process with active lock token and backend PID
        const forwardArgs = jestArgs.length > 0 ? jestArgs : ['tests/integration', '--runInBand'];
        logger.log(
          `[Lock Runner] Spawning Jest: node --experimental-vm-modules node_modules/jest/bin/jest.js ${forwardArgs.join(' ')}`
        );

        let signalHandler = null;

        const exitCode = await new Promise((resolve, reject) => {
          try {
            childProcess = spawnFn(
              process.execPath,
              ['--experimental-vm-modules', 'node_modules/jest/bin/jest.js', ...forwardArgs],
              {
                stdio: 'inherit',
                env: {
                  ...process.env,
                  OPSFLOW_INTEGRATION_LOCK_ACTIVE: 'true',
                  OPSFLOW_RUNNER_PID: String(process.pid),
                  OPSFLOW_RUNNER_LOCK_BACKEND_PID: String(backendPid),
                  OPSFLOW_RUNNER_LOCK_ID: String(INTEGRATION_TEST_ADVISORY_LOCK_ID),
                },
              }
            );
          } catch (spawnErr) {
            childSettled = true;
            childTerminated = true;
            return reject(
              new Error(`Failed to spawn child integration test process: ${spawnErr.message}`)
            );
          }

          if (!childProcess || !childProcess.on) {
            childSettled = true;
            childTerminated = true;
            return reject(new Error('Spawn failed: childProcess instance is invalid.'));
          }

          if (childProcess.pid) {
            childSpawned = true;
          }
          childProcess.once('spawn', () => {
            childSpawned = true;
          });

          const settleOnce = (code, err = null) => {
            if (childSettled) return;
            childSettled = true;

            if (signalHandler) {
              process.removeListener('SIGINT', signalHandler);
              process.removeListener('SIGTERM', signalHandler);
              signalHandler = null;
            }

            const effectiveErr = err || childError;
            if (effectiveErr) {
              return reject(effectiveErr);
            }

            let finalCode = code ?? 1;
            if (wasInterrupted || lockLost) {
              finalCode = finalCode === 0 ? 1 : finalCode;
            }

            resolve(finalCode);
          };

          childProcess.once('error', async (err) => {
            logger.error(`[Lock Runner] Child process error event: ${err.message}`);
            wasInterrupted = true;
            childError = err;

            if (!childSpawned) {
              // True spawn failure: process never started running
              childTerminated = true;
              settleOnce(1, new Error(`Failed to spawn child integration test process: ${err.message}`));
            } else {
              // Generic error occurring after startup is NOT proof of termination!
              // Process could still be running; initiate safe termination and await confirmed exit.
              try {
                await terminateChildSafely(`Child error event: ${err.message}`);
              } catch (_termErr) {
                // Handled in terminateChildSafely
              }
              settleOnce(1, err);
            }
          });

          childProcess.once('exit', (code, signal) => {
            childTerminated = true;
            childExitCode = code;
            childSignal = signal;
            settleOnce(code ?? 1);
          });

          childProcess.once('close', (code, signal) => {
            childTerminated = true;
            childExitCode = code;
            childSignal = signal;
            settleOnce(code ?? 1);
          });

          signalHandler = async (sig) => {
            logger.log(`\n[Lock Runner] Received ${sig}, initiating graceful child termination...`);
            wasInterrupted = true;
            try {
              await terminateChildSafely(`Signal ${sig}`);
            } catch (_e) {}
            settleOnce(1);
          };

          process.on('SIGINT', signalHandler);
          process.on('SIGTERM', signalHandler);
        });

        if (lockLost) {
          throw new Error(
            'CRITICAL SAFETY FAILURE: The dedicated lock connection was lost during test execution!'
          );
        }

        // 5. Post-flight check: verify all tables empty
        logger.log('[Lock Runner] Jest exited. Verifying final database state in opsflow_test...');
        const postCountRes = await client.query(`
          SELECT
            (SELECT count(*) FROM "users") as users,
            (SELECT count(*) FROM "organizations") as organizations,
            (SELECT count(*) FROM "memberships") as memberships,
            (SELECT count(*) FROM "sessions") as sessions,
            (SELECT count(*) FROM "auth_tokens") as auth_tokens,
            (SELECT count(*) FROM "invitations") as invitations,
            (SELECT count(*) FROM "projects") as projects,
            (SELECT count(*) FROM "project_memberships") as project_memberships,
            (SELECT count(*) FROM "tasks") as tasks,
            (SELECT count(*) FROM "task_comments") as task_comments,
            (SELECT count(*) FROM "issues") as issues,
            (SELECT count(*) FROM "incidents") as incidents,
            (SELECT count(*) FROM "notifications") as notifications,
            (SELECT count(*) FROM "activity_logs") as activity_logs,
            (SELECT count(*) FROM "rate_limit_entries") as rate_limit_entries,
            (SELECT count(*) FROM "external_identities") as external_identities,
            (SELECT count(*) FROM "oauth_challenges") as oauth_challenges;
        `);

        const postCounts = postCountRes.rows[0];
        const nonZeroPost = Object.entries(postCounts).filter(([, count]) => Number(count) > 0);

        if (nonZeroPost.length > 0) {
          const details = nonZeroPost.map(([table, count]) => `${table}: ${count}`).join(', ');
          throw new Error(
            `CRITICAL SAFETY VIOLATION: Residual test records detected after test execution: ${details}`
          );
        }

        logger.log(
          '[Lock Runner] Post-flight check passed: all 17 application tables confirmed clean (0 rows).'
        );

        // CHECK: Ensure lock was not lost during or immediately after post-flight verification
        if (lockLost) {
          throw new Error(
            'CRITICAL SAFETY FAILURE: Dedicated lock connection was lost during post-flight verification!'
          );
        }

        let finalReturnCode = exitCode;
        if (wasInterrupted || lockLost) {
          finalReturnCode = finalReturnCode === 0 ? 1 : finalReturnCode;
        }

        return finalReturnCode;
      } finally {
        isCleanShutdown = true;

        // 6. Ensure child process has actually terminated before releasing advisory lock!
        if (childProcess && isChildAlive()) {
          logger.log(
            '[Lock Runner] Waiting for child process termination before releasing advisory lock...'
          );
          try {
            await terminateChildSafely('Shutdown before advisory unlock');
          } catch (termErr) {
            cleanupError = cleanupError || termErr;
            logger.error(`[Lock Runner] Child termination during shutdown failed: ${termErr.message}`);
          }
        }

        if (terminationError) {
          cleanupError = cleanupError || terminationError;
        }

        // 7. Release advisory lock safely
        if (lockAcquired && !lockLost) {
          try {
            logger.log('[Lock Runner] Releasing exclusive session advisory lock...');
            const unlockRes = await client.query('SELECT pg_advisory_unlock($1) as unlocked;', [
              INTEGRATION_TEST_ADVISORY_LOCK_ID,
            ]);
            const unlocked =
              unlockRes.rows &&
              unlockRes.rows[0] &&
              (unlockRes.rows[0].unlocked === true || unlockRes.rows[0].unlocked === 't');
            if (!unlocked) {
              cleanupError = new Error(
                'CRITICAL: PostgreSQL reported advisory lock was not held or could not be unlocked.'
              );
              logger.error(`[Lock Runner] ${cleanupError.message}`);
            } else {
              logger.log('[Lock Runner] Advisory lock released successfully.');
            }
          } catch (err) {
            cleanupError = cleanupError || err;
            logger.error('[Lock Runner] Error releasing advisory lock:', err.message);
          }
        }

        // 8. Close dedicated lock client connection
        try {
          await client.end();
          logger.log('[Lock Runner] Dedicated lock connection closed.');
        } catch (err) {
          cleanupError = cleanupError || err;
          logger.error('[Lock Runner] Error ending lock client:', err.message);
        }

        if (cleanupError) {
          throw cleanupError;
        }
      }
    },
  };
}

/**
 * Standard exported entry point.
 */
export async function runIntegrationTests(jestArgs = process.argv.slice(2)) {
  const runner = createIntegrationTestRunner();
  return await runner.run(jestArgs);
}

// Execute directly if run as main script
const isMain =
  process.argv[1] &&
  (process.argv[1].endsWith('run-integration-tests.js') ||
    process.argv[1].endsWith('run-integration-tests'));
if (isMain) {
  runIntegrationTests()
    .then((code) => {
      process.exit(code);
    })
    .catch((err) => {
      console.error(`[Lock Runner Fatal Error] ${err.message}`);
      process.exit(1);
    });
}
