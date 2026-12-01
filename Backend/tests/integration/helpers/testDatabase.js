import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import {
  loadTestEnv,
  validateTestDatabaseUrl,
  verifyLiveTestDatabase,
} from '../../../src/config/testDbGuards.js';

const { Pool, Client } = pg;

export const INTEGRATION_TEST_ADVISORY_LOCK_ID = 84729104; // Explicit 64-bit integer constant for OpsFlow test lock

let testPoolInstance = null;
let testAdapterInstance = null;
let testPrismaInstance = null;
let testLockClient = null;
let lockAcquired = false;

/**
 * Verifies database identity on a raw PostgreSQL client connection (pg.Client or pg.Pool client).
 * Guarantees the raw client is querying opsflow_test as opsflow_test_app.
 */
export async function verifyRawClientIdentity(client) {
  if (!client || typeof client.query !== 'function') {
    throw new Error('Safety Violation: A valid PostgreSQL client is required for identity verification.');
  }

  const res = await client.query('SELECT current_database() as db, current_user as usr;');
  if (!res.rows || res.rows.length === 0) {
    throw new Error('CRITICAL SAFETY ABORT: Raw client identity query returned no rows.');
  }

  const { db, usr } = res.rows[0];

  if (db !== 'opsflow_test') {
    throw new Error(
      `CRITICAL SAFETY ABORT: Raw client connected to unexpected database "${db}" instead of "opsflow_test"!`
    );
  }

  if (usr !== 'opsflow_test_app') {
    throw new Error(
      `CRITICAL SAFETY ABORT: Raw client connected as unexpected user "${usr}" instead of "opsflow_test_app"!`
    );
  }

  return { db, usr };
}

/**
 * Returns whether the exclusive integration test advisory lock is currently held.
 */
export function isLockAcquired() {
  return lockAcquired;
}

/**
 * Acquires an exclusive PostgreSQL session-level advisory lock on opsflow_test.
 * Uses a single dedicated pg.Client connection that is retained for the entire lock lifetime.
 * If another process holds the lock, aborts immediately without modifying any records.
 */
export async function acquireExclusiveTestLock(connectionString, ClientClass = Client) {
  if (lockAcquired && testLockClient) {
    return true; // Already acquired in this process
  }

  const client = new ClientClass({ connectionString });
  await client.connect();

  try {
    // 1. Verify database and user identity on dedicated connection before acquiring lock
    await verifyRawClientIdentity(client);

    const res = await client.query('SELECT pg_try_advisory_lock($1) as acquired;', [
      INTEGRATION_TEST_ADVISORY_LOCK_ID,
    ]);

    const acquired = res.rows && res.rows[0] && (res.rows[0].acquired === true || res.rows[0].acquired === 't');

    if (!acquired) {
      throw new Error(
        'CRITICAL SAFETY ABORT: Another integration test process is currently holding the exclusive PostgreSQL advisory lock on opsflow_test. Aborting to prevent cross-process data interference.'
      );
    }

    testLockClient = client;
    lockAcquired = true;
    return true;
  } catch (err) {
    if (!lockAcquired) {
      try {
        await client.end();
      } catch (_e) {
        // Ignore disconnect error
      }
    }
    throw err;
  }
}

/**
 * Releases the exclusive session-level advisory lock and closes the dedicated lock connection.
 */
export async function releaseExclusiveTestLock() {
  if (testLockClient) {
    let unlockError = null;
    try {
      if (lockAcquired) {
        const res = await testLockClient.query('SELECT pg_advisory_unlock($1) as unlocked;', [
          INTEGRATION_TEST_ADVISORY_LOCK_ID,
        ]);
        const unlocked = res.rows && res.rows[0] && (res.rows[0].unlocked === true || res.rows[0].unlocked === 't');
        if (!unlocked) {
          unlockError = new Error(
            `Failed to release exclusive advisory lock (${INTEGRATION_TEST_ADVISORY_LOCK_ID}): PostgreSQL returned false.`
          );
        }
      }
    } catch (e) {
      unlockError = e;
    } finally {
      lockAcquired = false;
      try {
        await testLockClient.end();
      } catch (e) {
        unlockError = unlockError || e;
      }
      testLockClient = null;
    }

    if (unlockError) {
      throw unlockError;
    }
  } else {
    lockAcquired = false;
  }
}

/**
 * Verifies database identity using the ACTUAL Prisma Client instance responsible for fixtures and cleanup.
 * Guarantees Prisma is querying opsflow_test as opsflow_test_app before any write or deletion.
 */
export async function verifyPrismaClientIdentity(prisma) {
  if (!prisma || typeof prisma.$queryRaw !== 'function') {
    throw new Error('Safety Violation: A valid PrismaClient instance is required for identity verification.');
  }

  const rows = await prisma.$queryRaw`SELECT current_database() as db, current_user as usr;`;
  if (!rows || rows.length === 0) {
    throw new Error('CRITICAL SAFETY ABORT: Prisma Client identity query returned no rows.');
  }

  const { db, usr } = rows[0];

  if (db !== 'opsflow_test') {
    throw new Error(
      `CRITICAL SAFETY ABORT: Prisma Client connected to unexpected database "${db}" instead of "opsflow_test"!`
    );
  }

  if (usr !== 'opsflow_test_app') {
    throw new Error(
      `CRITICAL SAFETY ABORT: Prisma Client connected as unexpected user "${usr}" instead of "opsflow_test_app"!`
    );
  }

  return { db, usr };
}

/**
 * Initializes and verifies the test database environment before any test execution:
 * 1. Forces NODE_ENV=test
 * 2. Validates DATABASE_URL targets localhost:5432/opsflow_test with opsflow_test_app
 * 3. Acquires exclusive PostgreSQL session advisory lock on a dedicated connection
 * 4. Verifies live PostgreSQL identity on standalone connection
 * 5. Instantiates PrismaClient with @prisma/adapter-pg
 * 6. Verifies live PostgreSQL identity using the actual PrismaClient instance
 */
/**
 * Verifies live PostgreSQL advisory lock ownership against pg_locks.
 * Confirms that the lock (ID: 84729104) is actively held and granted to the coordinator's backend session.
 * Prevents spoofed or inherited environment variables from bypassing lock safety.
 */
export async function verifyRunnerAdvisoryLockOwnership(prisma, expectedBackendPid = process.env.OPSFLOW_RUNNER_LOCK_BACKEND_PID) {
  if (!prisma || typeof prisma.$queryRaw !== 'function') {
    throw new Error('Safety Violation: A valid PrismaClient instance is required for lock verification.');
  }

  const pid = parseInt(expectedBackendPid, 10);
  if (!pid || isNaN(pid)) {
    throw new Error(
      'CRITICAL SAFETY ABORT: Integration tests cannot be executed directly without an active runner lock backend PID. Please run via "npm run test:integration" or "node src/run-integration-tests.js".'
    );
  }

  const rows = await prisma.$queryRaw`
    SELECT pid, granted
    FROM pg_locks
    WHERE locktype = 'advisory' AND objid = ${INTEGRATION_TEST_ADVISORY_LOCK_ID};
  `;

  const lockRow = rows && rows.find((r) => r.pid === pid && (r.granted === true || r.granted === 't'));

  if (!lockRow) {
    throw new Error(
      `CRITICAL SAFETY ABORT: Runner advisory lock ownership could not be verified in PostgreSQL! Expected lock ID ${INTEGRATION_TEST_ADVISORY_LOCK_ID} on backend PID ${pid}, but no granted lock was found.`
    );
  }

  return true;
}

/**
 * Initializes and verifies the test database environment before any test execution:
 * 1. Forces NODE_ENV=test
 * 2. Validates DATABASE_URL targets localhost:5432/opsflow_test with opsflow_test_app
 * 3. Enforces runner coordination tokens (OPSFLOW_INTEGRATION_LOCK_ACTIVE, OPSFLOW_RUNNER_LOCK_BACKEND_PID)
 * 4. Pre-verifies standalone connection identity
 * 5. Instantiates PrismaClient with @prisma/adapter-pg
 * 6. Verifies live PostgreSQL identity using the actual PrismaClient instance
 * 7. Verifies live PostgreSQL advisory lock ownership on the runner's backend PID
 */
export async function setupTestDatabase() {
  loadTestEnv();
  const testUrl = process.env.DATABASE_URL;
  validateTestDatabaseUrl(testUrl, process.env.NODE_ENV);

  // 1. Enforce process-wide lock lifecycle coordination
  if (process.env.OPSFLOW_INTEGRATION_LOCK_ACTIVE !== 'true' || !process.env.OPSFLOW_RUNNER_LOCK_BACKEND_PID) {
    throw new Error(
      'CRITICAL SAFETY ABORT: Integration tests must be executed via the dedicated integration test runner ("npm run test:integration" or "node src/run-integration-tests.js") to ensure continuous process-wide advisory lock protection.'
    );
  }

  // 2. Pre-verify standalone connection identity
  await verifyLiveTestDatabase(testUrl);

  // 3. Initialize PrismaClient if not already created
  if (!testPrismaInstance) {
    testPoolInstance = new Pool({
      connectionString: testUrl,
      max: 5,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 5000,
      statement_timeout: 10000,
    });

    testPoolInstance.on('error', (err) => {
      console.error('[Test Database Pool] Unexpected error on idle client:', err.message);
    });

    testAdapterInstance = new PrismaPg(testPoolInstance);
    testPrismaInstance = new PrismaClient({
      adapter: testAdapterInstance,
      log: [
        { level: 'warn', emit: 'event' },
        { level: 'error', emit: 'event' },
      ],
    });

    await testPrismaInstance.$connect();

    // 4. Verify identity through the ACTUAL Prisma client connection
    await verifyPrismaClientIdentity(testPrismaInstance);

    // 5. Verify live advisory lock ownership against PostgreSQL pg_locks
    await verifyRunnerAdvisoryLockOwnership(testPrismaInstance);
  }

  return testPrismaInstance;
}

/**
 * Returns the singleton test Prisma Client instance.
 */
export function getTestPrismaClient() {
  if (!testPrismaInstance) {
    throw new Error('Test Prisma Client has not been initialized. Call setupTestDatabase() first.');
  }
  return testPrismaInstance;
}

/**
 * Disconnects the test Prisma Client and closes the connection pool.
 * Only releases the advisory lock if it was acquired locally within this process.
 */
export async function disconnectTestDatabase() {
  let disconnectError = null;

  if (testPrismaInstance) {
    try {
      await testPrismaInstance.$disconnect();
    } catch (e) {
      disconnectError = e;
    }
    testPrismaInstance = null;
  }

  if (testPoolInstance) {
    try {
      await testPoolInstance.end();
    } catch (e) {
      disconnectError = disconnectError || e;
    }
    testPoolInstance = null;
    testAdapterInstance = null;
  }

  // Only release the exclusive advisory lock if acquired locally in this process
  if (lockAcquired && testLockClient) {
    try {
      await releaseExclusiveTestLock();
    } catch (e) {
      disconnectError = disconnectError || e;
    }
  }

  if (disconnectError) {
    throw disconnectError;
  }
}
