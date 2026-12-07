# OpsFlow

Multi-tenant B2B project, task, issue, incident, and operational analytics platform built with Express, PostgreSQL, Prisma 7, React, Vite, and Tailwind CSS.

> **Delivery Status Note (`feature/delivery-readiness`):**
> Developer A's authentication foundation and core business modules (database schema, projects, tasks, comments, analytics, and Owner/Project Manager dashboards) are implemented and tested. Developer B's workspace selection/switching API, password recovery, employee invitations, team management, issue/incident CRUD routes, notification center routes, and Team Lead/Developer dashboards are pending final integration. Both backend and frontend workspace authorization layers **fail closed** until Developer B connects the membership resolver.

---

## Implemented Modules vs. Pending Integration

| Area | Implemented (Developer A) | Pending Integration (Developer B) |
| :--- | :--- | :--- |
| **Database Schema** | All 14 PostgreSQL tables & 11 enums (`users`, `organizations`, `memberships`, `sessions`, `auth_tokens`, `invitations`, `projects`, `project_memberships`, `tasks`, `task_comments`, `issues`, `incidents`, `notifications`, `activity_logs`) with composite tenant FKs & `CHECK` constraints | — |
| **Auth Backend** | `POST /api/auth/register`, `POST /api/auth/verify-email`, `POST /api/auth/resend-verification`, `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`, `/api/health`, `/api/ready`, Argon2id hashing, SHA-256 cookie sessions, double-submit CSRF | `forgot-password`, `reset-password`, `invitations` endpoints, workspace listing/switching endpoints, `setWorkspaceMembershipResolver(...)` hookup |
| **Auth & Workspace UI** | Public landing & 404 pages, `AuthContext`, `Login`, `Register`, `VerifyEmail`, `AccountSession`, `WorkspaceContext` (fail-closed), `RequireAuth`, `RequireWorkspace`, `AppShell` | Live API wiring in `SelectWorkspace`, `ForgotPassword`, `ResetPassword`, `AcceptInvitation`, and `resolveCurrentWorkspaceFn` injection into `WorkspaceProvider` |
| **Core Business Backend** | `/api/projects*`, `/api/tasks*`, `/api/dashboards/overview` (`OWNER`, `PROJECT_MANAGER`), `/api/analytics` (`OWNER`, `PROJECT_MANAGER`, `TEAM_LEAD`) | Team management, Issues, Incidents, Notifications API endpoints; Team Lead / Developer dashboards |
| **Core Business UI** | `DashboardPage` (`OWNER` & `PROJECT_MANAGER`), `ProjectsPage`, `ProjectDetailPage`, `TasksPage`, `TaskDetailPage`, `AnalyticsPage` | Team Lead / Developer dashboards (`DashboardPage` shows placeholder for non-Owner/PM); `/team`, `/issues`, `/incidents`, `/notifications` (`ModulePlaceholderPage`) |

---

## Technology Stack

- **Backend:** Node.js (ES Modules), Express 5 (`express`), Prisma 7 (`@prisma/client`, `@prisma/adapter-pg`), PostgreSQL (`pg`), Argon2id (`argon2`), Zod (`zod`), Helmet (`helmet`), CORS (`cors`), `express-rate-limit`, Nodemailer (`nodemailer`)
- **Frontend:** React 19, Vite 6, React Router 7, Tailwind CSS 3, Recharts 3
- **Testing:** Jest 30 + Supertest 7 (`Backend` unit, API, and guarded PostgreSQL integration suites), Node native `node --test` (`Frontend` validation and API client tests)

---

## Architecture Overview

1. **Multi-Tenant Request Pipeline (`Backend/src/app.js`, `Backend/src/routes/business.routes.js`):**
   - `helmet()` security headers, strict single-origin `cors({ origin: env.FRONTEND_URL, credentials: true })`, `trust proxy` disabled, and scoped `100kb` JSON/URL-encoded body parsers.
   - Auth routes enforce rate limiting (`express-rate-limit`), JSON `Content-Type` validation, Zod allowlist validation, and origin/CSRF checks.
   - All `/api/projects*`, `/api/tasks*`, `/api/dashboards/overview`, and `/api/analytics` endpoints run `authenticateSession` (`opsflow_sid` HttpOnly cookie) -> `requireWorkspaceAccess` (`opsflow_csrf` double-submit CSRF header on mutations + UUID `X-Organization-Id` / `:organizationId` validation against verified `ACTIVE` membership) -> Zod body validation -> transactional Prisma services.
2. **Fail-Closed Workspace Authorization Contracts:**
   - **Backend (`Backend/src/contracts/workspaceAuth.contract.js`):** Default `_membershipResolver` rejects all workspace requests with HTTP `503 WORKSPACE_AUTH_NOT_CONFIGURED` until Developer B calls `setWorkspaceMembershipResolver(fn)` (or injects `resolveMembershipFn`).
   - **Frontend (`Frontend/src/context/AuthContext.jsx`, `Frontend/src/context/WorkspaceContext.jsx`, `Frontend/src/App.jsx`):** `AuthContext` manages only `{ user, session }` from `/api/auth/login` and `/api/auth/me`. `WorkspaceProvider` stays fail-closed (`isAuthorized: false`) until a verified `ACTIVE` membership + organization is supplied via `resolveCurrentWorkspaceFn` or `setWorkspaceAuth(...)`. `<RequireWorkspace>` redirects unauthenticated users to `/login` and unauthorized workspace users to `/select-workspace`.
3. **Database Integrity (`Backend/prisma/schema.prisma`):**
   - Composite foreign keys (`(id, organization_id)` and `(task_id, project_id, organization_id)`) make cross-tenant references impossible at the PostgreSQL layer.
   - Row-level locking (`SELECT ... FOR UPDATE`) serializes concurrent task status transitions and login/email verification token operations.

---

## Role Permissions

| Capability | `OWNER` | `PROJECT_MANAGER` | `TEAM_LEAD` | `DEVELOPER` |
| :--- | :---: | :---: | :---: | :---: |
| **View/Manage All Org Projects** | Yes | Assigned projects only | Assigned projects only | Assigned projects only |
| **Create / Edit / Archive Projects** | Yes | Yes (assigned) | No (`403`) | No (`403`) |
| **Assign / Remove Project Members** | Yes (up to `OWNER` rank) | Yes (cannot exceed org role) | No (`403`) | No (`403`) |
| **Create / Edit Tasks** | Yes | Yes | Yes (assigned projects) | No (`403`) |
| **Transition `TODO` <-> `IN_PROGRESS` <-> `IN_REVIEW`** | Yes | Yes | Yes | Yes (assigned projects) |
| **Approve `IN_REVIEW` -> `DONE`** | Yes (not own task/submission) | Yes (not own task/submission) | Yes (not own task/submission) | No (`403`) |
| **Reopen `DONE` -> `IN_PROGRESS`** | Yes | Yes | Yes | No (`403`) |
| **Comment on Tasks** | Yes (org projects) | Yes (assigned projects) | Yes (assigned projects) | Yes (assigned projects) |
| **Overview Dashboard (`/api/dashboards/overview`)** | Organization-wide | Assigned projects | `403` (Dev B pending) | `403` (Dev B pending) |
| **Analytics (`/api/analytics`)** | Organization-wide | Assigned projects | Assigned projects | No (`403`) |

---

## Local PostgreSQL Setup

Create two isolated local PostgreSQL databases and roles (plus an optional shadow DB for Prisma `migrate dev`), keeping test data strictly isolated from development data:

```sql
-- Development database & role
CREATE ROLE opsflow_app WITH LOGIN PASSWORD '<DEV_DB_PASSWORD>';
CREATE DATABASE opsflow_dev OWNER opsflow_app;
CREATE DATABASE opsflow_shadow OWNER opsflow_app;

-- Guarded integration test database & role
CREATE ROLE opsflow_test_app WITH LOGIN PASSWORD '<TEST_DB_PASSWORD>';
CREATE DATABASE opsflow_test OWNER opsflow_test_app;
```

---

## Environment Configuration

### Backend (`Backend/.env` and `Backend/.env.test`)

Copy the example templates and populate local passwords (both `.env` and `.env.test` are ignored by Git):

- `Backend/.env` (from [Backend/.env.example](file:///d:/Final_Project/Ops%20Flow/opsFlow/Backend/.env.example)):
  - `NODE_ENV=development`
  - `PORT=5000`
  - `FRONTEND_URL=http://localhost:3000`
  - `DATABASE_URL="postgresql://opsflow_app:<DEV_DB_PASSWORD>@localhost:5432/opsflow_dev?schema=public"`
  - `SHADOW_DATABASE_URL="postgresql://opsflow_app:<DEV_DB_PASSWORD>@localhost:5432/opsflow_shadow?schema=public"`
  - SMTP variables (see below)
- `Backend/.env.test` (from [Backend/.env.test.example](file:///d:/Final_Project/Ops%20Flow/opsFlow/Backend/.env.test.example)):
  - `NODE_ENV=test`
  - `PORT=5001`
  - `FRONTEND_URL=http://localhost:3000`
  - `DATABASE_URL="postgresql://opsflow_test_app:<TEST_DB_PASSWORD>@localhost:5432/opsflow_test?schema=public"` (must target `localhost`/`127.0.0.1`, port `5432`, DB `opsflow_test`, role `opsflow_test_app`)

### Frontend

No `Frontend/.env` file is required for local development. [Frontend/vite.config.js](file:///d:/Final_Project/Ops%20Flow/opsFlow/Frontend/vite.config.js) runs on port `3000` and proxies `/api/*` requests directly to `http://localhost:5000`. Optional `VITE_API_BASE_URL` overrides this base URL for separated origins.

---

## Database Migration Instructions

From `Backend/`:

```bash
# Development database
npx prisma migrate deploy --config prisma.config.ts
npx prisma migrate status --config prisma.config.ts

# Guarded test database (validates opsflow_test identity before deploying)
npm run migrate:test
```

---

## SMTP Development Configuration

- **Local capture (Mailpit):** Start Mailpit on SMTP port `1025` and UI port `8025`:
  ```bash
  docker run -d --name opsflow-mailpit -p 1025:1025 -p 8025:8025 axllent/mailpit
  ```
  Set in `Backend/.env`:
  ```env
  SMTP_HOST=localhost
  SMTP_PORT=1025
  SMTP_SECURE=false
  SMTP_USER=
  SMTP_PASS=
  EMAIL_FROM="OpsFlow <no-reply@opsflow.local>"
  ```
  Inspect captured verification/reset/invitation links at `http://localhost:8025`.
- **Automated Tests (`NODE_ENV=test`):** Isolated automatically onto Nodemailer `jsonTransport` with zero external SMTP I/O.
- **Production (`NODE_ENV=production`):** Startup configuration fails closed unless `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `EMAIL_FROM` are all configured.

---

## Backend & Frontend Startup

From two terminals:

```bash
# Terminal 1 — Backend API (http://localhost:5000)
cd Backend
npm install
npm run dev   # or npm start
```

```bash
# Terminal 2 — Frontend Dev Server (http://localhost:3000, proxies /api -> :5000)
cd Frontend
npm install
npm run dev
```

Verify API liveness and database readiness at `http://localhost:5000/api/health` and `http://localhost:5000/api/ready`.

---

## Automated Testing Commands

```bash
# Backend unit & API suites (isolated mock/service doubles)
cd Backend
npm test

# Backend guarded PostgreSQL integration suite (runs against opsflow_test with cleanup check)
cd Backend
npm run test:integration

# Backend live HTTP startup, health/ready & graceful shutdown smoke test
# Note: Step 8 of smoke-test.js asserts 0 rows in opsflow_dev (authored prior to B4+ data/seeding).
# Once dev/demo records exist, Steps 1-7 succeed while Step 8 fails as expected ("Data pollution detected").
# Do NOT delete dev/demo data or weaken database guards solely to force Step 8 to pass.
cd Backend
node src/smoke-test.js

# Frontend validation & API client tests + production build
cd Frontend
npm test
npm run build
```

---

## Demonstration Seed Instructions

The explicit, development-only, repeatable seed script ([Backend/src/seed-demo.js](file:///d:/Final_Project/Ops%20Flow/opsFlow/Backend/src/seed-demo.js)) populates two organizations (`Northstar Logistics` and `Veridian Cloud Ops`), users covering all four organization roles (`OWNER`, `PROJECT_MANAGER`, `TEAM_LEAD`, `DEVELOPER`), projects (`NS-CORE`, `NS-OPS`, `VR-SEC`), project memberships, tasks across all statuses (including overdue and `IN_REVIEW`), task comments, issues, incidents, notifications, and activity logs.

### Safety Guarantees & Password Handling
- Fails closed unless `--confirm` (or `OPSFLOW_CONFIRM_DEMO_SEED=true`) is passed.
- Refuses execution unless `NODE_ENV=development` and `DATABASE_URL` targets localhost/non-test/non-production (`opsflow_dev`), re-verifying live PostgreSQL `current_database()` / `current_user`.
- Keys all demo records on stable deterministic UUIDs and rejects natural-key collisions (`slug`, `email`, `(organizationId, code)`) rather than overwriting or adopting unrelated development records.
- Non-destructive by default: repeat runs skip existing records, report actual `created` / `existing` / `dbTotal` counts, verify whether existing demo accounts match `OPSFLOW_DEMO_PASSWORD`, and warn explicitly if previously seeded accounts retained a different password.
- Explicit rotation: pass `--rotate-passwords` (or `OPSFLOW_ROTATE_DEMO_PASSWORDS=true`) alongside `--confirm` to update `passwordHash` **only** on the fixed demo user UUIDs and revoke their active unrevoked demo sessions.
- Does **not** embed any hardcoded password; hashes the locally supplied `OPSFLOW_DEMO_PASSWORD` using OpsFlow's Argon2id `hashPassword()` utility.

### Running Locally

**Windows PowerShell:**
```powershell
cd Backend
$env:OPSFLOW_DEMO_PASSWORD = "<choose-local-demo-password>"
npm run seed:demo -- --confirm
# To explicitly rotate existing fixed demo account passwords later:
# npm run seed:demo -- --confirm --rotate-passwords
Remove-Item Env:OPSFLOW_DEMO_PASSWORD
```

**macOS / Linux bash:**
```bash
cd Backend
OPSFLOW_DEMO_PASSWORD="<choose-local-demo-password>" npm run seed:demo -- --confirm
# Explicit rotation:
# OPSFLOW_DEMO_PASSWORD="<new-local-demo-password>" npm run seed:demo -- --confirm --rotate-passwords
```

### Seeded Demo Accounts
- `olivia.owner@demo.opsflow.local` — `OWNER` (Northstar & Veridian)
- `marcus.pm@demo.opsflow.local` — `PROJECT_MANAGER` (Northstar & Veridian)
- `elena.lead@demo.opsflow.local` — `TEAM_LEAD` (Northstar)
- `devon.dev@demo.opsflow.local` — `DEVELOPER` (Northstar)
- `priya.dev@demo.opsflow.local` — `DEVELOPER` (Northstar)
- `sam.veridian@demo.opsflow.local` — `DEVELOPER` (Veridian only)

---

## Known Limitations

- **Developer B pending integration:** Workspace listing/switching (`/select-workspace`), password recovery (`/forgot-password`, `/reset-password`), employee invitations (`/accept-invitation`), Team Management (`/team`), Issues (`/issues`), Incidents (`/incidents`), Notifications (`/notifications`), Team Lead / Developer dashboards, and `setWorkspaceMembershipResolver(...)` hookup remain disconnected by design. Business endpoints fail closed with HTTP `503 WORKSPACE_AUTH_NOT_CONFIGURED` until the resolver is registered.
- **SMTP in minimal local `.env`:** If `SMTP_HOST`/`SMTP_PORT` are omitted in local development `.env`, verification emails fail gracefully with a user-safe warning until Mailpit/SMTP is configured.
- **Legacy `smoke-test.js` Step 8 empty-table check:** [Backend/src/smoke-test.js](file:///d:/Final_Project/Ops%20Flow/opsFlow/Backend/src/smoke-test.js#L120-L127) was authored for empty DB verification at Milestone B3.7.1; once development or seeded demo data is present in `opsflow_dev`, Step 8 fails on non-zero row counts even though HTTP/DB readiness and graceful shutdown probes (Steps 1–7) succeed. Keep dev data intact and do not weaken database guards.
- **Browser end-to-end testing status:** Current verification rests on automated Jest service/API/PostgreSQL integration tests, Frontend unit tests, and live backend HTTP probes; interactive browser E2E testing across UI routes has not yet been executed and workspace-gated UI flows await Developer B's integration.
- **Frontend bundle size:** Route-level lazy loading (`React.lazy` + `Suspense`) for chart-heavy `recharts` pages (`DashboardPage`, `AnalyticsPage`) is documented for post-integration bundle optimization (`dist/assets/index-*.js` currently bundles all routes together).
- **Transitive `prisma` / `effect` audit advisory:** `@prisma/client` / `prisma` (`@prisma/config`) pulls `effect@3.20.0` (GHSA-7589-6fvf-x4pw), which does not execute untrusted user input in Express HTTP runtime handlers. Avoid forcing downgrades (`npm audit fix --force` would downgrade `prisma` to v6 breaking `prisma.config.ts`).
