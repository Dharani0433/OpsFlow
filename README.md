# OpsFlow

Multi-tenant B2B project, task, issue, incident, team, and operational analytics platform built with React, Vite, Tailwind CSS, Express, PostgreSQL, and Prisma 7.

- **Live Production URL:** [https://opsflow-virid-phi.vercel.app](https://opsflow-virid-phi.vercel.app)
- **Target Release:** `v1.2.0` — Google Authentication & Email Experience Update (`v1.0.0` and `v1.1.0` preserved)
- **Public Onboarding Posture:** Closed (`PUBLIC_REGISTRATION_ENABLED=false`) on the portfolio deployment to prevent unmoderated multi-tenant abuse. Recruiter/reviewer walkthroughs use local demo seeding (`seed:demo`) or private owner-issued invitations rather than publishing privileged shared credentials.

---

## Production Architecture

| Layer | Deployed Platform & Configuration |
| :--- | :--- |
| **Frontend + API Origin** | **Vercel Hobby** single-project deployment (`https://opsflow-virid-phi.vercel.app`) serving static Vite SPA (`Frontend/dist`) and Node.js `24.x` Serverless Express handler ([api/index.js](file:///d:/Final_Project/Ops%20Flow/opsFlow/api/index.js)) on the same HTTPS origin (`maxDuration: 60`, `TRUST_PROXY=vercel`) |
| **Database** | **Neon PostgreSQL 18.7** (AWS Singapore) using pooled runtime role `opsflow_app` (`sslmode=verify-full`) strictly restricted to `SELECT, INSERT, UPDATE, DELETE` across application tables (`_prisma_migrations`, DDL, and `TRUNCATE` denied with SQLSTATE `42501`) |
| **Distributed Rate Limiting** | PostgreSQL-backed store ([pgRateLimitStore.js](file:///d:/Final_Project/Ops%20Flow/opsFlow/Backend/src/middleware/pgRateLimitStore.js)) using atomic `INSERT ... ON CONFLICT DO UPDATE` counters and HMAC-SHA256 hashed IP keys (`rate_limit_entries`, `draft-7` `RateLimit` headers) |
| **Transactional Email** | Gmail SMTP (`smtp.gmail.com:465`, implicit TLS) via Nodemailer ([email.service.js](file:///d:/Final_Project/Ops%20Flow/opsFlow/Backend/src/services/email.service.js)) with bounded timeouts (`5s` connect/greeting, `10s` socket, `15s` send) |

---

## Implemented Modules

| Area | Implemented Features |
| :--- | :--- |
| **Database Schema** | 17 application tables + `_prisma_migrations` & 13 enums (`users`, `organizations`, `memberships`, `sessions`, `auth_tokens`, `invitations`, `projects`, `project_memberships`, `tasks`, `task_comments`, `issues`, `incidents`, `notifications`, `activity_logs`, `rate_limit_entries`, `external_identities`, `oauth_challenges`) with composite cross-tenant FKs and `CHECK` constraints |
| **Authentication & Security** | Organization registration (`PUBLIC_REGISTRATION_ENABLED` flag), email verification & replacement resend, login, `/api/auth/me`, logout, password recovery & reset (`AUTH-TOKEN-001` 64-hex, 15m TTL), transactional session revocation, Google OAuth 2.0 / OIDC (`openid email profile`, PKCE `S256`, `state`, `nonce`, `jose` RS256 JWKS, existing-account password-proof linking, optional local password setup & `LAST_AUTH_METHOD` unlink guard), Argon2id (`linux-x64` prebuilds), HttpOnly SHA-256 cookie sessions (`opsflow_sid`, `Secure`, `SameSite=Lax`), double-submit CSRF (`opsflow_csrf`), strict single-origin CORS & Origin enforcement, `Cache-Control: no-store`, Helmet headers |
| **Workspaces & Invitations** | PostgreSQL-backed `resolveWorkspaceMembership` wired via `setWorkspaceMembershipResolver`, `/api/workspaces`, `/api/workspaces/current`, `/api/workspaces/select`, invitation create/list/revoke/preview/new-user & authenticated accept, `SelectWorkspace` UI |
| **Role Dashboards** | Role-scoped dashboards for `OWNER` & `PROJECT_MANAGER` (`/api/dashboards/overview`), `TEAM_LEAD` (`/api/dashboards/team-lead`), and `DEVELOPER` (`/api/dashboards/developer`) in `DashboardPage` |
| **Projects, Tasks & Analytics** | Projects & project memberships (org-role ceiling enforced), task assignments & review state machine (`TODO` <-> `IN_PROGRESS` <-> `IN_REVIEW` -> `DONE`) with anti-self-approval and PostgreSQL `SELECT ... FOR UPDATE` row locking, task comments, activity history, Recharts analytics (`/api/analytics`) |
| **Team, Issues, Incidents & Notifications** | Team roster listing, role hierarchy updates & suspension (`/api/team/members*`), issue tracking (`/api/issues*`), incident management (`/api/incidents*`), persisted notifications & unread count badge (`/api/notifications*`) |

---

## Technology Stack

- **Backend:** Node.js `24.x` (ES Modules), Express 5 (`express`), Prisma 7 (`@prisma/client`, `@prisma/adapter-pg`), PostgreSQL (`pg`), Argon2id (`argon2`), `jose` (OIDC RS256 JWKS), Zod (`zod`), Helmet (`helmet`), CORS (`cors`), `express-rate-limit`, Nodemailer (`nodemailer`)
- **Frontend:** React 19, Vite 6, React Router 7, Tailwind CSS 3, Recharts 3
- **Testing:** Jest 30 + Supertest 7 (`Backend` unit, API, and guarded PostgreSQL integration suites), Node native `node --test` (`Frontend` validation and API client tests)

---

## Architecture & Tenant Isolation

1. **Same-Origin Request Pipeline (`vercel.json`, `api/index.js`, `Backend/src/app.js`):**
   - `vercel.json` disables Services preset auto-detection (`"framework": null`), serves `Frontend/dist`, and rewrites `/api` and `/api/*` directly to `/api/index.js` without injecting query override parameters.
   - `api/index.js` validates raw pathnames prior to URL normalization, blocks client-supplied `__opsflow_path` parameters (`400 INVALID_REQUEST_PATH`), and delegates to Express without calling `app.listen()`.
   - Protected business and workspace endpoints enforce `authenticateSession` (`opsflow_sid` HttpOnly cookie) -> `requireWorkspaceAccess` (`opsflow_csrf` double-submit CSRF + UUID `X-Organization-Id` verified against active PostgreSQL membership) -> Zod allowlist validation -> transactional Prisma services.
2. **Database & Email Integrity:**
   - Composite foreign keys (`(id, organization_id)` and `(task_id, project_id, organization_id)`) enforce tenant boundaries inside PostgreSQL.
   - Row-level locking (`SELECT ... FOR UPDATE`) serializes concurrent task transitions, token consumption, and authentication checks.
   - `email.service.js` validates links strictly against configured `FRONTEND_URL` and escapes all user-controlled HTML fields.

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

## Verified Test & Production Acceptance Summary

- **v1.2.0 Automated Verification (`883/883` tests passing across `82` suites):**
  - Backend unit/API (`npm test`): `35` suites, `636` tests passed.
  - Protected PostgreSQL integration (`npm run test:integration` against `opsflow_test`): `32` suites, `178` tests passed (with 17-table post-flight cleanup verified).
  - Frontend (`npm test`): `15` suites, `69` tests passed.
  - Vite production build (`710` modules), Prisma validation, and `3/3` Ethereal email delivery passed; local Google OAuth runtime & visual UI checks on `/login` and `/register` (`1440x900` & `390x844`) plus owner-assisted local browser acceptance passed.
- **v1.1.0 Live Cloud Baseline (`https://opsflow-virid-phi.vercel.app`, `865/865` tests):**
  - Verified `/api/health`, `/api/ready`, `/api/auth/registration-status`, restored `PUBLIC_REGISTRATION_ENABLED=false` (`403 REGISTRATION_DISABLED`), JSON `404` unknown API responses, `400 INVALID_REQUEST_PATH` override protection, and `200` SPA routes + static Vite bundles.
  - Verified live Gmail SMTP delivery for synthetic organization registrations, resend replacement token invalidation, password recovery (`200` reset, `401` old-password rejection, `401` pre-reset session revocation, `200` new-password login), and employee invitations (`PROJECT_MANAGER`, `TEAM_LEAD`, `DEVELOPER`, `REVOKED`, and cross-workspace invite).
  - Verified `HttpOnly`/`Secure`/`SameSite=Lax` cookies, CSRF/Origin `403` enforcement, logout session revocation (`401`), PostgreSQL `RateLimit` headers, Owner project/task/comment/self-approval-reject/issue/incident/notification/dashboard/analytics flows, cross-tenant `403`/`404` isolation, multi-workspace switching (`OWNER` <-> `PROJECT_MANAGER`), and live membership suspension (`403 FORBIDDEN`).
  - Confirmed all synthetic owner and invited role accounts (`OWNER`, `PROJECT_MANAGER`, `TEAM_LEAD`, `DEVELOPER`) completed email verification; live multi-role post-verification API logins for scrubbed accounts were not re-executed because temporary scratch credentials were scrubbed for release hygiene (use `/forgot-password` on production or local `seed:demo -- --confirm --rotate-passwords` for interactive multi-role walkthroughs).
  - See [docs/e2e-acceptance-checklist.md](file:///d:/Final_Project/Ops%20Flow/opsFlow/docs/e2e-acceptance-checklist.md) for the full production verification matrix, suspended-membership workspace note, and short manual browser/screenshot checklist.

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

## Environment Configuration & Deployment Requirements

### Local Development (`Backend/.env` and `Backend/.env.test`)

Both files are gitignored; copy from examples and fill in local credentials:

- `Backend/.env` (from [Backend/.env.example](file:///d:/Final_Project/Ops%20Flow/opsFlow/Backend/.env.example)): `NODE_ENV=development`, `PORT=5000`, `FRONTEND_URL=http://localhost:3000`, `DATABASE_URL`, `SHADOW_DATABASE_URL`, and SMTP settings.
- `Backend/.env.test` (from [Backend/.env.test.example](file:///d:/Final_Project/Ops%20Flow/opsFlow/Backend/.env.test.example)): `NODE_ENV=test`, `PORT=5001`, `FRONTEND_URL=http://localhost:3000`, and `DATABASE_URL` targeting `localhost:5432/opsflow_test` as `opsflow_test_app`.
- **Frontend:** Keep `VITE_API_BASE_URL` unset for same-origin `/api/*` requests ([Frontend/.env.example](file:///d:/Final_Project/Ops%20Flow/opsFlow/Frontend/.env.example)).

### Production Cloud Deployment (Vercel + Neon + Gmail SMTP)

- Required Vercel Production variables: `NODE_ENV=production`, `FRONTEND_URL=https://opsflow-virid-phi.vercel.app`, pooled runtime `DATABASE_URL` (`opsflow_app` with `?sslmode=verify-full`), `RATE_LIMIT_STORE=postgres`, 64-char `RATE_LIMIT_HASH_SECRET`, `TRUST_PROXY=vercel`, `PUBLIC_REGISTRATION_ENABLED=false`, `DB_POOL_MAX=3`, `DB_CONNECT_TIMEOUT_MS=10000`, `DB_STATEMENT_TIMEOUT_MS=10000`, `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_SECURE=true`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, optional `EMAIL_REPLY_TO`, and optional paired `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI=https://opsflow-virid-phi.vercel.app/api/auth/google/callback`.
- Never place `DIRECT_DATABASE_URL`, `SHADOW_DATABASE_URL`, owner credentials, `GOOGLE_CLIENT_SECRET`, or secrets into Vercel client (`VITE_*`) variables or Git.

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

- **Option A — Ethereal Sandbox (no Docker required):** Generate ephemeral test credentials using Nodemailer (`nodemailer.createTestAccount()`) and set `SMTP_HOST=smtp.ethereal.email`, `SMTP_PORT=587`, `SMTP_SECURE=false`, `SMTP_USER`, `SMTP_PASS`, and `EMAIL_FROM` inside local ignored `Backend/.env`.
- **Option B — Mailpit Local Capture:** Run Mailpit on SMTP port `1025` and UI port `8025` (`axllent/mailpit`), set `SMTP_HOST=localhost`, `SMTP_PORT=1025`, `SMTP_SECURE=false`, and inspect captured emails at `http://localhost:8025`.
- **Automated Tests (`NODE_ENV=test`):** Isolated automatically onto Nodemailer `jsonTransport` with zero network I/O.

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

# Frontend validation & API client tests + root production build
cd Frontend
npm test
cd ..
npm run build
```

> **Note on legacy [Backend/src/smoke-test.js](file:///d:/Final_Project/Ops%20Flow/opsFlow/Backend/src/smoke-test.js):** Steps 1–7 verify HTTP/DB startup, `/api/health`, `/api/ready`, and graceful shutdown, while Step 8 expects `0` rows in `opsflow_dev`. Once dev or demo records exist, Step 8 fails as expected (`Data pollution detected`). Do **not** delete dev/demo records or weaken database guards to pass Step 8.

---

## Demonstration Seed Instructions (Local Development Only)

Run [Backend/src/seed-demo.js](file:///d:/Final_Project/Ops%20Flow/opsFlow/Backend/src/seed-demo.js) against local `opsflow_dev` to seed two sample organizations (`Northstar Logistics`, `Veridian Cloud Ops`), 6 verified accounts covering all 4 roles, 8 memberships, 3 projects, 6 tasks, 3 comments, 3 issues, 2 incidents, 4 notifications, and 5 activity logs:

```powershell
# Windows PowerShell
cd Backend
$env:OPSFLOW_DEMO_PASSWORD = "<choose-local-demo-password>"
npm run seed:demo -- --confirm
# Pass --rotate-passwords only when explicitly rotating existing fixed demo account passwords:
# npm run seed:demo -- --confirm --rotate-passwords
Remove-Item Env:OPSFLOW_DEMO_PASSWORD
```

Demo accounts (local dev only; never hardcode passwords in repo files):
- `olivia.owner@demo.opsflow.local` — `OWNER` (Northstar & Veridian)
- `marcus.pm@demo.opsflow.local` — `PROJECT_MANAGER` (Northstar & Veridian)
- `elena.lead@demo.opsflow.local` — `TEAM_LEAD` (Northstar)
- `devon.dev@demo.opsflow.local` — `DEVELOPER` (Northstar)
- `priya.dev@demo.opsflow.local` — `DEVELOPER` (Northstar)
- `sam.veridian@demo.opsflow.local` — `DEVELOPER` (Veridian only)

---

## Known Limitations & Deployment Risk Register

- **Gmail SMTP inbox deliverability & email UX posture:** Consumer `@gmail.com` SMTP (`smtp.gmail.com:465`) delivers verification, recovery, and invitation emails (`SPF`, `DKIM`, and `DMARC` pass for `opsflow0433@gmail.com`), though Spam vs. Inbox placement for free `@gmail.com` senders is not guaranteed across all recipients without a verified custom domain. v1.2.0 upgrades all authentication and invitation templates with distinct subjects + reference codes (`X-Entity-Ref-ID`), recipient/workspace context, `IST`/`UTC` timestamps, and replacement-token warnings (these help distinguish messages but do not guarantee separate Gmail conversation threads or Inbox placement). Use a verified custom domain with an HTTPS transactional email API (e.g., Resend/Postmark/Brevo) before high-volume onboarding.
- **Unresolved `prisma` / `effect` advisory:** `@prisma/client` / `prisma` pulls `effect@3.20.0` (`GHSA-7589-6fvf-x4pw`), tracked in the risk register. Do **not** run `npm audit fix --force` (downgrades Prisma and breaks `prisma.config.ts`).
- **Sibling Neon database `PUBLIC CONNECT` visibility:** Within `opsflow_prod`, `PUBLIC` privileges (`CONNECT`, `TEMPORARY`, schema `USAGE`) were revoked; however, `opsflow_app` retains cluster-default `PUBLIC CONNECT` visibility on sibling Neon databases (`neondb`, `postgres`, `template1`), which remain untouched.
- **Channel binding in `pg`:** Runtime TLS 1.3 certificate and hostname verification (`sslmode=verify-full`) is enforced; strict SCRAM channel-binding negotiation via `pg` depends on driver support rather than URI parameter parsing alone.
- **Free-tier resource & cold-start bounds:** Vercel Hobby `60s` function timeout, Neon free-tier compute auto-suspend cold-wake latency, and Gmail daily sending caps apply.
- **Frontend bundle size:** `vite build` currently emits a single `1,053.87 kB` JS bundle (`280.10 kB` gzip) because `recharts` and route views are imported eagerly; route-level `React.lazy` splitting is deferred.
- **Manual browser verification & post-scrub credential posture:** Automated Chrome DevTools remote debugging was unavailable during cloud acceptance (`Option B` API verification completed), and temporary production scratch credentials were scrubbed prior to closure (`TEAM_LEAD` / `DEVELOPER` behaviors passed in `176/176` PostgreSQL integration and pre-deploy verification; live Vercel UI/API access for scrubbed synthetic accounts uses self-service `/forgot-password`, while local UI walkthroughs use `seed:demo -- --confirm --rotate-passwords`). See [docs/e2e-acceptance-checklist.md](file:///d:/Final_Project/Ops%20Flow/opsFlow/docs/e2e-acceptance-checklist.md).
