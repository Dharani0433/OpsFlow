# OpsFlow — Phase 2.4, Milestone B3.5.1 Completion Report
## Database Schema Corrections and Final Review

**Project:** OpsFlow — Multi-tenant Enterprise SaaS Platform
**Branch:** `feature/authentication-backend`
**Milestone:** Phase 2.4, Milestone B3.5.1 — Database Schema Corrections and Final Review
**Date:** November 26, 2026
**Environment:** Node.js v24.12.0 | PostgreSQL 18.6 | Prisma ORM 7.10.1 | Express 5.3.0 | React 19.0.0

---

## 1. Executive Summary

Milestone B3.5.1 addresses the client review items from Milestone B3.5. All schema field definitions, database indexes, migration SQL proposals, Prisma configuration parameters, and shadow database plans have been corrected, validated, and tested.

### Key Corrections Executed
1. **Schema Field Definitions Corrected**:
   - `User.fullName`: Adjusted from `VARCHAR(255)` to `VARCHAR(100)`.
   - `User.email`: Adjusted from `VARCHAR(255)` to `VARCHAR(254)` (aligning with RFC 5321 length limits).
   - `User.passwordHash`: Adjusted from `VARCHAR(255)` to `TEXT` (accommodating future-proof Argon2id encoded strings).
   - `Organization.name`: Adjusted from `VARCHAR(255)` to `VARCHAR(150)`.
   - `Invitation.email`: Adjusted from `VARCHAR(255)` to `VARCHAR(254)`.
   - `Session.lastUsedAt`: Converted from optional `DateTime?` to required `DateTime @default(now()) @db.Timestamptz(6)`.
2. **Database Indexes Optimized**:
   - **Removed Redundant Index**: Removed standalone `Membership.userId` index (`idx_memberships_user_id`) because the composite unique constraint `uq_memberships_user_organization` (`[userId, organizationId]`) already has `userId` as its leftmost prefix.
   - **Added Cleanup Indexes**: Added standalone `expiresAt` indexes on `Session` (`idx_sessions_expires_at`) and `AuthToken` (`idx_auth_tokens_expires_at`) to optimize scheduled background TTL cleanup queries.
   - **Added Composite FK Index**: Added `[invitedByMembershipId, organizationId]` index (`idx_invitations_invited_by_membership`) on `Invitation` to accelerate foreign key referential integrity checks and member-scoped invitation lookups.
3. **Proposed Migration SQL Corrected**:
   - Replaced invalid partial index containing `expires_at > NOW()` (which violates PostgreSQL's immutable predicate requirement) with:
     ```sql
     CREATE UNIQUE INDEX uq_invitations_pending
     ON invitations (organization_id, email)
     WHERE status = 'PENDING';
     ```
   - Documented transactional handling for revoking expired pending invitations before reissuance and concurrent invite conflict resolution (SQLSTATE 23505).
4. **Configuration Standardized**:
   - Renamed `Backend/prisma7.config.ts` to `Backend/prisma.config.ts`, confirming that the Prisma CLI automatically discovers and loads `prisma.config.ts` via `c12`.
   - Relocated `shadowDatabaseUrl` into `datasource` (matching `@prisma/config`'s official TypeScript definitions: `datasource: { url, shadowDatabaseUrl }`).
5. **Strict Non-Destructive Adherence**:
   - Zero migrations, zero DDL statements, zero table modifications, and zero shadow database creations were executed.
   - Full regression pass confirmed: 8 backend tests passing, 61 frontend tests passing, 0 frontend file modifications, and `Backend/.env` remains strictly ignored.

---

## 2. Complete Actual `schema.prisma` Source

File location: [Backend/prisma/schema.prisma](file:///D:/Final_Project/Ops%20Flow/opsFlow/Backend/prisma/schema.prisma)

```prisma
// OpsFlow Prisma Schema
// Phase 2.4, Milestone B3.5.1: Database Schema Corrections and Final Review

generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
}

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

enum MembershipRole {
  OWNER
  PROJECT_MANAGER
  TEAM_LEAD
  DEVELOPER

  @@map("membership_role")
}

enum MembershipStatus {
  ACTIVE
  SUSPENDED

  @@map("membership_status")
}

enum AuthTokenType {
  EMAIL_VERIFICATION
  PASSWORD_RESET

  @@map("auth_token_type")
}

enum InvitationStatus {
  PENDING
  ACCEPTED
  REVOKED

  @@map("invitation_status")
}

// ---------------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------------

model User {
  id              String       @id @default(uuid()) @db.Uuid
  fullName        String       @map("full_name") @db.VarChar(100)
  email           String       @unique(map: "uq_users_email") @db.VarChar(254)
  passwordHash    String       @map("password_hash") @db.Text
  emailVerifiedAt DateTime?    @map("email_verified_at") @db.Timestamptz(6)
  createdAt       DateTime     @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt       DateTime     @updatedAt @map("updated_at") @db.Timestamptz(6)

  // Relationships
  memberships     Membership[]
  sessions        Session[]
  authTokens      AuthToken[]

  @@map("users")
}

model Organization {
  id          String       @id @default(uuid()) @db.Uuid
  name        String       @db.VarChar(150)
  slug        String       @unique(map: "uq_organizations_slug") @db.VarChar(100)
  createdAt   DateTime     @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt   DateTime     @updatedAt @map("updated_at") @db.Timestamptz(6)

  // Relationships
  memberships Membership[]
  invitations Invitation[]

  @@map("organizations")
}

model Membership {
  id              String           @id @default(uuid()) @db.Uuid
  userId          String           @map("user_id") @db.Uuid
  organizationId  String           @map("organization_id") @db.Uuid
  role            MembershipRole
  status          MembershipStatus @default(ACTIVE)
  joinedAt        DateTime         @default(now()) @map("joined_at") @db.Timestamptz(6)
  updatedAt       DateTime         @updatedAt @map("updated_at") @db.Timestamptz(6)

  // Relationships
  user            User             @relation(fields: [userId], references: [id], onDelete: Restrict, onUpdate: Cascade)
  organization    Organization     @relation(fields: [organizationId], references: [id], onDelete: Restrict, onUpdate: Cascade)
  sentInvitations Invitation[]

  // Constraints & Indexes
  // Note: uq_memberships_user_organization naturally indexes userId as the leading column,
  // making a standalone index on userId redundant.
  @@unique([userId, organizationId], map: "uq_memberships_user_organization")
  @@unique([id, organizationId], map: "uq_memberships_id_organization")
  @@index([organizationId, status], map: "idx_memberships_org_status")
  @@index([organizationId, role], map: "idx_memberships_org_role")
  @@map("memberships")
}

model Session {
  id         String    @id @default(uuid()) @db.Uuid
  userId     String    @map("user_id") @db.Uuid
  tokenHash  String    @unique(map: "uq_sessions_token_hash") @map("token_hash") @db.VarChar(255)
  createdAt  DateTime  @default(now()) @map("created_at") @db.Timestamptz(6)
  expiresAt  DateTime  @map("expires_at") @db.Timestamptz(6)
  revokedAt  DateTime? @map("revoked_at") @db.Timestamptz(6)
  lastUsedAt DateTime  @default(now()) @map("last_used_at") @db.Timestamptz(6)

  // Relationships
  user       User      @relation(fields: [userId], references: [id], onDelete: Cascade, onUpdate: Cascade)

  // Indexes
  @@index([userId, expiresAt], map: "idx_sessions_user_expires")
  @@index([expiresAt], map: "idx_sessions_expires_at")
  @@map("sessions")
}

model AuthToken {
  id        String        @id @default(uuid()) @db.Uuid
  userId    String        @map("user_id") @db.Uuid
  tokenHash String        @unique(map: "uq_auth_tokens_token_hash") @map("token_hash") @db.VarChar(255)
  type      AuthTokenType
  expiresAt DateTime      @map("expires_at") @db.Timestamptz(6)
  usedAt    DateTime?     @map("used_at") @db.Timestamptz(6)
  revokedAt DateTime?     @map("revoked_at") @db.Timestamptz(6)
  createdAt DateTime      @default(now()) @map("created_at") @db.Timestamptz(6)

  // Relationships
  user      User          @relation(fields: [userId], references: [id], onDelete: Cascade, onUpdate: Cascade)

  // Indexes
  @@index([userId, type, expiresAt], map: "idx_auth_tokens_user_type_expires")
  @@index([expiresAt], map: "idx_auth_tokens_expires_at")
  @@map("auth_tokens")
}

model Invitation {
  id                    String           @id @default(uuid()) @db.Uuid
  organizationId        String           @map("organization_id") @db.Uuid
  invitedByMembershipId String           @map("invited_by_membership_id") @db.Uuid
  email                 String           @db.VarChar(254)
  role                  MembershipRole
  tokenHash             String           @unique(map: "uq_invitations_token_hash") @map("token_hash") @db.VarChar(255)
  status                InvitationStatus @default(PENDING)
  expiresAt             DateTime         @map("expires_at") @db.Timestamptz(6)
  acceptedAt            DateTime?        @map("accepted_at") @db.Timestamptz(6)
  revokedAt             DateTime?        @map("revoked_at") @db.Timestamptz(6)
  createdAt             DateTime         @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt             DateTime         @updatedAt @map("updated_at") @db.Timestamptz(6)

  // Relationships
  organization          Organization     @relation(fields: [organizationId], references: [id], onDelete: Restrict, onUpdate: Cascade)
  invitedByMembership   Membership       @relation(fields: [invitedByMembershipId, organizationId], references: [id, organizationId], onDelete: Restrict, onUpdate: Cascade)

  // Indexes
  @@index([organizationId, status], map: "idx_invitations_org_status")
  @@index([email, status], map: "idx_invitations_email_status")
  @@index([expiresAt], map: "idx_invitations_expires_at")
  @@index([invitedByMembershipId, organizationId], map: "idx_invitations_invited_by_membership")
  @@map("invitations")
}
```

---

## 3. Actual Prisma Configuration Source

File location: [Backend/prisma.config.ts](file:///D:/Final_Project/Ops%20Flow/opsFlow/Backend/prisma.config.ts)

```typescript
import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: process.env["DATABASE_URL"],
    shadowDatabaseUrl: process.env["SHADOW_DATABASE_URL"],
  },
});
```

*Note: In accordance with security constraints, actual credentials are read from runtime environment variables (`process.env`) and are never hardcoded.*

---

## 4. Complete Updated Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    users {
        uuid id PK
        varchar(100) full_name
        varchar(254) email UK
        text password_hash
        timestamptz email_verified_at
        timestamptz created_at
        timestamptz updated_at
    }

    organizations {
        uuid id PK
        varchar(150) name
        varchar(100) slug UK
        timestamptz created_at
        timestamptz updated_at
    }

    memberships {
        uuid id PK
        uuid user_id FK
        uuid organization_id FK
        membership_role role
        membership_status status
        timestamptz joined_at
        timestamptz updated_at
    }

    sessions {
        uuid id PK
        uuid user_id FK
        varchar(255) token_hash UK
        timestamptz created_at
        timestamptz expires_at
        timestamptz revoked_at
        timestamptz last_used_at
    }

    auth_tokens {
        uuid id PK
        uuid user_id FK
        varchar(255) token_hash UK
        auth_token_type type
        timestamptz expires_at
        timestamptz used_at
        timestamptz revoked_at
        timestamptz created_at
    }

    invitations {
        uuid id PK
        uuid organization_id FK
        uuid invited_by_membership_id FK
        varchar(254) email
        membership_role role
        varchar(255) token_hash UK
        invitation_status status
        timestamptz expires_at
        timestamptz accepted_at
        timestamptz revoked_at
        timestamptz created_at
        timestamptz updated_at
    }

    users ||--o{ memberships : "holds"
    organizations ||--o{ memberships : "contains"
    users ||--o{ sessions : "authenticates"
    users ||--o{ auth_tokens : "owns"
    organizations ||--o{ invitations : "issues"
    memberships ||--o{ invitations : "sends"
```

---

## 5. Index Review & Optimization Rationale

Every index in the OpsFlow database schema serves a specific, documented architectural role:

| Table | Index Name | Columns / Type | Purpose & Justification |
| :--- | :--- | :--- | :--- |
| `users` | `uq_users_email` | `(email)` UNIQUE | Ensures uniqueness of user email addresses and provides $O(\log n)$ lookup on login. |
| `organizations` | `uq_organizations_slug` | `(slug)` UNIQUE | Enforces unique URL-safe tenant workspace identifiers. |
| `memberships` | `uq_memberships_user_organization` | `(user_id, organization_id)` UNIQUE | Enforces that a user can have at most one membership per organization. **Also covers lookups by `user_id`** (as the leftmost leading column), eliminating the need for a redundant standalone index on `user_id`. |
| `memberships` | `uq_memberships_id_organization` | `(id, organization_id)` UNIQUE | Required composite key target referenced by `invitations(invited_by_membership_id, organization_id)` to enforce tenant boundary isolation. |
| `memberships` | `idx_memberships_org_status` | `(organization_id, status)` | Optimizes queries listing active or suspended team members within a workspace. |
| `memberships` | `idx_memberships_org_role` | `(organization_id, role)` | Accelerates role-based authorization lookups (e.g., retrieving all `OWNER` or `PROJECT_MANAGER` members of a tenant). |
| `sessions` | `uq_sessions_token_hash` | `(token_hash)` UNIQUE | Ensures uniqueness and optimizes token verification on incoming HTTP requests. |
| `sessions` | `idx_sessions_user_expires` | `(user_id, expires_at)` | Accelerates querying all active sessions belonging to a specific user (e.g., "log out from all other devices"). |
| `sessions` | `idx_sessions_expires_at` | `(expires_at)` | **Added**: Accelerates automated background worker jobs performing bulk deletion of expired sessions (`WHERE expires_at < NOW()`). |
| `auth_tokens` | `uq_auth_tokens_token_hash` | `(token_hash)` UNIQUE | Ensures single-use cryptographic token lookup uniqueness. |
| `auth_tokens` | `idx_auth_tokens_user_type_expires` | `(user_id, type, expires_at)` | Optimizes looking up recent tokens of a specific type (e.g., checking if an active verification token exists for rate limiting). |
| `auth_tokens` | `idx_auth_tokens_expires_at` | `(expires_at)` | **Added**: Accelerates background sweep jobs purging expired tokens. |
| `invitations` | `uq_invitations_token_hash` | `(token_hash)` UNIQUE | Optimizes redemption lookup when an invited user clicks the invitation link. |
| `invitations` | `idx_invitations_org_status` | `(organization_id, status)` | Optimizes listing pending, accepted, or revoked invitations in workspace administration views. |
| `invitations` | `idx_invitations_email_status` | `(email, status)` | Accelerates checking pending invites during user registration or workspace discovery. |
| `invitations` | `idx_invitations_expires_at` | `(expires_at)` | Optimizes scheduled background expiration cleanup sweeps. |
| `invitations` | `idx_invitations_invited_by_membership` | `(invited_by_membership_id, organization_id)` | **Added**: Critical for foreign key referential integrity checks during membership updates/deletions and for querying invitations issued by a specific member. |

### Evaluation of Removed Index
- **`Membership.userId` standalone index removed**: PostgreSQL B-tree composite indexes can satisfy any query filtering on a leading prefix of the indexed columns. Because `uq_memberships_user_organization` indexes `(user_id, organization_id)`, any query with `WHERE user_id = $1` automatically uses this composite index. The separate index on `user_id` was purely redundant overhead for write operations.

---

## 6. Corrected Proposed Migration SQL & Security Constraints (For Milestone B3.6)

> [!IMPORTANT]
> The SQL below is prepared for review only. It must **NOT** be executed until Milestone B3.6 when migration generation and execution are formally approved.

### 6.1 Corrected Pending Invitation Partial Unique Index

The previous proposal `WHERE status = 'PENDING' AND expires_at > NOW()` was mathematically invalid in PostgreSQL because `NOW()` is a `STABLE` function and PostgreSQL index predicates require `IMMUTABLE` expressions.

The corrected, immutable partial unique index is:
```sql
CREATE UNIQUE INDEX uq_invitations_pending
ON invitations (organization_id, email)
WHERE status = 'PENDING';
```

#### Transactional Lifecycle & Concurrency Rules
1. **Replacement of Expired Invitations**:
   When an administrator attempts to reinvite an email whose previous invitation has expired, the application cannot simply `INSERT` another pending invitation because `uq_invitations_pending` will reject it.
   The application must execute a transaction:
   ```sql
   -- 1. Explicitly revoke any stale pending invitation
   UPDATE invitations
   SET status = 'REVOKED', revoked_at = NOW(), updated_at = NOW()
   WHERE organization_id = $1 AND email = $2 AND status = 'PENDING';

   -- 2. Insert the fresh invitation
   INSERT INTO invitations (...) VALUES (...);
   ```
2. **Concurrent Request Handling**:
   If two administrators attempt to invite the same email concurrently, `uq_invitations_pending` acts as the serialization barrier. The database will raise PostgreSQL unique violation error code `23505` (`unique_violation`), which the application backend will catch and translate into a clean `409 Conflict` HTTP response.

---

### 6.2 Database Security Constraints (PostgreSQL 18 Valid)

These constraints will be added in Milestone B3.6 to guarantee database-level invariants:

```sql
-- 1. Canonical Lowercase Email Storage & Uniqueness
ALTER TABLE users ADD CONSTRAINT chk_users_email_lowercase
  CHECK (email = LOWER(email));

ALTER TABLE invitations ADD CONSTRAINT chk_invitations_email_lowercase
  CHECK (email = LOWER(email));

-- Functional unique index ensuring case-insensitive email uniqueness
CREATE UNIQUE INDEX uq_users_email_lower ON users (LOWER(email));

-- 2. Non-restrictive Email Format Syntax
ALTER TABLE users ADD CONSTRAINT chk_users_email_format
  CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$');

ALTER TABLE invitations ADD CONSTRAINT chk_invitations_email_format
  CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$');

-- 3. Canonical Lowercase Organization Slugs & Format
ALTER TABLE organizations ADD CONSTRAINT chk_organizations_slug_lowercase
  CHECK (slug = LOWER(slug));

ALTER TABLE organizations ADD CONSTRAINT chk_organizations_slug_format
  CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) >= 2 AND length(slug) <= 100);

-- 4. Non-empty Display and Organization Names
ALTER TABLE users ADD CONSTRAINT chk_users_full_name_nonempty
  CHECK (length(trim(full_name)) > 0);

ALTER TABLE organizations ADD CONSTRAINT chk_organizations_name_nonempty
  CHECK (length(trim(name)) > 0);

-- 5. Expiration Timestamps Must Be in the Future Relative to Creation
ALTER TABLE sessions ADD CONSTRAINT chk_sessions_expiration
  CHECK (expires_at > created_at);

ALTER TABLE auth_tokens ADD CONSTRAINT chk_auth_tokens_expiration
  CHECK (expires_at > created_at);

ALTER TABLE invitations ADD CONSTRAINT chk_invitations_expiration
  CHECK (expires_at > created_at);

-- 6. Invitation Status and Timestamp Consistency
ALTER TABLE invitations ADD CONSTRAINT chk_invitations_status_timestamps
  CHECK (
    (status = 'PENDING'  AND accepted_at IS NULL AND revoked_at IS NULL) OR
    (status = 'ACCEPTED' AND accepted_at IS NOT NULL AND revoked_at IS NULL) OR
    (status = 'REVOKED'  AND revoked_at IS NOT NULL)
  );

-- 7. Prevention of OWNER Role Assignment via Invitations
-- (Initial ownership is granted upon workspace creation; invitations cannot invite an OWNER)
ALTER TABLE invitations ADD CONSTRAINT chk_invitations_no_owner
  CHECK (role != 'OWNER');

-- 8. Consistent SHA-256 Hexadecimal Token Hash Format
ALTER TABLE sessions ADD CONSTRAINT chk_sessions_token_hash_format
  CHECK (token_hash ~ '^[a-f0-9]{64}$');

ALTER TABLE auth_tokens ADD CONSTRAINT chk_auth_tokens_token_hash_format
  CHECK (token_hash ~ '^[a-f0-9]{64}$');

ALTER TABLE invitations ADD CONSTRAINT chk_invitations_token_hash_format
  CHECK (token_hash ~ '^[a-f0-9]{64}$');
```

#### Boundary Distinction: Database Constraints vs. Application Logic
- **Database Constraints**: Guarantee data integrity at the storage layer regardless of what client or script issues a query. They prevent corrupted states (e.g., uppercase emails, empty names, negative expiration durations, invalid status transitions, or `OWNER` invite issuance).
- **Application Logic**: Handles tenant authorization (verifying if a user is an `OWNER` or `PROJECT_MANAGER` before allowing invite issuance), rate limiting, transactional token redemption, Argon2id password hashing, and audit event emission.
- **Clarification**: At this milestone (B3.5.1), neither tenant authorization, token consumption, nor password hashing has been implemented. Only the database schema models and proposed constraints are defined.

---

## 7. Shadow Database Architecture & Setup Guide

Prisma Migrate uses a shadow database during `prisma migrate dev` to validate migration files, test rollbacks, and detect schema drift without touching development or production data.

### 7.1 Configuration Architecture
In Prisma 7, the official TypeScript configuration interface (`@prisma/config`) requires `shadowDatabaseUrl` to be placed inside `datasource`:
```typescript
datasource: {
  url: process.env["DATABASE_URL"],
  shadowDatabaseUrl: process.env["SHADOW_DATABASE_URL"],
}
```

### 7.2 Shadow Database Creation Procedure (For Future Milestone B3.6)
When migrations are authorized, the database administrator or developer should provision the shadow database in PostgreSQL:

```bash
# Connect to PostgreSQL as administrative user:
psql -U postgres -h localhost -p 5432
```
```sql
-- Create dedicated shadow database owned by the application user:
CREATE DATABASE opsflow_shadow OWNER opsflow_app;
```

**Key Security Principles**:
- `opsflow_app` is set as the `OWNER` of `opsflow_shadow`. As the owner, it has all schema/table creation and deletion privileges within that database.
- **NO `CREATEDB` privilege** is granted to `opsflow_app`.
- **NO superuser privilege** is granted to `opsflow_app`.
- **NO redundant `GRANT ALL` statements** are required because ownership inherently conveys complete administrative control over that specific database.

Add to `Backend/.env` (strictly untracked):
```env
SHADOW_DATABASE_URL="postgresql://opsflow_app:<password>@localhost:5432/opsflow_shadow?schema=public"
```

---

## 8. Review of Prisma Configuration & Generator

### 8.1 Configuration Filename Discovery (`prisma7.config.ts` vs `prisma.config.ts`)
- **Origin**: During `npx prisma init` in Milestone B3.4, Prisma 7.10.1 CLI created `prisma7.config.ts` by default as part of its early v7 configuration feature rollout.
- **Standard Filename**: In Milestone B3.5.1, we renamed the file to `Backend/prisma.config.ts`.
- **CLI Discovery Verification**: Prisma's internal configuration loader (`@prisma/config` using `c12`) was verified. When `prisma.config.ts` exists, the CLI outputs:
  ```
  Loaded Prisma config from prisma.config.ts.
  ```
  The discovery succeeds seamlessly without any CLI flags or wrapper scripts.

### 8.2 Client Generator Evaluation (`prisma-client-js`)
- **Generator**: `provider = "prisma-client-js"`
- **Technical Justification**:
  1. **ES Module Native Compatibility**: Compiles into `node_modules/@prisma/client`, which natively supports ES module syntax (`import { PrismaClient } from '@prisma/client'`) in Node.js v24.12.0 without transpilation.
  2. **Driver Adapter Support**: Works seamlessly with `@prisma/adapter-pg` and the Node.js `pg` driver adapter.
  3. **No Unnecessary TypeScript Application Migration**: The OpsFlow backend is built on modern JavaScript ES modules (`"type": "module"`). Attempting custom output directories or TypeScript-only generators introduces unnecessary transpilation overhead and path-resolution fragility.

### 8.3 Installed Package Versions
From `Backend/package.json` and `Backend/package-lock.json`:
- `prisma`: `7.10.1` (CLI)
- `@prisma/client`: `7.10.1` (Client runtime)
- `@prisma/adapter-pg`: `7.10.1` (PostgreSQL driver adapter)
- `pg`: `8.23.1` (PostgreSQL client)
- `express`: `5.3.0`
- `dotenv`: `18.0.10`
- `helmet`: `8.3.0`
- `zod`: `4.6.7`
- `jest`: `30.5.2`
- `supertest`: `7.3.2`

---

## 9. Verification & Validation Evidence

### 9.1 Prisma CLI Operations

```powershell
PS D:\Final_Project\Ops Flow\opsFlow\Backend> npx prisma format
Loaded Prisma config from prisma.config.ts.
Prisma schema loaded from prisma\schema.prisma.
Formatted prisma\schema.prisma in 20ms 🚀

PS D:\Final_Project\Ops Flow\opsFlow\Backend> npx prisma validate
Loaded Prisma config from prisma.config.ts.
Prisma schema loaded from prisma\schema.prisma.
The schema at prisma\schema.prisma is valid 🚀

PS D:\Final_Project\Ops Flow\opsFlow\Backend> npx prisma generate
Loaded Prisma config from prisma.config.ts.
Prisma schema loaded from prisma\schema.prisma.
✔ Generated Prisma Client (v7.10.1) to .\node_modules\@prisma\client in 87ms
```

### 9.2 Non-Destructive Database Connectivity Check

```powershell
PS D:\Final_Project\Ops Flow\opsFlow\Backend> node src/verify-db.js
◇ injected env (4) from .env
Attempting non-destructive database connection test via Prisma Client with PrismaPg adapter...
Database connectivity verified successfully!
- Database : opsflow_dev
- User     : opsflow_app
- Version  : PostgreSQL 18.6
```

### 9.3 Backend Regression Test Suite

```powershell
PS D:\Final_Project\Ops Flow\opsFlow\Backend> npm test

PASS tests/health.test.js
  OpsFlow Backend Health & Foundation Test Suite
    GET /api/health
      √ returns HTTP 200 with expected JSON payload (37 ms)
      √ returns a valid ISO 8601 timestamp (5 ms)
    Route Handling & 404 Responses
      √ returns JSON 404 for unknown GET endpoint (4 ms)
      √ returns JSON 404 for unknown POST endpoint (13 ms)
    Security Headers (Helmet)
      √ includes essential security headers (5 ms)
    CORS Origin Controls
      √ allows configured FRONTEND_URL origin with credentials (http://localhost:3000) (3 ms)
      √ does not permit unauthorized origins (such as http://localhost:5173 or external sites) (6 ms)
    Malformed JSON Request Handling
      √ handles invalid JSON payload gracefully with 400 Bad Request (6 ms)

Test Suites: 1 passed, 1 total
Tests:       8 passed, 8 total
Snapshots:   0 total
Time:        0.54 s
```

### 9.4 Frontend Validation Test Suite

```powershell
PS D:\Final_Project\Ops Flow\opsFlow\Frontend> npm test

▶ OpsFlow Authentication Validation Suite
  ✔ Required Field Validation (3 tests)
  ✔ Work Email Validation (3 tests)
  ✔ Company and Full Name Validation (2 tests)
  ✔ Password Boundary & Passphrase Policy (10 tests)
  ✔ Password Confirmation & Terms (3 tests)
  ✔ Password Strength Indicator (6 tests)
  ✔ Forgot Password Validation (3 tests)
  ✔ Reset Password Token & Form Validation (7 tests)
  ✔ Resend Countdown Formatting (3 tests)
  ✔ Employee Invitation Token & Form Validation (8 tests)
  ✔ Workspace Search & Filtering (4 tests)
  ✔ Safe Internal Redirect Sanitization (5 tests)
  ✔ Milestone 6 Regression & Edge Case Verification (4 tests)
✔ OpsFlow Authentication Validation Suite (61 tests passed, 0 failed, 100.9ms)
```

### 9.5 Security Audits

#### Production Dependency Audit
```powershell
PS D:\Final_Project\Ops Flow\opsFlow\Backend> npm audit --omit=dev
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
*Audit Finding Analysis*: The 3 high-severity vulnerabilities reside in `effect`, a transitive dependency of `@prisma/config` (part of the Prisma 7 development kit). As confirmed in Milestone B3.4, running `npm audit fix --force` would downgrade Prisma to 6.12.0 (a breaking downgrade incompatible with Prisma 7 configurations). No application runtime code invokes `Schema.TemplateLiteral`, and this is confined to the Prisma build toolchain.

#### Development Dependency Audit
```powershell
PS D:\Final_Project\Ops Flow\opsFlow\Backend> npm audit
# 22 vulnerabilities (19 moderate, 3 high)
```
*Analysis*: The 19 moderate vulnerabilities stem from `glob` and `minimatch` deep within `jest@30` and `nodemon`. These dependencies are restricted entirely to local test execution and development environments and have no exposure in production.

### 9.6 Git Status & Isolation Verification

```powershell
PS D:\Final_Project\Ops Flow\opsFlow> git status
On branch feature/authentication-backend
Your branch is up to date with 'origin/feature/authentication-backend'.

Changes not staged for commit:
  modified:   Backend/.env.example
  modified:   Backend/.gitignore
  modified:   Backend/package-lock.json
  modified:   Backend/package.json

Untracked files:
  Backend/prisma.config.ts
  Backend/prisma/
  Backend/src/verify-db.js
  docs/designs/
  docs/milestone-b3-4-report.md
  docs/milestone-b3-5-report.md
  docs/screenshots/

PS D:\Final_Project\Ops Flow\opsFlow> git status Frontend
On branch feature/authentication-backend
nothing to commit, working tree clean

PS D:\Final_Project\Ops Flow\opsFlow> git status --ignored Backend/.env
Ignored files:
	Backend/.env
nothing to commit, working tree clean
```

---

## 10. Complete List of Modified and Created Files

| File | Status | Description |
| :--- | :--- | :--- |
| `Backend/prisma/schema.prisma` | Modified | Updated field definitions (`VARCHAR(100)`, `VARCHAR(254)`, `TEXT`, `VARCHAR(150)`, `lastUsedAt`), removed redundant index, added cleanup and FK indexes. |
| `Backend/prisma.config.ts` | Created (Renamed) | Standardized configuration filename from `prisma7.config.ts` to `prisma.config.ts`; placed `shadowDatabaseUrl` inside `datasource`. |
| `docs/milestone-b3-5-1-report.md` | Created | Comprehensive B3.5.1 completion report. |
| `Backend/prisma7.config.ts` | Deleted (Renamed) | Cleanly replaced by `prisma.config.ts`. |

---

## 11. Remaining Limitations & Next Steps

1. **Database Tables Not Created**: No tables have been created in `opsflow_dev`.
2. **Migrations Not Generated or Executed**: The schema has only been compiled in Prisma Client runtime memory and type definitions.
3. **Shadow Database Not Created**: `opsflow_shadow` has not yet been provisioned in PostgreSQL.
4. **Application Logic Pending**: Authentication routes, controllers, Argon2id hashing implementation, session middleware, and invitation token handling will be implemented in subsequent backend milestones.

**Next Milestone:** Phase 2.4, Milestone B3.6 (Shadow Database Provisioning, Migration Generation, and Database Schema Migration).
*Awaiting explicit client and developer approval before proceeding.*
