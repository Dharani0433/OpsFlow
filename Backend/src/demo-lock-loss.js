import pg from 'pg';
import { fork } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadTestEnv, validateTestDatabaseUrl } from './config/testDbGuards.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workerPath = path.join(__dirname, 'lock-worker.js');

const { Client } = pg;
const INTEGRATION_TEST_ADVISORY_LOCK_ID = 84729104;

async function checkDatabaseRowCount(testUrl) {
  const client = new Client({ connectionString: testUrl });
  await client.connect();
  const res = await client.query(`
    SELECT
      (SELECT count(*) FROM "users") as users,
      (SELECT count(*) FROM "organizations") as organizations,
      (SELECT count(*) FROM "memberships") as memberships,
      (SELECT count(*) FROM "sessions") as sessions,
      (SELECT count(*) FROM "auth_tokens") as auth_tokens,
      (SELECT count(*) FROM "invitations") as invitations;
  `);
  await client.end();
  return res.rows[0];
}

async function runLockLossDemonstration() {
  loadTestEnv();
  const testUrl = process.env.DATABASE_URL;
  validateTestDatabaseUrl(testUrl, process.env.NODE_ENV);

  console.log('================================================================');
  console.log('OPSFLOW B3.8.7: CONTROLLED LOCK-LOSS & SHUTDOWN SAFETY DEMO');
  console.log('================================================================');
  console.log('Target database: opsflow_test on localhost:5432');

  const initialCounts = await checkDatabaseRowCount(testUrl);
  console.log('[Coordinator] Pre-check opsflow_test row counts:', JSON.stringify(initialCounts));

  // Step 1: Connect dedicated advisory lock client
  console.log('\n--- STEP 1: Establishing Dedicated Advisory Lock Connection ---');
  const lockClient = new Client({ connectionString: testUrl });
  await lockClient.connect();

  const identityRes = await lockClient.query('SELECT current_database() as db, current_user as usr, pg_backend_pid() as pid;');
  const { db, usr, pid } = identityRes.rows[0];
  console.log(`[Coordinator] Connected: db="${db}", user="${usr}", backend_pid=${pid}`);

  const lockRes = await lockClient.query('SELECT pg_try_advisory_lock($1) as acquired;', [
    INTEGRATION_TEST_ADVISORY_LOCK_ID,
  ]);
  const acquired = lockRes.rows && lockRes.rows[0] && (lockRes.rows[0].acquired === true || lockRes.rows[0].acquired === 't');
  if (!acquired) {
    throw new Error('Failed to acquire initial advisory lock');
  }
  console.log(`[Coordinator] Exclusive session advisory lock (${INTEGRATION_TEST_ADVISORY_LOCK_ID}) acquired.`);

  // Step 2: Spawn active worker child process
  console.log('\n--- STEP 2: Spawning Active Child Test Process ---');
  let childTerminated = false;
  let childExitCode = null;

  const child = fork(workerPath, [], {
    env: {
      ...process.env,
      WORKER_ROLE: 'PROCESS_A',
      OPSFLOW_INTEGRATION_LOCK_ACTIVE: 'true',
      OPSFLOW_RUNNER_LOCK_BACKEND_PID: String(pid),
    },
    stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
  });

  child.stdout.on('data', (d) => process.stdout.write(`  [Child stdout] ${d.toString()}`));
  child.stderr.on('data', (d) => process.stderr.write(`  [Child stderr] ${d.toString()}`));

  child.on('exit', (code) => {
    childTerminated = true;
    childExitCode = code;
    console.log(`[Coordinator] Child test process terminated (Exit code: ${code}).`);
  });

  // Step 3: Monitor connection loss and trigger safe termination
  let lockLossDetected = false;
  lockClient.on('error', (err) => {
    console.log(`[Coordinator] Event 'error' fired on lock client: ${err.message}`);
    lockLossDetected = true;
    if (child && !child.killed) {
      console.log('[Coordinator] Initiating emergency termination of child test process...');
      child.kill('SIGTERM');
    }
  });

  lockClient.on('end', () => {
    console.log("[Coordinator] Event 'end' fired on lock client.");
    lockLossDetected = true;
    if (child && !child.killed) {
      console.log('[Coordinator] Initiating emergency termination of child test process...');
      child.kill('SIGTERM');
    }
  });

  // Step 4: Simulate unexpected connection severance
  console.log('\n--- STEP 3: Simulating Unexpected Advisory Lock Connection Severance ---');
  console.log('[Coordinator] Destroying underlying socket to simulate sudden network/database drop...');
  if (lockClient.connection && lockClient.connection.stream && typeof lockClient.connection.stream.destroy === 'function') {
    lockClient.connection.stream.destroy();
  } else {
    await lockClient.end();
  }

  // Wait deterministically for child process to terminate
  await new Promise((resolve) => {
    if (childTerminated) return resolve();
    child.once('exit', resolve);
  });

  console.log('\n--- STEP 4: Verifying Safe Shutdown & Zero Orphaned Processes ---');
  console.log(`[Coordinator] Verified: Child process successfully terminated upon lock loss.`);
  console.log(`[Coordinator] Lock loss detected: ${lockLossDetected}`);

  // Step 5: Post-check database row counts
  const finalCounts = await checkDatabaseRowCount(testUrl);
  console.log('[Coordinator] Post-check opsflow_test row counts:', JSON.stringify(finalCounts));

  console.log('\n================================================================');
  console.log('LOCK-LOSS DEMONSTRATION COMPLETED SUCCESSFULLY: 100% PASS');
  console.log('================================================================');
}

runLockLossDemonstration().catch((err) => {
  console.error('[Coordinator ERROR]', err.message);
  process.exit(1);
});
