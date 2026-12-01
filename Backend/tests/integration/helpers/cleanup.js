import {
  validateTestDatabaseUrl,
  verifyLiveTestDatabase,
} from '../../../src/config/testDbGuards.js';
import { verifyPrismaClientIdentity } from './testDatabase.js';

/**
 * In-memory registry of created fixture IDs to enable deterministic, fine-grained cleanup.
 * Tracked per-process to ensure concurrent test processes cannot interfere with each other's records.
 */
const trackedRecords = {
  invitations: new Set(),
  authTokens: new Set(),
  sessions: new Set(),
  memberships: new Set(),
  organizations: new Set(),
  users: new Set(),
};

/**
 * Tracks a record ID for cleanup.
 */
export function trackRecord(type, id) {
  if (trackedRecords[type]) {
    trackedRecords[type].add(id);
  }
}

/**
 * Untracks a record ID if it was already deleted by an explicit test assertion.
 */
export function untrackRecord(type, id) {
  if (trackedRecords[type]) {
    trackedRecords[type].delete(id);
  }
}

/**
 * Returns a read-only snapshot of currently tracked record IDs.
 * Useful for diagnostics and regression verification.
 */
export function getTrackedRecords() {
  return {
    invitations: Array.from(trackedRecords.invitations),
    authTokens: Array.from(trackedRecords.authTokens),
    sessions: Array.from(trackedRecords.sessions),
    memberships: Array.from(trackedRecords.memberships),
    organizations: Array.from(trackedRecords.organizations),
    users: Array.from(trackedRecords.users),
  };
}

/**
 * Clears the tracking registry without performing database deletion.
 */
export function resetTrackedRecords() {
  for (const set of Object.values(trackedRecords)) {
    set.clear();
  }
}

/**
 * Hook allowing dependency injection in unit tests to test cleanup algorithms
 * independently of live PostgreSQL connectivity.
 */
let safetyAssertionHook = async (prisma) => {
  const url = process.env.DATABASE_URL;
  validateTestDatabaseUrl(url, process.env.NODE_ENV);
  await verifyLiveTestDatabase(url);
  if (prisma && typeof prisma.$queryRaw === 'function') {
    await verifyPrismaClientIdentity(prisma);
  }
};

export function setSafetyAssertionHook(fn) {
  safetyAssertionHook = fn;
}

export function resetSafetyAssertionHook() {
  safetyAssertionHook = async (prisma) => {
    const url = process.env.DATABASE_URL;
    validateTestDatabaseUrl(url, process.env.NODE_ENV);
    await verifyLiveTestDatabase(url);
    if (prisma && typeof prisma.$queryRaw === 'function') {
      await verifyPrismaClientIdentity(prisma);
    }
  };
}

/**
 * Asserts database safety guards before any database verification or cleanup operation.
 * Verifies live database identity and verifies identity through the ACTUAL Prisma client.
 */
export async function assertSafetyBeforeCleanup(prisma) {
  await safetyAssertionHook(prisma);
}

/**
 * Verifies database identity and asserts that all six application tables are completely empty
 * before test execution begins.
 * If unexpected existing records are detected, aborts immediately WITHOUT deleting any data.
 */
export async function verifyNoUnexpectedPreExistingRecords(prisma) {
  await assertSafetyBeforeCleanup(prisma);

  const counts = {
    invitations: await prisma.invitation.count(),
    authTokens: await prisma.authToken.count(),
    sessions: await prisma.session.count(),
    memberships: await prisma.membership.count(),
    organizations: await prisma.organization.count(),
    users: await prisma.user.count(),
  };

  const nonZero = Object.entries(counts).filter(([, count]) => count > 0);

  if (nonZero.length > 0) {
    const details = nonZero.map(([table, count]) => `${table}: ${count}`).join(', ');
    throw new Error(
      `Safety Abort: Unexpected pre-existing records detected in opsflow_test prior to integration test execution. Aborting without deleting existing data: ${details}`
    );
  }

  return true;
}

/**
 * Deterministically deletes ONLY explicitly tracked fixture records in reverse
 * foreign-key dependency order:
 * 1. Invitations (references memberships, organizations)
 * 2. Auth tokens (references users)
 * 3. Sessions (references users)
 * 4. Memberships (references users, organizations)
 * 5. Organizations
 * 6. Users
 *
 * If a deletion fails, the un-deleted IDs are preserved in trackedRecords so the failure
 * remains fully diagnosable.
 */
export async function cleanTrackedRecords(prisma) {
  await assertSafetyBeforeCleanup(prisma);

  const errors = [];

  // 1. Invitations
  if (trackedRecords.invitations.size > 0) {
    const ids = Array.from(trackedRecords.invitations);
    try {
      await prisma.invitation.deleteMany({ where: { id: { in: ids } } });
      trackedRecords.invitations.clear();
    } catch (err) {
      errors.push(`Failed to delete tracked invitations [${ids.join(', ')}]: ${err.message}`);
    }
  }

  // 2. Auth tokens
  if (trackedRecords.authTokens.size > 0) {
    const ids = Array.from(trackedRecords.authTokens);
    try {
      await prisma.authToken.deleteMany({ where: { id: { in: ids } } });
      trackedRecords.authTokens.clear();
    } catch (err) {
      errors.push(`Failed to delete tracked authTokens [${ids.join(', ')}]: ${err.message}`);
    }
  }

  // 3. Sessions
  if (trackedRecords.sessions.size > 0) {
    const ids = Array.from(trackedRecords.sessions);
    try {
      await prisma.session.deleteMany({ where: { id: { in: ids } } });
      trackedRecords.sessions.clear();
    } catch (err) {
      errors.push(`Failed to delete tracked sessions [${ids.join(', ')}]: ${err.message}`);
    }
  }

  // 4. Memberships
  if (trackedRecords.memberships.size > 0) {
    const ids = Array.from(trackedRecords.memberships);
    try {
      await prisma.membership.deleteMany({ where: { id: { in: ids } } });
      trackedRecords.memberships.clear();
    } catch (err) {
      errors.push(`Failed to delete tracked memberships [${ids.join(', ')}]: ${err.message}`);
    }
  }

  // 5. Organizations
  if (trackedRecords.organizations.size > 0) {
    const ids = Array.from(trackedRecords.organizations);
    try {
      await prisma.organization.deleteMany({ where: { id: { in: ids } } });
      trackedRecords.organizations.clear();
    } catch (err) {
      errors.push(`Failed to delete tracked organizations [${ids.join(', ')}]: ${err.message}`);
    }
  }

  // 6. Users
  if (trackedRecords.users.size > 0) {
    const ids = Array.from(trackedRecords.users);
    try {
      await prisma.user.deleteMany({ where: { id: { in: ids } } });
      trackedRecords.users.clear();
    } catch (err) {
      errors.push(`Failed to delete tracked users [${ids.join(', ')}]: ${err.message}`);
    }
  }

  if (errors.length > 0) {
    throw new Error(
      `Cleanup Failure: Could not clean all tracked records. Tracked IDs preserved for diagnostics.\n${errors.join('\n')}`
    );
  }
}

/**
 * Verifies that all six application tables in opsflow_test contain zero records.
 * Throws a descriptive error if any residual data is detected.
 */
export async function verifyAllTablesEmpty(prisma) {
  await assertSafetyBeforeCleanup(prisma);

  const counts = {
    invitations: await prisma.invitation.count(),
    authTokens: await prisma.authToken.count(),
    sessions: await prisma.session.count(),
    memberships: await prisma.membership.count(),
    organizations: await prisma.organization.count(),
    users: await prisma.user.count(),
  };

  const nonZero = Object.entries(counts).filter(([, count]) => count > 0);

  if (nonZero.length > 0) {
    const details = nonZero.map(([table, count]) => `${table}: ${count}`).join(', ');
    throw new Error(`Residual Test Data Detected! Tables are not empty: ${details}`);
  }

  return true;
}
