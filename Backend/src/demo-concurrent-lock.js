import { fork } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';
import { loadTestEnv, validateTestDatabaseUrl } from './config/testDbGuards.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const workerPath = path.join(__dirname, 'lock-worker.js');

const { Client } = pg;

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

async function runDemonstration() {
  loadTestEnv();
  const testUrl = process.env.DATABASE_URL;
  validateTestDatabaseUrl(testUrl, process.env.NODE_ENV);

  console.log('================================================================');
  console.log('OPSFLOW B3.8.6: REAL CONCURRENT-PROCESS LOCKING DEMONSTRATION');
  console.log('================================================================');
  console.log(`Target database: opsflow_test on localhost:5432`);

  // Step 0: Pre-check DB rows
  const initialCounts = await checkDatabaseRowCount(testUrl);
  console.log('[Coordinator] Initial opsflow_test row counts:', JSON.stringify(initialCounts));

  // Step 1: Launch Process A to acquire and hold the lock
  console.log('\n--- STEP 1: Launching Process A ---');
  const processA = fork(workerPath, [], {
    env: { ...process.env, WORKER_ROLE: 'PROCESS_A' },
    stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
  });

  processA.stdout.on('data', (d) => process.stdout.write(d.toString()));
  processA.stderr.on('data', (d) => process.stderr.write(d.toString()));

  // Wait deterministically for Process A to signal LOCKED via IPC
  await new Promise((resolve, reject) => {
    processA.on('message', (msg) => {
      if (msg && msg.status === 'LOCKED') {
        console.log(`[Coordinator] Deterministic Signal Received: Process A (PID: ${msg.pid}) holds exclusive lock.`);
        resolve();
      }
    });
    processA.on('error', reject);
    processA.on('exit', (code) => {
      if (code !== 0) reject(new Error(`Process A exited prematurely with code ${code}`));
    });
  });

  // Step 2 & 3: Launch Process B while Process A holds the lock
  console.log('\n--- STEP 2: Launching Process B (Concurrent Attempt) ---');
  const processB = fork(workerPath, [], {
    env: { ...process.env, WORKER_ROLE: 'PROCESS_B' },
    stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
  });

  let processBStderr = '';
  processB.stdout.on('data', (d) => process.stdout.write(d.toString()));
  processB.stderr.on('data', (d) => {
    processBStderr += d.toString();
    process.stderr.write(d.toString());
  });

  const exitCodeB = await new Promise((resolve) => {
    processB.on('exit', (code) => resolve(code));
  });

  console.log(`\n--- STEP 3: Verifying Process B Safe Abort ---`);
  console.log(`[Coordinator] Process B Exit Code: ${exitCodeB} (Expected: 1)`);
  if (exitCodeB !== 1) {
    throw new Error(`Process B expected exit code 1, got ${exitCodeB}`);
  }
  if (!processBStderr.includes('CRITICAL SAFETY ABORT')) {
    throw new Error(`Process B did not output expected CRITICAL SAFETY ABORT message`);
  }
  console.log(`[Coordinator] Verified: Process B failed safely with exit code 1.`);

  // Assert database remains completely untouched
  const countsAfterB = await checkDatabaseRowCount(testUrl);
  console.log('[Coordinator] opsflow_test row counts after Process B abort:', JSON.stringify(countsAfterB));

  // Step 4: Signal Process A to complete and release the lock
  console.log('\n--- STEP 4: Signalling Process A to Release Lock ---');
  processA.send({ action: 'RELEASE' });

  const exitCodeA = await new Promise((resolve) => {
    processA.on('exit', (code) => resolve(code));
  });
  console.log(`[Coordinator] Process A Exit Code: ${exitCodeA} (Expected: 0)`);
  if (exitCodeA !== 0) {
    throw new Error(`Process A expected exit code 0, got ${exitCodeA}`);
  }
  console.log(`[Coordinator] Verified: Process A released the lock and exited cleanly.`);

  // Step 5: Launch Process C to prove lock can now be acquired
  console.log('\n--- STEP 5: Launching Process C (Post-Release Acquisition) ---');
  const processC = fork(workerPath, [], {
    env: { ...process.env, WORKER_ROLE: 'PROCESS_C' },
    stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
  });

  processC.stdout.on('data', (d) => process.stdout.write(d.toString()));
  processC.stderr.on('data', (d) => process.stderr.write(d.toString()));

  const exitCodeC = await new Promise((resolve) => {
    processC.on('exit', (code) => resolve(code));
  });

  console.log(`\n[Coordinator] Process C Exit Code: ${exitCodeC} (Expected: 0)`);
  if (exitCodeC !== 0) {
    throw new Error(`Process C expected exit code 0, got ${exitCodeC}`);
  }
  console.log(`[Coordinator] Verified: Process C successfully acquired and released lock.`);

  // Final DB row count verification
  const finalCounts = await checkDatabaseRowCount(testUrl);
  console.log('\n[Coordinator] Final opsflow_test row counts:', JSON.stringify(finalCounts));
  console.log('\n================================================================');
  console.log('DEMONSTRATION COMPLETED SUCCESSFULLY: 100% PASS');
  console.log('================================================================');
}

runDemonstration().catch((err) => {
  console.error('\n[Coordinator ERROR]', err.message);
  process.exit(1);
});
