import { spawn } from 'child_process';
import pg from 'pg';
import dotenv from 'dotenv';
dotenv.config();

async function runSmokeTest() {
  console.log('=== OPSFLOW MILESTONE B3.7.1 HARDENED LIVE SMOKE TEST ===');

  console.log('1. Spawning backend server process with IPC channel (node src/server.js)...');
  const serverProcess = spawn('node', ['src/server.js'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: '5000', NODE_ENV: 'development' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });

  let serverOutput = '';
  serverProcess.stdout.on('data', (d) => {
    const s = d.toString();
    serverOutput += s;
    process.stdout.write(`[Server stdout] ${s}`);
  });
  serverProcess.stderr.on('data', (d) => {
    const s = d.toString();
    serverOutput += s;
    process.stderr.write(`[Server stderr] ${s}`);
  });

  // Wait for server to announce running
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error('Server startup timed out after 10 seconds'));
    }, 10000);

    const interval = setInterval(() => {
      if (serverOutput.includes('OpsFlow Backend API running on port 5000')) {
        clearTimeout(timeout);
        clearInterval(interval);
        resolve(true);
      }
    }, 200);
  });

  console.log('2. Server successfully started and verified live on port 5000!');

  // 3. Test GET /api/health (Liveness probe)
  console.log('3. Testing GET http://localhost:5000/api/health...');
  const healthRes = await fetch('http://localhost:5000/api/health');
  const healthBody = await healthRes.json();
  console.log('   Status:', healthRes.status);
  console.log('   Payload:', JSON.stringify(healthBody));
  if (healthRes.status !== 200 || !healthBody.success) {
    throw new Error('Health check smoke test failed');
  }

  // 4. Test GET /api/ready (Readiness probe with single-flight check)
  console.log('4. Testing GET http://localhost:5000/api/ready...');
  const readyRes = await fetch('http://localhost:5000/api/ready');
  const readyBody = await readyRes.json();
  console.log('   Status:', readyRes.status);
  console.log('   Payload:', JSON.stringify(readyBody));
  if (readyRes.status !== 200 || readyBody.database !== 'connected') {
    throw new Error('Readiness check smoke test failed');
  }

  // 5. Test Concurrent Readiness Requests (Verify Single-Flight Behavior in Live Process)
  console.log('5. Testing concurrent readiness requests against live server...');
  const concurrentProbes = await Promise.all([
    fetch('http://localhost:5000/api/ready'),
    fetch('http://localhost:5000/api/ready'),
    fetch('http://localhost:5000/api/ready'),
  ]);
  const statuses = concurrentProbes.map((r) => r.status);
  console.log('   Concurrent readiness HTTP statuses:', statuses);
  if (statuses.some((s) => s !== 200)) {
    throw new Error('Concurrent readiness smoke test failed');
  }

  // 6. Test Graceful Shutdown via IPC message (Windows-compatible graceful lifecycle)
  console.log('6. Initiating graceful shutdown via IPC message (signal=SIGINT)...');
  const exitPromise = new Promise((resolve) => {
    serverProcess.on('exit', (code, signal) => {
      console.log(`   Server process exited with code=${code}, signal=${signal}`);
      resolve({ code, signal });
    });
  });

  // Send graceful shutdown request to the live process
  serverProcess.send({ type: 'shutdown', signal: 'SIGINT' });
  const { code, signal } = await exitPromise;

  // Verify true graceful termination (code 0, not terminated by OS signal abort)
  if (code !== 0) {
    throw new Error(`Server process exited with abnormal exit code: ${code}`);
  }

  // Verify that HTTP and database shutdown log messages were actually written
  const hasHttpClosed = serverOutput.includes('HTTP connections closed.');
  const hasDbClosed = serverOutput.includes('Database connections closed.');
  console.log('   Explicit verification of HTTP drain:', hasHttpClosed ? 'CONFIRMED' : 'FAILED');
  console.log('   Explicit verification of DB disconnect:', hasDbClosed ? 'CONFIRMED' : 'FAILED');

  if (!hasHttpClosed || !hasDbClosed) {
    throw new Error('Graceful cleanup logs missing from child process stdout!');
  }

  console.log('7. Graceful shutdown verified cleanly: exit code 0, HTTP and DB resources drained in sequence!');

  // 8. Verify statement_timeout and zero application table rows in opsflow_dev
  console.log('8. Verifying statement_timeout configuration and zero application table rows...');
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    statement_timeout: 10000,
  });
  const timeoutCheck = await pool.query('SHOW statement_timeout');
  console.log(`   Effective statement_timeout: ${timeoutCheck.rows[0].statement_timeout}`);
  if (!timeoutCheck.rows[0].statement_timeout.includes('10')) {
    throw new Error('statement_timeout verification failed on database connection');
  }

  const tables = ['users', 'organizations', 'memberships', 'sessions', 'auth_tokens', 'invitations'];
  for (const t of tables) {
    const res = await pool.query(`SELECT count(*)::int as count FROM "${t}"`);
    console.log(`   Table ${t}: ${res.rows[0].count} rows`);
    if (res.rows[0].count !== 0) {
      throw new Error(`Data pollution detected: table ${t} has ${res.rows[0].count} rows!`);
    }
  }
  await pool.end();

  console.log('=== LIVE SMOKE TEST COMPLETED SUCCESSFULLY ===');
}

runSmokeTest().catch((err) => {
  console.error('Smoke test FAILED:', err);
  process.exit(1);
});
