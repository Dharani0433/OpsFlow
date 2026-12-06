# OpsFlow — End-to-End Acceptance Checklist

**Branch:** `feature/delivery-readiness` (based on integration merge commit `ef7b527`)

**Verification Legend:**
- **Service / API / DB Verified:** Covered by automated Backend Jest unit/API tests, guarded PostgreSQL integration tests (`opsflow_test`), Frontend unit tests, or live backend HTTP probes (`node src/server.js`).
- **Browser E2E Not Executed:** UI routes/forms have not yet undergone automated or live browser E2E execution in this sprint.
- **Blocked (Developer B):** Functional delivery blocked until Developer B implements the cited endpoints, UI wiring, or workspace authorization hookup.

---

## Acceptance Matrix

| # | Workflow | Automated / HTTP Verification | Browser E2E Status | Blocker / Notes |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **Registration and email verification** | **Verified (Unit / API / PG Integration)** (`POST /api/auth/register`, `POST /api/auth/verify-email`, `POST /api/auth/resend-verification`) | **Not Executed** | Local browser email delivery requires Mailpit (`localhost:1025`) configured in `Backend/.env`. |
| 2 | **Login and logout** | **Verified (Unit / API / PG Integration + Live HTTP Probe)** (`POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout` with CSRF & cookie clearing) | **Not Executed** | Live backend HTTP probe verified seeded login -> `/api/auth/me` -> CSRF logout -> `401` post-logout on `:5000`. |
| 3 | **Password recovery** | **Blocked (Developer B)** | **Blocked (Developer B)** | Backend recovery endpoints not mounted in `auth.routes.js`; `/forgot-password` & `/reset-password` render prototype UI. |
| 4 | **Employee invitations** | **Blocked (Developer B)** | **Blocked (Developer B)** | `invitations` table, `token.js`, and email templates exist, but send/lookup/accept routes are pending Developer B; `/accept-invitation` uses prototype fixture data. |
| 5 | **Workspace selection and switching** | **Blocked (Developer B)** | **Blocked (Developer B)** | No backend `/api/workspaces` API or `setWorkspaceMembershipResolver(...)` hookup (`503 WORKSPACE_AUTH_NOT_CONFIGURED` verified via live HTTP probe); `SelectWorkspace.jsx` renders sample cards and never calls `setWorkspaceAuth(...)`. |
| 6 | **All four role dashboards** | **Partial** (`OWNER`/`PROJECT_MANAGER` verified via `GET /api/dashboards/overview` & integration suite; `TEAM_LEAD`/`DEVELOPER` **Blocked**) | **Blocked (Developer B)** | Workspace browser access awaits `#5`. `DashboardPage` shows a Developer B placeholder for `TEAM_LEAD` and `DEVELOPER`. |
| 7 | **Project management** | **Verified (Service / API / PG Integration)** (create, list, filter, detail, update, archive, eligible-members, member assign/remove) | **Blocked (Developer B)** | UI (`ProjectsPage`, `ProjectDetailPage`) implemented, but browser flows are blocked at `RequireWorkspace` until `#5` is wired. |
| 8 | **Task assignment and review** | **Verified (Service / API / PG Integration)** (assignee project checks, `TODO` <-> `IN_PROGRESS` <-> `IN_REVIEW` -> `DONE`, anti-self-approval `403`, PostgreSQL `FOR UPDATE` `[200, 409]`) | **Blocked (Developer B)** | UI (`TasksPage`, `TaskDetailPage`) implemented, but browser flows await `#5`. |
| 9 | **Task comments** | **Verified (Service / API / PG Integration)** (`POST /api/tasks/:taskId/comments`, notification & `ActivityLog` creation) | **Blocked (Developer B)** | UI comment thread implemented in `TaskDetailPage`; browser flow awaits `#5`. |
| 10 | **Team management** | **Blocked (Developer B)** | **Blocked (Developer B)** | `/team` renders `ModulePlaceholderPage`; team & invitation endpoints belong to Developer B. |
| 11 | **Issue tracking** | **Blocked (Developer B)** | **Blocked (Developer B)** | DB `issues` model & demo seed exist; `/api/issues` routes and live UI (`ModulePlaceholderPage`) belong to Developer B. |
| 12 | **Incident management** | **Blocked (Developer B)** | **Blocked (Developer B)** | DB `incidents` model & demo seed exist; `/api/incidents` routes and live UI (`ModulePlaceholderPage`) belong to Developer B. |
| 13 | **Notifications** | **Blocked (Developer B)** | **Blocked (Developer B)** | Business services persist `notifications` rows, but read/mark-read routes and live UI (`ModulePlaceholderPage`) belong to Developer B. |
| 14 | **Analytics** | **Verified (Service / API / PG Integration)** (`GET /api/analytics` across `OWNER`, `PROJECT_MANAGER`, `TEAM_LEAD`; `DEVELOPER` rejected `403`; project-scoped) | **Blocked (Developer B)** | `AnalyticsPage` (`Recharts`) implemented; browser flow awaits `#5`. |
| 15 | **Tenant isolation and unauthorized access rejection** | **Verified (Unit / API / PG Integration + Live HTTP Probe)** (fail-closed `503`, `401`, CSRF/origin/suspended/cross-tenant `403`, org-role ceiling `403`, composite DB FK rejection) | **Not Executed** (`RequireWorkspace` unit-guarded in app router) | Fail-closed `503 WORKSPACE_AUTH_NOT_CONFIGURED` confirmed against live server on `:5000`. |

---

## Executed Local Verification Summary

1. **Database & demonstration seed (`opsflow_dev`):**
   - `npx prisma migrate status --config prisma.config.ts` -> up to date (`2` migrations).
   - `npm run seed:demo` without `--confirm` -> exited `1` (`Explicit confirmation required`).
   - `npm run seed:demo -- --confirm` -> idempotent non-destructive seeding confirmed across repeat runs (`6` users across all `4` roles, `2` organizations, `3` projects, `6` tasks, `3` comments, `3` issues, `2` incidents, `4` notifications, `5` activity logs), with explicit password rotation supported only via `--rotate-passwords`.
2. **Automated Backend & Frontend suites:**
   - `Backend`: `npm test` (unit/API) and `npm run test:integration` (guarded live PG suite against `opsflow_test` with `14`-table post-flight empty verification).
   - `Frontend`: `npm test` and `npm run build` (`vite build`).
   - Note on `Backend/src/smoke-test.js`: Steps 1–7 (`/api/health`, `/api/ready`, concurrent probes, SIGINT drain, `statement_timeout: 10s`) pass; Step 8 fails on populated `opsflow_dev` (`Data pollution detected: table users has 6 rows!`) because it asserts an empty DB from B3.7.1. Do **not** delete dev/demo data or weaken DB guards to pass Step 8.
3. **Live backend HTTP probe (`node src/server.js` on `http://localhost:5000`):**
   - `GET /api/health` -> `200` (`success: true`)
   - `GET /api/ready` -> `200` (`database: "connected"`)
   - `POST /api/auth/login` (`olivia.owner@demo.opsflow.local`) -> `200` (`opsflow_sid` + `opsflow_csrf` issued)
   - `GET /api/auth/me` -> `200` (`user`, `session`)
   - `GET /api/projects` (with `X-Organization-Id`) -> `503 WORKSPACE_AUTH_NOT_CONFIGURED` (fail-closed guard confirmed active)
   - `POST /api/auth/logout` (with `X-CSRF-Token`) -> `200` (`loggedOut: true`), followed by `GET /api/auth/me` -> `401`
