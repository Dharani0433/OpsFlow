# OpsFlow — Milestone B3.8.5 Completion Report: Database Constraint & Integrity Testing

**Project:** OpsFlow — Multi-tenant Enterprise SaaS Platform
**Milestone:** Phase 2.4, Milestone B3.8.5: Database Constraint and Integrity Testing
**Branch:** `feature/authentication-backend`
**Date:** November 28, 2026
**Status:** Completed & Fully Verified

---

## 1. Executive Summary

Milestone B3.8.5 verifies that PostgreSQL 18.6 strictly enforces all custom CHECK constraints, foreign key referential integrity rules, unique constraints, partial unique indexes, enum types, and NOT NULL invariants defined in migration `20261126183856_init_auth` across all six authentication models.

All tests were executed against the dedicated test database (`opsflow_test`) using the isolated test role (`opsflow_test_app`). No database schema changes, migrations, or application code changes were introduced. All tests verify the schema as deployed and approved in B3.6.5.

### Summary of Test Execution Results

| Test Category | Suite Count | Total Tests | Passed | Failed |
|---|---|---|---|---|
| **Backend Unit Tests** | 5 suites | 91 tests | 91 | 0 |
| **Backend CRUD Integration Tests** | 6 suites | 26 tests | 26 | 0 |
| **Backend Constraint Integration Tests** | 6 suites | 60 tests | 60 | 0 |
| **Total Backend Tests** | **17 suites** | **177 tests** | **177** | **0** |
| **Frontend Form & Validation Tests** | 14 suites | 61 tests | 61 | 0 |
| **Total Project Tests** | **31 suites** | **238 tests** | **238** | **0** |

---

## 2. Exclusive PostgreSQL Session Advisory Locking

To guarantee that concurrent or overlapping test processes cannot execute against `opsflow_test` simultaneously, an exclusive PostgreSQL session-level advisory lock mechanism was implemented in `Backend/tests/integration/helpers/testDatabase.js`.

### Why Session-Level Advisory Lock on a Dedicated Connection?
- **Lock Boundary:** Transaction-level locks (`pg_advisory_xact_lock`) release immediately when a transaction ends, making them unsuitable across multiple Jest test hooks and async operations. Session-level locks (`pg_try_advisory_lock`) remain held for the entire duration of the connection.
- **Connection Isolation:** In a pooled environment (like `@prisma/adapter-pg` or `pg.Pool`), connections are borrowed and returned dynamically. Holding an advisory lock on a pooled connection risks the lock being unexpectedly released or multiplexed. We therefore maintain a single, dedicated `pg.Client` exclusively for the advisory lock.
- **Automatic Failure Recovery:** If the test process crashes, is killed (`SIGKILL`), or disconnects abruptly, PostgreSQL automatically terminates the backend session and immediately releases the advisory lock, preventing deadlocks.
- **Constant Identifier:** Lock ID `INTEGRATION_TEST_ADVISORY_LOCK_ID = 84729104` (64-bit integer) is reserved specifically for OpsFlow test coordination.

### Complete Source Code: `acquireExclusiveTestLock` and `releaseExclusiveTestLock`

```javascript
// Excerpt from Backend/tests/integration/helpers/testDatabase.js

export const INTEGRATION_TEST_ADVISORY_LOCK_ID = 84729104; // Explicit 64-bit integer constant for OpsFlow test lock

let testLockClient = null;
let lockAcquired = false;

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
    try {
      if (lockAcquired) {
        await testLockClient.query('SELECT pg_advisory_unlock($1);', [INTEGRATION_TEST_ADVISORY_LOCK_ID]);
      }
    } catch (_e) {
      // Ignore unlock error
    } finally {
      lockAcquired = false;
      try {
        await testLockClient.end();
      } catch (_e) {
        // Ignore end error
      }
      testLockClient = null;
    }
  } else {
    lockAcquired = false;
  }
}
```

---

## 3. Actual Prisma Client Database Identity Guard

To eliminate any gap between pre-flight validation checks and the actual Prisma Client executing fixtures, `verifyPrismaClientIdentity` queries PostgreSQL directly through `prisma.$queryRaw` using the exact adapter connection pool that serves test operations.

### Complete Source Code: `verifyPrismaClientIdentity`

```javascript
// Excerpt from Backend/tests/integration/helpers/testDatabase.js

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
```

This guard is invoked inside `setupTestDatabase()` immediately upon Prisma Client instantiation and before any test suites run. Unit tests in `Backend/tests/lockAndIdentitySafety.test.js` prove that if Prisma connects to `opsflow_dev` or connects as `opsflow_app`, execution aborts immediately with zero modifications.

---

## 4. Constraint and Integrity Verification Matrix

All 14 custom CHECK constraints, 6 foreign keys, 25 indexes (including composite unique keys and partial unique index), NOT NULL invariants, and PostgreSQL custom enums are fully covered by dedicated integration tests.

### 4.1 Users Model Constraints

| Target Constraint / Rule | Invariant Description | Expected Code | Actual Result | Test Suite |
|---|---|---|---|---|
| `uq_users_email` | Case-sensitive uniqueness of user email | `P2002` / `23505` | Verified | `users.constraints.test.js` |
| `chk_users_email_lowercase` | Email must be stored in canonical lowercase (`email = LOWER(email)`) | `23514` | Verified | `users.constraints.test.js` |
| `chk_users_full_name_nonempty` | Non-empty full name; rejects empty strings | `23514` | Verified | `users.constraints.test.js` |
| `chk_users_full_name_nonempty` | Rejects whitespace-only full name (spaces, tabs, newlines) via `[^[:space:]]` | `23514` | Verified | `users.constraints.test.js` |
| NOT NULL Violations | Rejects null values in required fields (`fullName`, `email`, `passwordHash`) | `23502` | Verified | `users.constraints.test.js` |
| VARCHAR Truncation | Rejects values exceeding column capacity (`fullName > 100`, `email > 254`) | `22001` | Verified | `users.constraints.test.js` |
| Valid User Record | Valid synthetic user records accepted and persisted | Success | Verified | `users.constraints.test.js` |

### 4.2 Organizations Model Constraints

| Target Constraint / Rule | Invariant Description | Expected Code | Actual Result | Test Suite |
|---|---|---|---|---|
| `uq_organizations_slug` | Uniqueness of organization URL slug | `P2002` / `23505` | Verified | `organizations.constraints.test.js` |
| `chk_organizations_slug_lowercase` | Slug must be strictly lowercase (`slug = LOWER(slug)`) | `23514` | Verified | `organizations.constraints.test.js` |
| `chk_organizations_slug_format` | Must match regex `^[a-z0-9]+(-[a-z0-9]+)*$` (no spaces, punctuation, or special chars) | `23514` | Verified | `organizations.constraints.test.js` |
| `chk_organizations_slug_format` | Rejects slugs with leading or trailing hyphens | `23514` | Verified | `organizations.constraints.test.js` |
| `chk_organizations_slug_format` | Rejects slugs with consecutive hyphens (`--`) | `23514` | Verified | `organizations.constraints.test.js` |
| Length Boundary (2-100) | Rejects 1-character slug (`23514`) and >100 characters (`22001`) | `23514` / `22001` | Verified | `organizations.constraints.test.js` |
| `chk_organizations_name_nonempty` | Rejects empty and whitespace-only organization names via `[^[:space:]]` | `23514` | Verified | `organizations.constraints.test.js` |
| Valid Organization | Valid lowercase organization name and slug combinations accepted | Success | Verified | `organizations.constraints.test.js` |

### 4.3 Memberships Model Constraints

| Target Constraint / Rule | Invariant Description | Expected Code | Actual Result | Test Suite |
|---|---|---|---|---|
| `uq_memberships_user_organization` | Unique composite index on `(user_id, organization_id)` (one membership per org per user) | `P2002` / `23505` | Verified | `memberships.constraints.test.js` |
| `memberships_user_id_fkey` | Foreign key referencing `users(id)` rejects nonexistent user | `P2003` / `23503` | Verified | `memberships.constraints.test.js` |
| `memberships_organization_id_fkey` | Foreign key referencing `organizations(id)` rejects nonexistent organization | `P2003` / `23503` | Verified | `memberships.constraints.test.js` |
| `membership_role` Enum | Rejects invalid role strings not in `('OWNER', 'PROJECT_MANAGER', 'TEAM_LEAD', 'DEVELOPER')` | `22P02` | Verified | `memberships.constraints.test.js` |
| `membership_status` Enum | Rejects invalid status strings not in `('ACTIVE', 'SUSPENDED')` | `22P02` | Verified | `memberships.constraints.test.js` |
| NOT NULL Violations | Rejects null values in required membership fields | `23502` | Verified | `memberships.constraints.test.js` |
| Multi-Tenancy | A single user can hold memberships across multiple distinct organizations | Success | Verified | `memberships.constraints.test.js` |
| Role Diversity | A user can have different roles in different organizations (e.g. OWNER in Org A, DEVELOPER in Org B) | Success | Verified | `memberships.constraints.test.js` |
| Restricted User Deletion | `memberships_user_id_fkey` has `ON DELETE RESTRICT`; deleting user with memberships fails | `P2003` / `23503` | Verified | `memberships.constraints.test.js` |
| Restricted Org Deletion | `memberships_organization_id_fkey` has `ON DELETE RESTRICT`; deleting org with memberships fails | `P2003` / `23503` | Verified | `memberships.constraints.test.js` |

### 4.4 Sessions Model Constraints

| Target Constraint / Rule | Invariant Description | Expected Code | Actual Result | Test Suite |
|---|---|---|---|---|
| `uq_sessions_token_hash` | Unique index on `token_hash` rejects duplicate session hashes | `P2002` / `23505` | Verified | `sessions.constraints.test.js` |
| `sessions_user_id_fkey` | Foreign key referencing `users(id)` rejects nonexistent user | `P2003` / `23503` | Verified | `sessions.constraints.test.js` |
| `chk_sessions_token_hash_format` | Rejects hashes shorter or longer than 64 characters (`^[a-f0-9]{64}$`) | `23514` | Verified | `sessions.constraints.test.js` |
| `chk_sessions_token_hash_format` | Rejects uppercase hexadecimal characters and non-hex characters | `23514` | Verified | `sessions.constraints.test.js` |
| `chk_sessions_expiration` | Rejects `expires_at < created_at` | `23514` | Verified | `sessions.constraints.test.js` |
| `chk_sessions_expiration` | Rejects `expires_at = created_at` (must be strictly `>`) | `23514` | Verified | `sessions.constraints.test.js` |
| Valid Session Record | Valid session records accepted with default `lastUsedAt` and timestamps | Success | Verified | `sessions.constraints.test.js` |
| Cascading User Deletion | `sessions_user_id_fkey` has `ON DELETE CASCADE`; deleting user cascades to their sessions | Cascade Deletion | Verified | `sessions.constraints.test.js` |

### 4.5 AuthTokens Model Constraints

| Target Constraint / Rule | Invariant Description | Expected Code | Actual Result | Test Suite |
|---|---|---|---|---|
| `uq_auth_tokens_token_hash` | Unique index on `token_hash` rejects duplicate token hashes | `P2002` / `23505` | Verified | `authTokens.constraints.test.js` |
| `auth_tokens_user_id_fkey` | Foreign key referencing `users(id)` rejects nonexistent user | `P2003` / `23503` | Verified | `authTokens.constraints.test.js` |
| `auth_token_type` Enum | Rejects invalid token types not in `('EMAIL_VERIFICATION', 'PASSWORD_RESET')` | `22P02` | Verified | `authTokens.constraints.test.js` |
| `chk_auth_tokens_token_hash_format` | Rejects non-64 length and non-lowercase-hex hash values | `23514` | Verified | `authTokens.constraints.test.js` |
| `chk_auth_tokens_expiration` | Rejects `expires_at <= created_at` (must be strictly `>`) | `23514` | Verified | `authTokens.constraints.test.js` |
| Valid Auth Tokens | Valid `EMAIL_VERIFICATION` and `PASSWORD_RESET` tokens accepted | Success | Verified | `authTokens.constraints.test.js` |
| Cascading User Deletion | `auth_tokens_user_id_fkey` has `ON DELETE CASCADE`; deleting user cascades to auth tokens | Cascade Deletion | Verified | `authTokens.constraints.test.js` |

### 4.6 Invitations Model Constraints

| Target Constraint / Rule | Invariant Description | Expected Code | Actual Result | Test Suite |
|---|---|---|---|---|
| `invitations_organization_id_fkey` | Foreign key referencing `organizations(id)` rejects nonexistent org | `P2003` / `23503` | Verified | `invitations.constraints.test.js` |
| `invitations_invited_by_membership_id_organization_id_fkey` | Composite foreign key referencing `memberships(id, organization_id)` rejects nonexistent inviter | `P2003` / `23503` | Verified | `invitations.constraints.test.js` |
| Composite FK Cross-Org Isolation | Rejects invitation when inviter membership belongs to a different organization | `P2003` / `23503` | Verified | `invitations.constraints.test.js` |
| `uq_invitations_token_hash` | Unique index on `token_hash` rejects duplicate invitation hashes | `P2002` / `23505` | Verified | `invitations.constraints.test.js` |
| `chk_invitations_token_hash_format` | Rejects non-64 length, non-hex, and uppercase hash values | `23514` | Verified | `invitations.constraints.test.js` |
| `chk_invitations_email_lowercase` | Rejects uppercase email address in invitations | `23514` | Verified | `invitations.constraints.test.js` |
| `chk_invitations_no_owner` | Rejects invitation with `role = 'OWNER'` | `23514` | Verified | `invitations.constraints.test.js` |
| `uq_invitations_pending` | Partial unique index rejects duplicate `PENDING` invitation for same `(organization_id, email)` | `P2002` / `23505` | Verified | `invitations.constraints.test.js` |
| Multi-Org Pending Invites | Same email can hold simultaneous `PENDING` invitations to different organizations | Success | Verified | `invitations.constraints.test.js` |
| Re-invitation After Terminal State | Historical `ACCEPTED` or `REVOKED` invitations do not block a new `PENDING` invitation | Success | Verified | `invitations.constraints.test.js` |
| `chk_invitations_status_timestamps` | `PENDING` with `accepted_at IS NOT NULL` or `revoked_at IS NOT NULL` rejected | `23514` | Verified | `invitations.constraints.test.js` |
| `chk_invitations_status_timestamps` | `ACCEPTED` with `accepted_at IS NULL` or `revoked_at IS NOT NULL` rejected | `23514` | Verified | `invitations.constraints.test.js` |
| `chk_invitations_status_timestamps` | `REVOKED` with `revoked_at IS NULL` or `accepted_at IS NOT NULL` rejected | `23514` | Verified | `invitations.constraints.test.js` |
| `chk_invitations_status_timestamps` | Chronology: `accepted_at < created_at` rejected | `23514` | Verified | `invitations.constraints.test.js` |
| `chk_invitations_status_timestamps` | Chronology: `accepted_at >= expires_at` rejected (cannot accept after expiration) | `23514` | Verified | `invitations.constraints.test.js` |
| `chk_invitations_status_timestamps` | Chronology: `revoked_at < created_at` rejected | `23514` | Verified | `invitations.constraints.test.js` |
| `chk_invitations_expiration` | Rejects `expires_at <= created_at` | `23514` | Verified | `invitations.constraints.test.js` |
| Valid Invitation Combinations | Valid `PENDING`, `ACCEPTED`, and `REVOKED` state combinations accepted | Success | Verified | `invitations.constraints.test.js` |
| Expired Pending Unique Behavior | Expired invitation still in `PENDING` status continues to occupy the unique index | `P2002` / `23505` | Verified | `invitations.constraints.test.js` |
| Restricted Inviter Deletion | Composite FK has `ON DELETE RESTRICT`; deleting inviter membership with pending invites fails | `P2003` / `23503` | Verified | `invitations.constraints.test.js` |
| Restricted Org Deletion | Organization FK has `ON DELETE RESTRICT`; deleting organization with invitations fails | `P2003` / `23503` | Verified | `invitations.constraints.test.js` |

---

## 5. In-Depth Technical Analyses

### 5.1 Partial Unique Index Behavior (`uq_invitations_pending`)
The index is defined as:
```sql
CREATE UNIQUE INDEX "uq_invitations_pending"
ON "invitations" ("organization_id", "email")
WHERE "status" = 'PENDING';
```
Key observations validated during testing:
1. **Re-invitation Guarantee:** When an invitation is accepted (`status = 'ACCEPTED'`) or revoked (`status = 'REVOKED'`), it drops out of the partial index filter. An organization can therefore invite the same email address again in the future without unique constraint conflicts.
2. **Multi-tenant Independence:** The index includes `organization_id`. Therefore, two distinct organizations can invite `alice@example.test` concurrently.
3. **Application-Level Expiration Requirement:** If an invitation passes its `expires_at` timestamp in the database, its `status` column remains `'PENDING'` until updated. Because the partial unique index predicate is evaluated strictly on `status = 'PENDING'`, the expired row continues to prevent a new pending invitation for that email. This confirms the architectural requirement for application-level background expiration/cleanup tasks in Phase 3.

### 5.2 Composite Foreign Key Integrity
The invitation table includes:
```sql
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_invited_by_membership_id_organization_id_fkey"
FOREIGN KEY ("invited_by_membership_id", "organization_id")
REFERENCES "memberships"("id", "organization_id")
ON DELETE RESTRICT ON UPDATE CASCADE;
```
This requires a corresponding composite unique constraint on `memberships("id", "organization_id")` (`uq_memberships_id_organization`). Our integration tests proved:
- If a user has a valid membership in Organization A, but an invitation payload specifies Organization B while referencing that membership, PostgreSQL immediately rejects the insert with `23503` (`invitations_invited_by_membership_id_organization_id_fkey`).
- This guarantees cross-tenant invitation isolation at the database layer even if application authorization logic were compromised.

### 5.3 Non-Empty String Invariants via POSIX Classes
Constraints `chk_users_full_name_nonempty` and `chk_organizations_name_nonempty` use:
```sql
CHECK ("full_name" ~ '[^[:space:]]')
CHECK ("name" ~ '[^[:space:]]')
```
Tests verified that this regex strictly rejects strings containing:
- Empty strings `""`
- Space characters `"   "`
- Tab characters `"\t\t"`
- Newline characters `"\n\n"`
- Mixed whitespace combinations `"\r\n\t "`

---

## 6. Referential Actions: CASCADE vs RESTRICT

The database enforces a deliberate separation between ephemeral authentication credentials and institutional organizational history:

1. **`ON DELETE CASCADE` (Ephemeral User Credentials):**
   - `auth_tokens_user_id_fkey`: When a user is deleted, all their email verification and password reset tokens are purged automatically.
   - `sessions_user_id_fkey`: When a user is deleted, all their active sessions are purged automatically.
   - Verified by explicit cascading integration tests in `sessions.constraints.test.js` and `authTokens.constraints.test.js`.

2. **`ON DELETE RESTRICT` (Institutional Audit History):**
   - `memberships_user_id_fkey` and `memberships_organization_id_fkey`: A user or organization cannot be deleted while active memberships exist.
   - `invitations_organization_id_fkey`: An organization cannot be deleted while invitations exist.
   - `invitations_invited_by_membership_id_organization_id_fkey`: An inviter membership cannot be deleted while invitations created by that membership exist.
   - Verified by deletion-restriction tests across `memberships.constraints.test.js` and `invitations.constraints.test.js`.

---

## 7. Repeatability and Clean State Verification

To verify that tests execute deterministically without state pollution or race conditions, the entire integration test suite was executed twice consecutively against `opsflow_test`:

### Verification Results
1. **First Execution:**
   - 12 integration test suites executed.
   - 86 integration tests passed in 31.884s.
   - Residual rows in all 6 application tables: **0**.
2. **Second Execution:**
   - 12 integration test suites executed.
   - 86 integration tests passed in 30.495s.
   - Residual rows in all 6 application tables: **0**.
3. **Database Integrity Audit (`node src/verify-migration-integrity.js`):**
   - 6 foreign key constraints verified in `opsflow_test`.
   - 25 indexes verified in `opsflow_test`.
   - 14 CHECK constraints verified in `opsflow_test`.
   - 4 custom PostgreSQL enums verified.
   - Row counts in `opsflow_test`: users: 0, organizations: 0, memberships: 0, sessions: 0, auth_tokens: 0, invitations: 0.
   - Development database (`opsflow_dev`) verified untouched: 0 rows across all tables.

---

## 8. Security Audit and Production Dependencies

`npm audit --omit=dev` was executed in `Backend/`:
- **Result:** 3 vulnerabilities reported in the transitive development dependency `effect <=3.22.0` (via `@prisma/config` -> `prisma`).
- **Nature of Advisory:** ReDoS in `Schema.TemplateLiteral` regex (GHSA-7589-6fvf-x4pw).
- **Impact Assessment:** This dependency is introduced solely through Prisma CLI tooling in development and is not part of the Express runtime request pipeline.
- **Client Directive Adherence:** As strictly instructed, `npm audit fix --force` was **not executed** because it would forcibly downgrade Prisma from `7.10.1` to `6.12.0`, causing breaking changes across the schema and client adapter configuration.

---

## 9. Verification Commands Summary

The following commands were run and verified clean:

```powershell
# 1. Backend unit tests (91 passing)
Set-Location Backend
npm test

# 2. Backend integration tests (86 passing across 12 suites)
npm run test:integration

# 3. Repeatability run (86 passing across 12 suites)
npm run test:integration

# 4. Migration and database integrity verification
node src/verify-migration-integrity.js

# 5. Prisma schema validation
npx prisma validate --config prisma.config.ts

# 6. Frontend validation tests (61 passing)
Set-Location Frontend
npm test -- --run

# 7. Git status check (0 changes in Frontend/, clean working tree)
git status
```

---

## 10. Conclusion and Awaiting Client Approval

Milestone B3.8.5 is complete. All database constraints, invariants, referential actions, and index behaviors are proven by 60 dedicated constraint integration tests. Combined with the 26 CRUD integration tests and 91 backend unit tests, the backend has 177 automated tests passing against PostgreSQL 18.6 with zero residual rows and zero side effects.

We await client authorization to proceed to **Milestone B3.8.6**.
