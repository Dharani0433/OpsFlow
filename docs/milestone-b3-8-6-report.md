# OpsFlow — Milestone B3.8.6 Completion Report: Transaction, Concurrency & Tenant Isolation Testing

**Project:** OpsFlow — Multi-tenant Enterprise SaaS Platform
**Milestone:** Phase 2.4, Milestone B3.8.6: Transaction, Concurrency and Tenant Isolation Testing
**Branch:** `feature/authentication-backend`
**Date:** November 28, 2026
**Status:** Completed & Fully Verified

---

## 1. Executive Summary

Milestone B3.8.6 completes comprehensive database integration testing of transaction atomicity, rollback behavior, concurrent operation safety, conditional token consumption, invitation lifecycle transitions, and multi-tenant query scoping against PostgreSQL 18.6 using the dedicated `opsflow_test` database and isolated `opsflow_test_app` role.

This milestone introduced a process-wide integration test runner (`run-integration-tests.js`) maintaining continuous exclusive PostgreSQL session advisory locking across the entire test command, and added 8 new integration test suites across transactions and tenancy.

### Comprehensive Automated Test Execution Summary

| Test Category | Suite Count | Total Tests | Passed | Failed |
|---|---|---|---|---|
| **Backend Unit Tests** | 5 suites | 99 tests | 99 | 0 |
| **Backend CRUD Integration Tests** | 6 suites | 26 tests | 26 | 0 |
| **Backend Constraint Integration Tests** | 6 suites | 60 tests | 60 | 0 |
| **Backend Transaction Integration Tests** | 5 suites | 37 tests | 37 | 0 |
| **Backend Tenancy Integration Tests** | 3 suites | 14 tests | 14 | 0 |
| **Total Backend Automated Tests** | **25 suites** | **236 tests** | **236** | **0** |
| **Frontend Form & Validation Tests** | 14 suites | 61 tests | 61 | 0 |
| **Total Project Automated Tests** | **39 suites** | **297 tests** | **297** | **0** |

---

## 2. Files Created and Modified

### Files Created:
1. `Backend/src/run-integration-tests.js`: Dedicated integration test runner with continuous process-wide PostgreSQL session advisory lock lifecycle management, connection health monitoring, and pre/post empty database assertions.
2. `Backend/src/lock-worker.js`: Child worker process used for deterministic concurrent-process lock testing via Node.js IPC.
3. `Backend/src/demo-concurrent-lock.js`: Real concurrent-process locking demonstration script proving Process B fails safely while Process A holds the lock, Process A releases, and Process C acquires.
4. `Backend/tests/integration/transactions/registration.transactions.test.js`: Atomic registration transaction tests, rollback on duplicate slug/membership failures, and concurrent registration conflicts.
5. `Backend/tests/integration/transactions/authTokens.transactions.test.js`: Atomic conditional token consumption for EMAIL_VERIFICATION and PASSWORD_RESET, replay protection, boundary checks, and concurrent consumption.
6. `Backend/tests/integration/transactions/invitations.transactions.test.js`: Atomic invitation acceptance, conditional state transitions, rollback on membership conflict, and concurrent acceptance.
7. `Backend/tests/integration/transactions/sessions.transactions.test.js`: Multi-session management, isolated session revocation, and atomic logout transactions.
8. `Backend/tests/integration/transactions/concurrency.transactions.test.js`: Concurrent invitation creation, partial unique index concurrency, and atomic expired pending invitation replacement.
9. `Backend/tests/integration/tenancy/memberships.tenancy.test.js`: Multi-tenant organization isolation (User OWNER in Org A, DEVELOPER in Org B, non-member in Org C), and deletion restrictions on both ACTIVE and SUSPENDED memberships.
10. `Backend/tests/integration/tenancy/invitations.tenancy.test.js`: Cross-organization inviter isolation via composite foreign key, and organization-scoped invitation filtering.
11. `Backend/tests/integration/tenancy/scopedQueries.tenancy.test.js`: Tenant-scoped query filtering, active membership constraints, and controlled demonstration proving unrestricted queries access multi-tenant data in the absence of application-level scoping.
12. `docs/milestone-b3-8-6-report.md`: Milestone completion documentation.

### Files Modified:
1. `Backend/package.json`: Updated `test:integration` script to execute via `node src/run-integration-tests.js tests/integration --runInBand`.
2. `Backend/tests/integration/helpers/testDatabase.js`: Added `verifyRawClientIdentity(client)`, integrated raw client verification in `acquireExclusiveTestLock`, prevented standalone entry-point bypass unless `OPSFLOW_INTEGRATION_LOCK_ACTIVE` or `ALLOW_STANDALONE_LOCK` is set, and retained runner-held advisory lock across suites.
3. `Backend/tests/integration/helpers/cleanup.js`: Integrated `verifyPrismaClientIdentity(prisma)` directly into `assertSafetyBeforeCleanup(prisma)` immediately before all fixture cleanup and table verification routines.
4. `Backend/tests/integration/helpers/fixtures.js`: Ensured `createdAt` precedes `revokedAt` and `acceptedAt` by 5000ms when creating historical fixtures to strictly respect `chk_invitations_status_timestamps`.
5. `Backend/tests/lockAndIdentitySafety.test.js`: Added unit tests for `verifyRawClientIdentity`, runner entry-point enforcement, and unlock failure handling (increased suite from 8 to 16 unit tests).

---

## 3. Dedicated Integration Test Runner & Advisory Lock Lifecycle

### Design Rationale:
In B3.8.5, advisory locking was managed per-suite in module memory, which released the lock between individual Jest suites. To eliminate this window of vulnerability, `Backend/src/run-integration-tests.js` was created.

### Key Architectural Properties:
1. **Continuous Lock Retention:** A single, dedicated `pg.Client` connection acquires `pg_try_advisory_lock(84729104)` BEFORE Jest is spawned, retains that connection continuously while Jest executes all 20 integration suites sequentially, and releases the lock only after Jest exits and post-flight verification completes.
2. **Dedicated Connection Health Monitoring:** The runner attaches `error` and `end` listeners to the dedicated lock client. If the connection drops during test execution, the runner immediately terminates (`SIGTERM`) the child Jest process to prevent any unprotected database operations.
3. **Entry-Point Bypass Prevention:** `setupTestDatabase()` checks `process.env.OPSFLOW_INTEGRATION_LOCK_ACTIVE === 'true'`. Direct Jest invocations that bypass the runner abort immediately with `CRITICAL SAFETY ABORT`, unless explicit opt-in `ALLOW_STANDALONE_LOCK=true` is provided.
4. **Pre-flight & Post-flight Verification:** The runner directly queries table counts before launching Jest (aborting non-destructively if pre-existing rows exist) and verifies zero residual rows across all 6 application tables after Jest exits.
5. **Robust Unlock Validation:** The runner checks that `pg_advisory_unlock(84729104)` returns `true` and logs an error if the lock was unexpectedly lost.

### Complete Source Code: `Backend/src/run-integration-tests.js`

```javascript
import pg from 'pg';
import { spawn } from 'child_process';
import {
  loadTestEnv,
  validateTestDatabaseUrl,
} from './config/testDbGuards.js';

const { Client } = pg;

export const INTEGRATION_TEST_ADVISORY_LOCK_ID = 84729104;

export async function runIntegrationTests(jestArgs = process.argv.slice(2)) {
  loadTestEnv();
  const testUrl = process.env.DATABASE_URL;
  validateTestDatabaseUrl(testUrl, process.env.NODE_ENV);

  console.log('=== OPSFLOW EXCLUSIVE INTEGRATION TEST RUNNER ===');
  console.log('[Lock Runner] Connecting dedicated advisory lock client to opsflow_test...');

  const client = new Client({
    connectionString: testUrl,
    connectionTimeoutMillis: 5000,
    statement_timeout: 10000,
  });

  let lockAcquired = false;
  let lockLost = false;
  let isCleanShutdown = false;
  let childProcess = null;

  // Monitor dedicated lock connection for unexpected loss
  client.on('error', (err) => {
    if (isCleanShutdown) return;
    console.error('[Lock Runner] CRITICAL: Dedicated lock connection encountered error:', err.message);
    lockLost = true;
    if (childProcess && !childProcess.killed) {
      console.error('[Lock Runner] Terminating child test process immediately due to connection loss...');
      childProcess.kill('SIGTERM');
    }
  });

  client.on('end', () => {
    if (isCleanShutdown) return;
    if (lockAcquired) {
      console.error('[Lock Runner] CRITICAL: Dedicated lock connection unexpectedly closed!');
      lockLost = true;
      if (childProcess && !childProcess.killed) {
        console.error('[Lock Runner] Terminating child test process immediately due to lock closure...');
        childProcess.kill('SIGTERM');
      }
    }
  });

  try {
    await client.connect();

    // 1. Verify connection database and user identity
    const identityRes = await client.query('SELECT current_database() as db, current_user as usr;');
    const { db, usr } = identityRes.rows[0];

    if (db !== 'opsflow_test' || usr !== 'opsflow_test_app') {
      throw new Error(
        `CRITICAL SAFETY ABORT: Dedicated lock connection connected to unexpected database "${db}" (expected "opsflow_test") or user "${usr}" (expected "opsflow_test_app")!`
      );
    }
    console.log(`[Lock Runner] Connection identity verified: db="${db}", user="${usr}".`);

    // 2. Acquire exclusive session advisory lock
    console.log(`[Lock Runner] Acquiring exclusive session advisory lock (ID: ${INTEGRATION_TEST_ADVISORY_LOCK_ID})...`);
    const lockRes = await client.query('SELECT pg_try_advisory_lock($1) as acquired;', [
      INTEGRATION_TEST_ADVISORY_LOCK_ID,
    ]);

    const acquired = lockRes.rows && lockRes.rows[0] && (lockRes.rows[0].acquired === true || lockRes.rows[0].acquired === 't');

    if (!acquired) {
      throw new Error(
        'CRITICAL SAFETY ABORT: Another integration test process is currently holding the exclusive PostgreSQL advisory lock on opsflow_test. Aborting to prevent cross-process data interference.'
      );
    }

    lockAcquired = true;
    console.log('[Lock Runner] Exclusive advisory lock acquired successfully. Holding continuously across all suites.');

    // 3. Pre-flight check: ensure application tables are completely empty
    const countRes = await client.query(`
      SELECT
        (SELECT count(*) FROM "users") as users,
        (SELECT count(*) FROM "organizations") as organizations,
        (SELECT count(*) FROM "memberships") as memberships,
        (SELECT count(*) FROM "sessions") as sessions,
        (SELECT count(*) FROM "auth_tokens") as auth_tokens,
        (SELECT count(*) FROM "invitations") as invitations;
    `);

    const preCounts = countRes.rows[0];
    const nonZeroPre = Object.entries(preCounts).filter(([, count]) => Number(count) > 0);

    if (nonZeroPre.length > 0) {
      const details = nonZeroPre.map(([table, count]) => `${table}: ${count}`).join(', ');
      throw new Error(
        `Safety Abort: Unexpected pre-existing records detected in opsflow_test prior to integration test execution: ${details}. Aborting without modifying data.`
      );
    }
    console.log('[Lock Runner] Pre-flight check passed: all application tables verified empty.');

    // 4. Launch Jest in child process with active lock token
    const forwardArgs = jestArgs.length > 0 ? jestArgs : ['tests/integration', '--runInBand'];
    console.log(`[Lock Runner] Spawning Jest: node --experimental-vm-modules node_modules/jest/bin/jest.js ${forwardArgs.join(' ')}`);

    const exitCode = await new Promise((resolve) => {
      childProcess = spawn(
        process.execPath,
        ['--experimental-vm-modules', 'node_modules/jest/bin/jest.js', ...forwardArgs],
        {
          stdio: 'inherit',
          env: {
            ...process.env,
            OPSFLOW_INTEGRATION_LOCK_ACTIVE: 'true',
            OPSFLOW_INTEGRATION_LOCK_PID: String(process.pid),
          },
        }
      );

      const handleSignal = (sig) => {
        console.log(`\n[Lock Runner] Received ${sig}, forwarding to child test process...`);
        if (childProcess && !childProcess.killed) {
          childProcess.kill(sig);
        }
      };

      process.on('SIGINT', handleSignal);
      process.on('SIGTERM', handleSignal);

      childProcess.on('close', (code) => {
        process.removeListener('SIGINT', handleSignal);
        process.removeListener('SIGTERM', handleSignal);
        resolve(code ?? 1);
      });
    });

    if (lockLost) {
      throw new Error('CRITICAL SAFETY FAILURE: The dedicated lock connection was lost during test execution!');
    }

    // 5. Post-flight check: verify all tables empty
    console.log('[Lock Runner] Jest exited. Verifying final database state in opsflow_test...');
    const postCountRes = await client.query(`
      SELECT
        (SELECT count(*) FROM "users") as users,
        (SELECT count(*) FROM "organizations") as organizations,
        (SELECT count(*) FROM "memberships") as memberships,
        (SELECT count(*) FROM "sessions") as sessions,
        (SELECT count(*) FROM "auth_tokens") as auth_tokens,
        (SELECT count(*) FROM "invitations") as invitations;
    `);

    const postCounts = postCountRes.rows[0];
    const nonZeroPost = Object.entries(postCounts).filter(([, count]) => Number(count) > 0);

    if (nonZeroPost.length > 0) {
      const details = nonZeroPost.map(([table, count]) => `${table}: ${count}`).join(', ');
      console.error(`[Lock Runner] CRITICAL SAFETY VIOLATION: Residual test records detected after test execution: ${details}`);
      process.exitCode = 1;
    } else {
      console.log('[Lock Runner] Post-flight check passed: all 6 application tables confirmed clean (0 rows).');
      process.exitCode = exitCode;
    }

    return exitCode;
  } finally {
    isCleanShutdown = true;
    // 6. Release advisory lock and close client safely
    if (lockAcquired && !lockLost) {
      try {
        console.log('[Lock Runner] Releasing exclusive session advisory lock...');
        const unlockRes = await client.query('SELECT pg_advisory_unlock($1) as unlocked;', [
          INTEGRATION_TEST_ADVISORY_LOCK_ID,
        ]);
        const unlocked = unlockRes.rows && unlockRes.rows[0] && (unlockRes.rows[0].unlocked === true || unlockRes.rows[0].unlocked === 't');
        if (!unlocked) {
          console.error('[Lock Runner] WARNING: PostgreSQL reported advisory lock was not held or could not be unlocked.');
        } else {
          console.log('[Lock Runner] Advisory lock released successfully.');
        }
      } catch (err) {
        console.error('[Lock Runner] Error releasing advisory lock:', err.message);
      }
    }

    try {
      await client.end();
      console.log('[Lock Runner] Dedicated lock connection closed.');
    } catch (_err) {
      // Ignore client end error
    }
  }
}
```

---

## 4. Real Concurrent-Process Demonstration Outputs

To prove that PostgreSQL session advisory locking prevents concurrent integration processes from interfering with each other, `node src/demo-concurrent-lock.js` was executed using deterministic Node.js IPC synchronization.

### Exact Terminal Output:

```
================================================================
OPSFLOW B3.8.6: REAL CONCURRENT-PROCESS LOCKING DEMONSTRATION
================================================================
Target database: opsflow_test on localhost:5432
[Coordinator] Initial opsflow_test row counts: {"users":"0","organizations":"0","memberships":"0","sessions":"0","auth_tokens":"0","invitations":"0"}

--- STEP 1: Launching Process A ---
[PROCESS_A] Starting worker (PID: 19888)...
[PROCESS_A] Attempting to acquire exclusive advisory lock...
[PROCESS_A] Lock acquired successfully.
[Coordinator] Deterministic Signal Received: Process A (PID: 19888) holds exclusive lock.

--- STEP 2: Launching Process B (Concurrent Attempt) ---
[PROCESS_B] Starting worker (PID: 13700)...
[PROCESS_B] Attempting to acquire exclusive advisory lock...
[PROCESS_B] Aborted: CRITICAL SAFETY ABORT: Another integration test process is currently holding the exclusive PostgreSQL advisory lock on opsflow_test. Aborting to prevent cross-process data interference.

--- STEP 3: Verifying Process B Safe Abort ---
[Coordinator] Process B Exit Code: 1 (Expected: 1)
[Coordinator] Verified: Process B failed safely with exit code 1.
[Coordinator] opsflow_test row counts after Process B abort: {"users":"0","organizations":"0","memberships":"0","sessions":"0","auth_tokens":"0","invitations":"0"}

--- STEP 4: Signalling Process A to Release Lock ---
[PROCESS_A] Received RELEASE signal from coordinator.
[PROCESS_A] Advisory lock released successfully.
[Coordinator] Process A Exit Code: 0 (Expected: 0)
[Coordinator] Verified: Process A released the lock and exited cleanly.

--- STEP 5: Launching Process C (Post-Release Acquisition) ---
[PROCESS_C] Starting worker (PID: 18692)...
[PROCESS_C] Attempting to acquire exclusive advisory lock...
[PROCESS_C] Lock acquired successfully.
[PROCESS_C] Process C successfully verified lock acquisition.
[PROCESS_C] Advisory lock released successfully.

[Coordinator] Process C Exit Code: 0 (Expected: 0)
[Coordinator] Verified: Process C successfully acquired and released lock.

[Coordinator] Final opsflow_test row counts: {"users":"0","organizations":"0","memberships":"0","sessions":"0","auth_tokens":"0","invitations":"0"}

================================================================
DEMONSTRATION COMPLETED SUCCESSFULLY: 100% PASS
================================================================
```

---

## 5. Actual Client Identity Verification Implementation

Both raw PostgreSQL clients and the live Prisma Client instance are verified immediately before operations and before cleanup:

1. **`verifyRawClientIdentity(client)`:**
   ```javascript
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
       throw new Error(`CRITICAL SAFETY ABORT: Raw client connected to unexpected database "${db}" instead of "opsflow_test"!`);
     }
     if (usr !== 'opsflow_test_app') {
       throw new Error(`CRITICAL SAFETY ABORT: Raw client connected as unexpected user "${usr}" instead of "opsflow_test_app"!`);
     }
     return { db, usr };
   }
   ```
2. **`verifyPrismaClientIdentity(prisma)` in Cleanup Lifecycle:**
   `assertSafetyBeforeCleanup(prisma)` in `cleanup.js` invokes `verifyPrismaClientIdentity(prisma)` directly before `cleanTrackedRecords`, `verifyNoUnexpectedPreExistingRecords`, and `verifyAllTablesEmpty`.

---

## 6. Transaction & Tenancy Test Coverage Matrix

### 6.1 Registration Transactions (`registration.transactions.test.js`)

| Test Scenario | Transaction Behavior | Injected Error / Conflict | Expected Code | Actual Result |
|---|---|---|---|---|
| Atomic Registration | User, Org, OWNER Membership created together | None | Success | Committed & Verified |
| Rollback on Duplicate Slug | User creation rolled back when org slug collides | Duplicate `uq_organizations_slug` | `P2002` / `23505` | 0 orphaned users |
| Rollback on Membership FK | User and Org rolled back on invalid membership | Nonexistent `userId` FK | `P2003` / `23503` | 0 orphaned records |
| Rollback on User Exception | User creation rolled back | Intentional exception after User | Application Error | 0 orphaned users |
| Rollback on Org Exception | User and Org rolled back | Intentional exception after Org | Application Error | 0 orphaned records |
| Rollback on Membership Exception | Entire registration rolled back | Intentional exception after Membership | Application Error | 0 orphaned records |
| Concurrent Same Email | Two registrations with same email, distinct slugs | Unique `uq_users_email` | `P2002` / `23505` | Exactly 1 success, 0 orphans |
| Concurrent Same Slug | Two registrations with distinct emails, same slug | Unique `uq_organizations_slug` | `P2002` / `23505` | Exactly 1 success, 0 orphans |

### 6.2 Authentication Token Transactions (`authTokens.transactions.test.js`)

| Test Scenario | Invariant & Atomic Pattern | Condition Evaluated | Expected Result | Actual Result |
|---|---|---|---|---|
| Valid Unused Token | Conditional single-statement update | `usedAt: null, revokedAt: null, expiresAt > now` | `count === 1` | Consumed |
| Replay Prevention | Re-consuming an already used token | `usedAt: null` | `count === 0` | Rejected |
| Expired Token | Consumption timestamp past `expiresAt` | `expiresAt > now` | `count === 0` | Rejected |
| Boundary Check | Consumption timestamp equal to `expiresAt` | `expiresAt > now` | `count === 0` | Rejected |
| Revoked Token | Token with populated `revokedAt` | `revokedAt: null` | `count === 0` | Rejected |
| Wrong Token Type | Consuming EMAIL_VERIFICATION as PASSWORD_RESET | `type: expectedType` | `count === 0` | Rejected |
| Unknown Token ID | Bogus UUID | Matching primary ID | `count === 0` | Rejected |
| Concurrent Consumption | Two simultaneous consumption attempts | Atomic `updateMany` | Exactly 1 success, 1 fail | Verified |
| Transaction Rollback | Subsequent failure after token consumption | Injected exception | Consumption rolled back | Unused |
| Atomic Email Verification | Token consumption + User `emailVerifiedAt` | Same transaction | Atomic commit | Both updated |

### 6.3 Invitation Transactions (`invitations.transactions.test.js`)

| Test Scenario | Invariant & Atomic Pattern | Error / Condition | Expected Result | Actual Result |
|---|---|---|---|---|
| Atomic Acceptance | State to ACCEPTED + Membership creation | Valid pending invite | Success | Both committed |
| Rollback on Membership Failure | Invitation status update rolled back | Injected failure after invite update | Rollback | Invitation remains PENDING |
| Rollback Post-Membership | Both invite update and membership rolled back | Injected failure after membership | Rollback | Invitation PENDING, 0 members |
| Replay Prevention | Accepting already ACCEPTED invitation | `status === 'PENDING'` | Rejected (`count === 0`) | Rejected |
| Revoked Acceptance | Accepting REVOKED invitation | `status === 'PENDING'` | Rejected (`count === 0`) | Rejected |
| Expired Acceptance | Accepting expired invitation | `expiresAt > now` | Rejected (`count === 0`) | Rejected |
| Boundary Acceptance | Accepting at exact `expiresAt` | `expiresAt > now` | Rejected (`count === 0`) | Rejected |
| Mismatched User Email | Attempting acceptance with wrong user email | `invitation.email !== user.email` | Application Error | Rejected |
| Concurrent Acceptance | Two simultaneous acceptance attempts | Atomic conditional update | Exactly 1 success | 1 membership created |
| Existing Member Conflict | User already member of organization | `uq_memberships_user_organization` | `P2002` / `23505` | Invitation remains PENDING |

### 6.4 Concurrent Invitation & Replacement (`concurrency.transactions.test.js`)

| Test Scenario | Invariant & Atomic Pattern | Condition / Constraint | Expected Result | Actual Result |
|---|---|---|---|---|
| Concurrent Pending Invites | Simultaneous invites for same org + email | Partial unique index `uq_invitations_pending` | `P2002` / `23505` | Exactly 1 pending |
| Multi-Org Pending Invites | Different orgs invite same email concurrently | Partial unique index is org-scoped | Success | Both succeed |
| Expired Blocks Replacement | Expired pending invite blocks new invite | Un-revoked row satisfies `status = 'PENDING'` | `P2002` / `23505` | Blocked |
| Atomic Replacement | Revoke expired pending + create new invite | Same transaction (`updateMany` + `create`) | Success | Atomic transition |
| Rollback on Replacement Failure | Failure creating new invite | Injected error in replacement | Rollback | Old invite remains PENDING |
| Non-Expired Safe from Revocation | Active pending invite cannot be revoked by replacement | `expiresAt <= now` predicate | Rollback (`P2002`) | Active invite preserved |
| Concurrent Replacements | Two simultaneous replacement attempts | Partial unique index `uq_invitations_pending` | 1 success, 1 failure | Exactly 1 pending invite |

### 6.5 Session Transactions (`sessions.transactions.test.js`)

| Test Scenario | Lifecycle Guarantee | Query / Mutation Pattern | Expected Result | Actual Result |
|---|---|---|---|---|
| Multi-Session Coexistence | Same user holds multiple valid sessions | Multiple session fixtures | All valid | 3 active sessions |
| Targeted Revocation | Revoking session A does not affect session B | `where: { id: s1.id }` | s1 revoked, s2 active | Verified |
| Multi-User Revocation Isolation | Revoking user A sessions leaves user B active | `where: { userId: userA.id }` | User A revoked, B active | Verified |
| Atomic Logout & Profile Update | Session revocation + profile mutation | Interactive transaction | Both committed | Atomic |
| Rollback on Logout Failure | Failure in logout transaction | Injected exception | Session remains active | Verified |
| Conditional Session Lookup | Active session authentication query | `revokedAt IS NULL AND expiresAt > now` | Excludes revoked & expired | Verified |

### 6.6 Multi-Tenant Scoping & Query Isolation (`tenancy/*.test.js`)

| Test Suite | Isolation Invariant | Test Architecture | Result |
|---|---|---|---|
| `memberships.tenancy.test.js` | Multi-Tenant Setup | User is OWNER in Org A, DEVELOPER in Org B, non-member in Org C | Verified |
| `memberships.tenancy.test.js` | Status Isolation | Suspending in Org A preserves ACTIVE status in Org B | Verified |
| `memberships.tenancy.test.js` | Deletion Restrictions | Both ACTIVE and SUSPENDED memberships block User/Org deletion (`ON DELETE RESTRICT`) | `P2003` / `23503` |
| `invitations.tenancy.test.js` | Cross-Org Inviter Isolation | Inviter membership in Org A cannot create invitation in Org B (`invitations_invited_by_membership_id_organization_id_fkey`) | `P2003` / `23503` |
| `invitations.tenancy.test.js` | Org-Scoped Invitation Queries | Querying `where: { organizationId }` strictly excludes other tenants' invitations | Verified |
| `scopedQueries.tenancy.test.js` | Composite Lookup | Querying membership requires composite `(userId, organizationId)` | Verified |
| `scopedQueries.tenancy.test.js` | Cross-Org Membership ID | Membership ID from Org A cannot satisfy Org B lookup (`where: { id: idA, organizationId: orgB }`) | `null` |
| `scopedQueries.tenancy.test.js` | Active-Only Filtering | Queries requiring ACTIVE membership strictly exclude SUSPENDED memberships | Verified |
| `scopedQueries.tenancy.test.js` | **Controlled Demonstration** | Unrestricted Prisma query `prisma.membership.findMany()` returns rows across all 3 tenants, proving PostgreSQL does not enforce RLS automatically and application-level scoping is mandatory | Verified |

---

## 7. Reporting Corrections & Clarifications from B3.8.5

1. **Clarification on Composite Foreign Key vs Tenant Authorization:**
   In report B3.8.5, it was stated that the composite foreign key `invitations_invited_by_membership_id_organization_id_fkey` guarantees tenant isolation. **Correction:** This composite foreign key guarantees *relational integrity* between an invitation and the inviter's membership in the same organization (preventing an invitation from pointing to an inviter belonging to another organization). However, it does **not** provide complete application-level tenant authorization, does not filter data across queries, and does not check user permissions. Application queries must always explicitly enforce `WHERE organization_id = :tenantId`.
2. **Clarification on Foreign Key Deletion Restrictions:**
   Foreign key deletion restrictions (`ON DELETE RESTRICT`) on `memberships_user_id_fkey` and `memberships_organization_id_fkey` apply to **all** dependent memberships, regardless of whether their status is `ACTIVE` or `SUSPENDED`.
3. **Application Indexes vs Migration Metadata Indexes:**
   PostgreSQL reports 25 total indexes in `opsflow_test`. Of these:
   - **1** is a migration metadata index: `_prisma_migrations_pkey` (PRIMARY KEY on `_prisma_migrations(id)`).
   - **24** are application indexes: 6 primary keys, 7 unique constraints (including composite unique keys), 1 partial unique index (`uq_invitations_pending`), and 10 performance lookup indexes.

---

## 8. Applied Migration SHA-256 Checksum Verification

The filesystem migration SQL file was verified against the `checksum` column in `_prisma_migrations` for both the development database (`opsflow_dev`) and test database (`opsflow_test`):

```javascript
// Verification executed via node in Backend/
Filesystem Migration SHA-256 Checksum: e2323142b980ad32999e4d24b00ba91ca74705b38e86c67f3193c2ef4f884514
opsflow_dev database migration record:  e2323142b980ad32999e4d24b00ba91ca74705b38e86c67f3193c2ef4f884514
opsflow_test database migration record: e2323142b980ad32999e4d24b00ba91ca74705b38e86c67f3193c2ef4f884514
```
**Result:** Checksums match with 100% byte-for-byte fidelity.

---

## 9. Security Audit & Production Dependency Status

`npm audit --omit=dev` was executed in `Backend/`:
- **Result:** 3 high severity vulnerabilities reported in transitive development dependency `effect <=3.22.0` via `@prisma/config` (Prisma CLI).
- **Advisory:** GHSA-7589-6fvf-x4pw (ReDoS in `Schema.TemplateLiteral` regex).
- **Runtime Impact:** None. `effect` is bundled exclusively within Prisma CLI developer tools and is not loaded or executed by the Express application server at runtime.
- **Client Directive Adherence:** `npm audit fix --force` was **not executed** because it would forcibly downgrade Prisma to `6.12.0`, breaking the schema and Prisma Postgres driver adapter.

---

## 10. Git Status and Staged-File Verification

`git status` confirms zero files are staged and zero modifications occurred in `Frontend/`:

```
On branch feature/authentication-backend
Your branch is up to date with 'origin/feature/authentication-backend'.

Changes not staged for commit:
  (use "git add <file>..." to update what will be committed)
  (use "git restore <file>..." to discard changes in working directory)
	modified:   Backend/.env.example
	modified:   Backend/.gitignore
	modified:   Backend/package-lock.json
	Backend/package.json
	Backend/src/config/env.js
	Backend/src/middleware/errorHandler.js
	Backend/src/routes/health.routes.js
	Backend/src/server.js

Untracked files:
	Backend/.env.test.example
	Backend/prisma.config.ts
	Backend/prisma/
	Backend/src/config/database.js
	Backend/src/config/testDbGuards.js
	Backend/src/demo-concurrent-lock.js
	Backend/src/lock-worker.js
	Backend/src/migrate-test-db.js
	Backend/src/run-integration-tests.js
	Backend/src/smoke-test.js
	Backend/src/test-migration-sql.js
	Backend/src/verify-db.js
	Backend/src/verify-migration-integrity.js
	Backend/src/verify-post-migration.js
	Backend/src/verify-pre-migration.js
	Backend/tests/cleanupSafety.test.js
	Backend/tests/database.test.js
	Backend/tests/integration/
	Backend/tests/lockAndIdentitySafety.test.js
	Backend/tests/testDbGuards.test.js
	docs/designs/
	docs/milestone-b3-4-report.md
	docs/milestone-b3-5-1-report.md
	docs/milestone-b3-5-report.md
	docs/milestone-b3-6-3-report.md
	docs/milestone-b3-6-5-report.md
	docs/milestone-b3-7-1-report.md
	docs/milestone-b3-7-2-report.md
	docs/milestone-b3-7-report.md
	docs/milestone-b3-8-3-report.md
	docs/milestone-b3-8-4-report.md
	docs/milestone-b3-8-5-report.md
	docs/milestone-b3-8-6-report.md
	docs/screenshots/

no changes added to commit (use "git add" and/or "git commit -a")
```

---

## 11. Remaining Limitations & Future Authentication Requirements

1. **Test-Only Transaction Patterns:** The registration, token consumption, and invitation acceptance transaction patterns implemented in these tests represent database-layer transaction models, not completed production authentication services.
2. **Application-Level Tenant Scoping Required:** As proven in `scopedQueries.tenancy.test.js`, PostgreSQL does not enforce Row-Level Security. Every future service query must explicitly enforce `WHERE organization_id = :tenantId`.
3. **Background Expiration Maintenance:** Expired pending invitations continue to block new pending invitations because of the partial unique index predicate (`WHERE status = 'PENDING'`). An asynchronous background expiration task (or atomic replacement pattern as tested in `concurrency.transactions.test.js`) must be implemented in subsequent phases.
4. **Argon2id Hashing & Cryptographic Operations:** Synthetic password hashes were used in test fixtures. Production Argon2id hashing algorithms will be introduced in Milestone B4.

---

## 12. Conclusion & Awaiting Client Authorization

Milestone B3.8.6 is complete. All 297 automated tests pass (99 backend unit tests, 137 backend integration tests across 20 suites, and 61 frontend validation tests). Both `opsflow_test` and `opsflow_dev` application tables contain exactly 0 residual rows.

We await client authorization to proceed to the next milestone.
