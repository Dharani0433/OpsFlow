# OpsFlow — End-to-End Acceptance Checklist

**Branch:** `feature/auth-recovery` (synchronized with `origin/feature/authentication-backend` at `87e3d7e`)

**Verification Legend:**
- **Verified (Unit / API / PG Integration + Live Server Probe):** Covered by automated Backend Jest unit/API tests (`32` suites), guarded PostgreSQL integration tests (`30` suites on `opsflow_test`), Frontend Node unit tests (`68` tests) + Vite production build, and live HTTP probes against Vite (`:3000`) -> Express (`:5000`) on `opsflow_dev`.
- **Browser E2E Not Executed:** Interactive Chrome DevTools browser E2E (`chrome_devtools` MCP) could not execute because remote debugging was not active in Chrome (`DevToolsActivePort` missing / `ENOENT`).

---

## Acceptance Matrix

| # | Workflow | Automated / HTTP Verification | Browser E2E Status | Notes |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **Registration and email verification** | **Verified (Unit / API / PG Integration)** (`POST /api/auth/register`, `POST /api/auth/verify-email`, `POST /api/auth/resend-verification`) | **Not Executed** | Local browser email delivery requires Mailpit (`localhost:1025`) configured in `Backend/.env`. |
| 2 | **Login and logout** | **Verified (Unit / API / PG Integration)** (`POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout` with CSRF & cookie clearing) | **Not Executed** | Validated session lifecycle, `lockUserRowForAuth`, and CSRF double-submit cookies. |
| 3 | **Password recovery** | **Verified (Unit / API / PG Integration)** (`POST /api/auth/forgot-password`, `POST /api/auth/reset-password`, strict AUTH-TOKEN-001 64-hex, session revocation, concurrent `FOR UPDATE` serialization) | **Not Executed** | `ForgotPassword.jsx` & `ResetPassword.jsx` wired to `authApi.forgotPassword` / `authApi.resetPassword`. |
| 4 | **Employee invitations** | **Verified (Unit / API / PG Integration)** (`POST /api/invitations`, `GET /api/invitations`, `POST /api/invitations/:id/revoke`, `GET /api/invitations/preview`, `POST /api/invitations/accept`, `POST /api/invitations/accept-authenticated`) | **Not Executed** | `AcceptInvitation.jsx` & `TeamManagementPage.jsx` connected cleanly; `OWNER` invitations rejected (`chk_invitations_no_owner`). |
| 5 | **Workspace selection and switching** | **Verified (Unit / API / PG Integration)** (`GET /api/workspaces`, `GET /api/workspaces/current`, `POST /api/workspaces/select`, real `resolveWorkspaceMembership` registered in `app.js`) | **Not Executed** | `WorkspaceContext.jsx` stores only `opsflow_selected_org_id` in `sessionStorage` and revalidates server-side. |
| 6 | **All four role dashboards** | **Verified (Service / API / PG Integration)** (`GET /api/dashboards/overview` for `OWNER`/`PROJECT_MANAGER`; `GET /api/dashboards/team-lead` & `GET /api/dashboards/developer` with strict role isolation) | **Not Executed** | `DashboardPage.jsx` renders live role-scoped dashboards for all four roles. |
| 7 | **Project management** | **Verified (Service / API / PG Integration)** (create, list, filter, detail, update, archive, eligible-members, member assign/remove) | **Not Executed** | `ProjectsPage.jsx`, `ProjectDetailPage.jsx` wired through `RequireWorkspace`. |
| 8 | **Task assignment and review** | **Verified (Service / API / PG Integration)** (assignee project checks, `TODO` <-> `IN_PROGRESS` <-> `IN_REVIEW` -> `DONE`, anti-self-approval `403`, PostgreSQL `FOR UPDATE` `[200, 409]`) | **Not Executed** | `TasksPage.jsx`, `TaskDetailPage.jsx` wired through `RequireWorkspace`. |
| 9 | **Task comments** | **Verified (Service / API / PG Integration)** (`POST /api/tasks/:taskId/comments`, notification & `ActivityLog` creation) | **Not Executed** | Comment thread implemented in `TaskDetailPage.jsx`. |
| 10 | **Team management** | **Verified (Service / API / PG Integration)** (`GET /api/team/members`, `GET /api/team/members/:id`, `PATCH /api/team/members/:id`, role hierarchy & self/OWNER protection) | **Not Executed** | `TeamManagementPage.jsx` wired at `/team` for `OWNER` & `PROJECT_MANAGER`. |
| 11 | **Issue tracking** | **Verified (Service / API / PG Integration)** (`GET/POST /api/issues`, `GET/PATCH /api/issues/:id`, assignee notifications, activity logs, project isolation) | **Not Executed** | `IssuesPage.jsx` wired at `/issues`. |
| 12 | **Incident management** | **Verified (Service / API / PG Integration)** (`GET/POST /api/incidents`, `GET/PATCH /api/incidents/:id`, commander notifications, lifecycle timestamps) | **Not Executed** | `IncidentsPage.jsx` wired at `/incidents`. |
| 13 | **Notifications** | **Verified (Service / API / PG Integration)** (`GET /api/notifications`, `GET /api/notifications/unread-count`, `POST /api/notifications/:id/read`, `POST /api/notifications/read-all`, strict recipient isolation) | **Not Executed** | `NotificationsPage.jsx` & live unread badge in `AppShell.jsx` wired cleanly. |
| 14 | **Analytics** | **Verified (Service / API / PG Integration)** (`GET /api/analytics` across `OWNER`, `PROJECT_MANAGER`, `TEAM_LEAD`; `DEVELOPER` rejected `403`; project-scoped) | **Not Executed** | `AnalyticsPage.jsx` (`Recharts`) wired cleanly. |
| 15 | **Tenant isolation and unauthorized access rejection** | **Verified (Unit / API / PG Integration)** (`401`, CSRF/origin/suspended/cross-tenant `403`, org-role ceiling `403`, composite DB FK rejection, fail-closed `503` when resolver unset in isolated app tests) | **Not Executed** | Protected across both Developer A and Developer B routers and PostgreSQL integration suites. |
