# OpsFlow

Multi-tenant B2B project, task, issue, incident, team, and operational analytics platform built with Express, PostgreSQL, Prisma 7, React, Vite, and Tailwind CSS.

> **Integration Status (`feature/final-acceptance` at `058dba1` + SMTP Hardening):**
> All core authentication, workspace selection, invitation, password recovery, role-specific dashboards (`OWNER`, `PROJECT_MANAGER`, `TEAM_LEAD`, `DEVELOPER`), project/task workflows, team management, issue/bug tracking, incident management, persisted notifications, and analytics modules are integrated end-to-end across PostgreSQL, Express, and React.

---

## Implemented Modules

| Area | Implemented Features |
| :--- | :--- |
| **Database Schema** | All 14 PostgreSQL tables & 11 enums (`users`, `organizations`, `memberships`, `sessions`, `auth_tokens`, `invitations`, `projects`, `project_memberships`, `tasks`, `task_comments`, `issues`, `incidents`, `notifications`, `activity_logs`) with composite cross-tenant FKs and `CHECK` constraints |
| **Authentication & Security** | Organization registration, email verification & resend, login, `/api/auth/me`, logout, password recovery & reset (`AUTH-TOKEN-001` 64-hex), transactional session revocation, Argon2id password hashing, HttpOnly SHA-256 cookie sessions, double-submit CSRF (`opsflow_csrf`), origin validation, bounded SMTP timeouts & sanitized diagnostics, rate limiting |
| **Workspaces & Invitations** | PostgreSQL-backed `resolveWorkspaceMembership` wired via `setWorkspaceMembershipResolver`, `/api/workspaces`, `/api/workspaces/current`, `/api/workspaces/select`, invitation creation, listing, revocation, preview, new-user & authenticated acceptance, `SelectWorkspace` UI |
| **Role Dashboards** | Role-scoped dashboards for `OWNER` & `PROJECT_MANAGER` (`/api/dashboards/overview`), `TEAM_LEAD` (`/api/dashboards/team-lead`), and `DEVELOPER` (`/api/dashboards/developer`) in `DashboardPage` |
| **Projects, Tasks & Analytics** | Projects & project memberships (org-role ceiling enforced), task assignments & review state machine (`TODO` <-> `IN_PROGRESS` <-> `IN_REVIEW` -> `DONE`) with anti-self-approval and PostgreSQL `SELECT ... FOR UPDATE` row locking, task comments, activity history, Recharts analytics (`/api/analytics`) |
| **Team, Issues, Incidents & Notifications** | Team roster listing, role hierarchy updates & suspension (`/api/team/members*`), issue tracking (`/api/issues*`), incident management (`/api/incidents*`), persisted notifications & unread count badge (`/api/notifications*`) |

---

## Technology Stack

- **Backend:** Node.js (ES Modules), Express 5 (`express`), Prisma 7 (`@prisma/client`, `@prisma/adapter-pg`), PostgreSQL (`pg`), Argon2id (`argon2`), Zod (`zod`), Helmet (`helmet`), CORS (`cors`), `express-rate-limit`, Nodemailer (`nodemailer`)
- **Frontend:** React 19, Vite 6, React Router 7, Tailwind CSS 3, Recharts 3
- **Testing:** Jest 30 + Supertest 7 (`Backend` unit, API, and guarded PostgreSQL integration suites), Node native `node --test` (`Frontend` validation and API client tests)

---

## Architecture Overview

1. **Multi-Tenant Request Pipeline (`Backend/src/app.js`, `Backend/src/routes/`):**
   - `helmet()` security headers, strict single-origin `cors({ origin: env.FRONTEND_URL, credentials: true })`, `trust proxy` disabled, pre-parser rate limiters, and scoped `100kb` JSON/URL-encoded body parsers.
   - Protected business and workspace endpoints enforce `authenticateSession` (`opsflow_sid` HttpOnly cookie) -> `requireWorkspaceAccess` (`opsflow_csrf` double-submit CSRF on mutations + UUID `X-Organization-Id` / `:organizationId` verified against active PostgreSQL membership via `resolveWorkspaceMembership`) -> Zod allowlist validation -> transactional Prisma services.
2. **Fail-Closed Workspace Authorization Contracts:**
   - **Backend (`Backend/src/contracts/workspaceAuth.contract.js`):** Default resolver fails closed with HTTP `503 WORKSPACE_AUTH_NOT_CONFIGURED`; `Backend/src/app.js` registers `resolveWorkspaceMembership` at module load while preserving dependency injection in isolated tests.
   - **Frontend (`Frontend/src/context/AuthContext.jsx`, `Frontend/src/context/WorkspaceContext.jsx`, `Frontend/src/App.jsx`):** `AuthContext` manages `{ user, session }` from `/api/auth/login` and `/api/auth/me`. `WorkspaceProvider` caches only the non-secret `organizationId` UUID in `sessionStorage` (`opsflow_selected_org_id:<userId>`) and always revalidates active membership against `GET /api/workspaces/current`.
3. **Database & Email Integrity:**
   - Composite foreign keys (`(id, organization_id)` and `(task_id, project_id, organization_id)`) enforce tenant boundaries inside PostgreSQL.
   - Row-level locking (`SELECT ... FOR UPDATE`) serializes concurrent task transitions, token consumption, and authentication checks.
   - `Backend/src/services/email.service.js` configures bounded SMTP `connectionTimeout` (`5000ms`), `greetingTimeout` (`5000ms`), `socketTimeout` (`10000ms`), and `sendTimeoutMs` (`15000ms`), emitting sanitized failure diagnostics (`SMTP_TIMEOUT`, `SMTP_CONNECTION_REFUSED`, `SMTP_AUTH_FAILED`, `SMTP_HOST_UNREACHABLE`, `SMTP_TRANSPORT_ERROR`) without exposing credentials or tokens.

---

## Role Permissions

| Capability | `OWNER` | `PROJECT_MANAGER` | `TEAM_LEAD` | `DEVELOPER` |
| :--- | :---: | :---: | :---: | :---: |
| **Role Dashboard** | Org Overview (`/api/dashboards/overview`) | PM Overview (`/api/dashboards/overview`) | Squad Dashboard (`/api/dashboards/team-lead`) | My Work (`/api/dashboards/developer`) |
| **View/Manage Projects** | All org projects | Assigned projects | Assigned projects | Assigned projects |
| **Create / Edit / Archive Projects** | Yes | Yes (assigned) | No (`403`) | No (`403`) |
| **Assign / Remove Project Members** | Yes (up to `OWNER` rank) | Yes (cannot exceed org role) | No (`403`) | No (`403`) |
| **Create / Edit Tasks** | Yes | Yes | Yes (assigned projects) | No (`403`) |
| **Approve `IN_REVIEW` -> `DONE`** | Yes (non-self) | Yes (non-self) | Yes (non-self) | No (`403`) |
| **Team Role Updates / Suspension** | All non-Owner roles (except self) | `TEAM_LEAD` / `DEVELOPER` (cannot promote to PM/Owner) | No (`403`) | No (`403`) |
| **Analytics (`/api/analytics`)** | Organization-wide | Assigned projects | Assigned projects | No (`403`) |
| **Issues, Incidents & Notifications** | Yes (tenant-scoped) | Yes (tenant-scoped) | Yes (tenant-scoped) | Yes (assigned/reported) |

---

## Local PostgreSQL Setup

Create isolated local PostgreSQL databases and roles, keeping integration test runs (`opsflow_test`) isolated from local development (`opsflow_dev`):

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

Both files are gitignored; copy from examples and fill in local credentials:

- `Backend/.env` (from [Backend/.env.example](file:///d:/Final_Project/Ops%20Flow/opsFlow/Backend/.env.example)): `NODE_ENV=development`, `PORT=5000`, `FRONTEND_URL=http://localhost:3000`, `DATABASE_URL`, `SHADOW_DATABASE_URL`, and SMTP settings.
- `Backend/.env.test` (from [Backend/.env.test.example](file:///d:/Final_Project/Ops%20Flow/opsFlow/Backend/.env.test.example)): `NODE_ENV=test`, `PORT=5001`, `FRONTEND_URL=http://localhost:3000`, and `DATABASE_URL` targeting `localhost:5432/opsflow_test` as `opsflow_test_app`.

### Frontend

No `Frontend/.env` file is required locally. [Frontend/vite.config.js](file:///d:/Final_Project/Ops%20Flow/opsFlow/Frontend/vite.config.js) serves port `3000` and proxies `/api/*` to `http://localhost:5000`.

---

## Database Migration Instructions

From `Backend/`:

```bash
# Validate & check development migrations
npx prisma validate --config prisma.config.ts
npx prisma migrate deploy --config prisma.config.ts
npx prisma migrate status --config prisma.config.ts

# Guarded test database migration (verifies opsflow_test before deploying)
npm run migrate:test
```

---

## SMTP Development Configuration

- **Option A — Ethereal Sandbox (no Docker required):** Generate ephemeral test credentials using Nodemailer (`nodemailer.createTestAccount()`) and set `SMTP_HOST=smtp.ethereal.email`, `SMTP_PORT=587`, `SMTP_SECURE=false`, `SMTP_USER`, `SMTP_PASS`, and `EMAIL_FROM` inside local ignored `Backend/.env`. *(Sandbox catch-all only — not production inbox delivery.)*
- **Option B — Mailpit Local Capture:** Run Mailpit on SMTP port `1025` and UI port `8025` (`axllent/mailpit`), set `SMTP_HOST=localhost`, `SMTP_PORT=1025`, `SMTP_SECURE=false`, and inspect captured emails at `http://localhost:8025`.
- **Automated Tests (`NODE_ENV=test`):** Isolated automatically onto Nodemailer `jsonTransport` with zero network I/O.
- **Production (`NODE_ENV=production`):** Fails closed unless `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `EMAIL_FROM` are all configured.

---

## Backend & Frontend Startup

```bash
# Terminal 1 — Backend API (http://localhost:5000)
cd Backend
npm install
npm start   # or npm run dev

# Terminal 2 — Frontend Dev Server (http://localhost:3000)
cd Frontend
npm install
npm run dev
```

Verify API health/readiness at `http://localhost:5000/api/health` and `http://localhost:5000/api/ready`.

---

## Automated Testing Commands

```bash
# Backend unit & API suites (isolated mocks/service doubles)
cd Backend
npm test

# Backend guarded PostgreSQL integration suite (runs against opsflow_test with cleanup check)
cd Backend
npm run test:integration

# Frontend validation & API client tests + production build
cd Frontend
npm test
npm run build
```

> **Note on legacy [Backend/src/smoke-test.js](file:///d:/Final_Project/Ops%20Flow/opsFlow/Backend/src/smoke-test.js):** Steps 1–7 verify HTTP/DB startup, `/api/health`, `/api/ready`, and graceful shutdown, while Step 8 expects `0` rows in `opsflow_dev`. Once dev or demo records exist, Step 8 fails as expected (`Data pollution detected`). Do **not** delete dev/demo records or weaken database guards to pass Step 8.

---

## Demonstration Seed Instructions

Run [Backend/src/seed-demo.js](file:///d:/Final_Project/Ops%20Flow/opsFlow/Backend/src/seed-demo.js) against local `opsflow_dev` to ensure two sample organizations (`Northstar Logistics`, `Veridian Cloud Ops`), 6 verified accounts covering all 4 roles (`OWNER`, `PROJECT_MANAGER`, `TEAM_LEAD`, `DEVELOPER`), 8 memberships, 3 projects, 6 tasks, 3 comments, 3 issues, 2 incidents, 4 notifications, and 5 activity logs:

```powershell
# Windows PowerShell
cd Backend
$env:OPSFLOW_DEMO_PASSWORD = "<choose-local-demo-password>"
npm run seed:demo -- --confirm
# Pass --rotate-passwords only when explicitly rotating existing fixed demo account passwords:
# npm run seed:demo -- --confirm --rotate-passwords
Remove-Item Env:OPSFLOW_DEMO_PASSWORD
```

Demo accounts (never hardcode passwords in repo files):
- `olivia.owner@demo.opsflow.local` — `OWNER` (Northstar & Veridian)
- `marcus.pm@demo.opsflow.local` — `PROJECT_MANAGER` (Northstar & Veridian)
- `elena.lead@demo.opsflow.local` — `TEAM_LEAD` (Northstar)
- `devon.dev@demo.opsflow.local` — `DEVELOPER` (Northstar)
- `priya.dev@demo.opsflow.local` — `DEVELOPER` (Northstar)
- `sam.veridian@demo.opsflow.local` — `DEVELOPER` (Veridian only)

---

## Known Limitations

- **Browser E2E automation:** Automated Chrome DevTools testing requires Chrome remote debugging (`DevToolsActivePort`). When unavailable, interactive browser E2E checks remain manual (see [docs/e2e-acceptance-checklist.md](file:///d:/Final_Project/Ops%20Flow/opsFlow/docs/e2e-acceptance-checklist.md)).
- **Sandbox SMTP vs. production email:** Ethereal/Mailpit verify SMTP submission in development only and do not represent production deliverability (DKIM/SPF/DMARC/reputation).
- **Frontend bundle size:** `vite build` currently emits a single >1 MB JS bundle (`recharts` + all routes loaded eagerly); route-level `React.lazy` splitting is deferred until post-acceptance release optimization.
- **Transitive `prisma` / `effect` audit advisory:** `@prisma/client` / `prisma` (`@prisma/config`) pulls `effect@3.20.0` (`GHSA-7589-6fvf-x4pw`), which is CLI/config tooling rather than Express HTTP user input processing. Avoid `npm audit fix --force` (which downgrades `prisma` to v6 breaking `prisma.config.ts`).
