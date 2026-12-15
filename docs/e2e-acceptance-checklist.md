# OpsFlow — End-to-End & Live Production Acceptance Checklist

- **Live Production URL:** `https://opsflow-virid-phi.vercel.app`
- **Production Branch Baseline:** `main` at `eb6a150e581bcaa5fb429740fcd29d8d37aaf4b3` (PR #12 merged)
- **Automated Baseline:** `865/865` passing tests across `79` suites (`620` Backend unit/API, `176` guarded PostgreSQL integration, `69` Frontend) + clean isolated `NODE_ENV=production` build.

**Verification Legend:**
- **Production Verified (HTTPS API / Neon / Gmail SMTP):** Executed directly against `https://opsflow-virid-phi.vercel.app`, Neon `opsflow_prod`, and Gmail SMTP (`smtp.gmail.com:465`).
- **Local Chrome Verified (Pre-Deploy):** Verified on `feature/final-acceptance` (`http://localhost:3000` -> `http://localhost:5000` -> `opsflow_dev`), noted where live production browser walkthrough remains manual under Option B (remote Chrome debugging unavailable).
- **Pending Owner Final Check:** Requires final one-time owner execution or manual browser check cleanly isolated from automated runs.

---

## Live Production & Local Acceptance Matrix

| # | Workflow | Production (`opsflow-virid-phi.vercel.app`) Status | Evidence & Observed Results |
| :--- | :--- | :--- | :--- |
| 1 | **Infrastructure, Health & Readiness** | **Production Verified** | `GET /api/health` (`200`), `GET /api/ready` (`200`, Neon `opsflow_prod` connected as `opsflow_app`), unknown API route `404` JSON, `__opsflow_path` override rejected `400 INVALID_REQUEST_PATH`, `Cache-Control: no-store`, `HSTS`, `nosniff`, and Vite JS/CSS static assets (`200`). |
| 2 | **Registration Flag, Signup & Email Verification** | **Production Verified** | Verified `PUBLIC_REGISTRATION_ENABLED=false` (`403 REGISTRATION_DISABLED`), temporarily enabled for 2 synthetic orgs (`Alpha` & `Beta`, `201`), verified resend invalidation of Alpha's older token + verification of fresh token, unverified login rejection (`403 EMAIL_NOT_VERIFIED`), and restored `PUBLIC_REGISTRATION_ENABLED=false` (`200`/`403` re-verified). *(Note: Gmail initially placed messages in Spam.)* |
| 3 | **Login, Cookies, CSRF, Origin & Logout** | **Production Verified** | Owner login set `opsflow_sid` (`HttpOnly; Secure; SameSite=Lax`) and `opsflow_csrf` (`Secure; SameSite=Lax`); missing CSRF & bad `Origin` returned `403 CSRF_VALIDATION_FAILED`; logout returned `200` and immediately revoked session (`401 UNAUTHENTICATED`). |
| 4 | **Password Recovery (`forgot-password` / `reset-password`)** | **Production Verified** | `POST /api/auth/forgot-password` (`200`) delivered via Gmail SMTP; 15m TTL expiry observed (`400 INVALID_RESET_TOKEN`); fresh token `POST /api/auth/reset-password` returned `200`, rejected old password (`401`), revoked pre-reset `Beta` Owner session (`401` on `/api/auth/me`), and permitted new-password login (`200`). |
| 5 | **Employee Invitations & Multi-Role Onboarding** | **Production Verified (Invites, Acceptance & Email Verification Completed)** | `Alpha` Owner invited `PROJECT_MANAGER`, `TEAM_LEAD`, and `DEVELOPER` (`201`, `emailSent: true`), plus revoked invite test (`REVOKED`). All 3 accepted invitations (`ACTIVE` org memberships created) and all 3 verification email links were subsequently completed by the owner. `Beta` invited `Alpha` Owner (`accept-authenticated` verified, `2` workspaces). |
| 6 | **Workspace Selection & Switching** | **Production Verified (Suspended Beta Membership Retained)** | `Alpha` Owner listed `2` workspaces, switched `Alpha -> Beta` (`0` Alpha data leaked), created a Beta project as `PROJECT_MANAGER`, and switched back to `Alpha` (`Alpha` did not see Beta's project). Note: `Alpha` Owner's `Beta` membership (`PROJECT_MANAGER`) was later intentionally suspended in check #9 and remains `SUSPENDED` in `opsflow_prod`. |
| 7 | **Role Dashboards & Analytics** | **Production Verified (`OWNER` & `PROJECT_MANAGER` Live); `TEAM_LEAD` / `DEVELOPER` Pre-Deploy & Integration Verified** | `GET /api/dashboards/overview` and `GET /api/analytics` returned `200` for `OWNER` (`Alpha`, `Beta`) and `PROJECT_MANAGER` (`Beta`). Although all 3 invited role emails (`PM`, `TEAM_LEAD`, `DEVELOPER`) are verified, live Vercel logins for those accounts were not re-executed because temporary scratch passwords were scrubbed before closure (`TEAM_LEAD` and `DEVELOPER` dashboards/RBAC passed `176/176` guarded PG integration and local Chrome acceptance). |
| 8 | **Project, Task, Comment, Issue & Incident Lifecycles** | **Production Verified (`OWNER`/`PM`); Non-Self `TEAM_LEAD` Approval Integration Verified** | Live `Alpha` & `Beta` project creation (`201`), member assignments (`PM`, `TEAM_LEAD`, `DEVELOPER` -> `200`), task creation (`201`), task comment (`201`), `TODO -> IN_PROGRESS -> IN_REVIEW` (`200`), **self-approval rejection** (`DONE` rejected), issue create+resolve (`201`/`200`), and incident create+mitigate (`201`/`200`). Non-self `TEAM_LEAD` `IN_REVIEW -> DONE` approval passed `176/176` PG integration & pre-deploy checks; live post-verification rerun deferred due to scrubbed scratch passwords. |
| 9 | **Team Management & Membership Suspension** | **Production Verified** | `Beta` Owner suspended `Alpha` Owner's `PROJECT_MANAGER` membership (`PATCH /api/team/members/:id` -> `200`); `Alpha` Owner immediately received `403 FORBIDDEN` on `Beta` workspace select & `/api/projects`, while `Alpha` Owner workspace remained `200`. `PM` self-escalation to `OWNER` rejected (`400`). |
| 10 | **Notifications & Unread Counts** | **Production Verified** | Live `GET /api/notifications`, `GET /api/notifications/unread-count`, and `POST /api/notifications/read-all` (`unreadCount` -> `0`). |
| 11 | **Rate Limiting & Cross-Tenant Isolation** | **Production Verified** | Live PostgreSQL `RateLimit` headers observed across auth and business endpoints (`5`/`10`/`120`/`200` windows). `Beta` Owner attempting `X-Organization-Id: Alpha` or querying Alpha project/task/issue/incident UUIDs rejected (`403`/`404`). |
| 12 | **Live Browser UI & Mobile Responsiveness** | **Pending Manual Owner Browser Check (Option B)** | Remote Chrome DevTools unavailable during cloud acceptance (`list_pages` timed out). Use checklist below on `https://opsflow-virid-phi.vercel.app`. |

---

## Short Manual Browser Testing & Sanitized Screenshot Checklist

### Option A — Recommended Fast Local Multi-Role Walkthrough (`http://localhost:3000`)

Because temporary production scratch credentials were scrubbed before closure, existing local demo accounts in `opsflow_dev` provide immediate access to all four roles and two active workspaces without recreating accounts or sending reset emails:

1. **Establish a local walkthrough password privately (never printed or committed):**
   ```powershell
   cd Backend
   $sec = Read-Host "Choose local demo password (8+ chars)" -AsSecureString
   $ptr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
   try {
     $env:OPSFLOW_DEMO_PASSWORD = [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
     npm run seed:demo -- --confirm --rotate-passwords
   } finally {
     [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
     Remove-Item Env:OPSFLOW_DEMO_PASSWORD -ErrorAction SilentlyContinue
     $sec.Dispose()
   }
   ```
2. **Start servers & walk through roles on `http://localhost:3000`:**
   - Terminal 1 (`Backend/`): `npm start` (`http://localhost:5000`)
   - Terminal 2 (`Frontend/`): `npm run dev` (`http://localhost:3000`)
   - Log in with the password chosen above:
     - `olivia.owner@demo.opsflow.local` (`OWNER` — active in both `Northstar Logistics` and `Veridian Cloud Ops`; test workspace switcher `/select-workspace`, Overview dashboard, Team, Analytics, Notifications)
     - `marcus.pm@demo.opsflow.local` (`PROJECT_MANAGER` — active in both orgs)
     - `elena.lead@demo.opsflow.local` (`TEAM_LEAD` — squad dashboard & non-self task approval in `Northstar Logistics`)
     - `devon.dev@demo.opsflow.local` (`DEVELOPER` — My Work dashboard, restricted project creation/analytics)

### Option B — Live Production Manual Check & Sanitized Screenshots (`https://opsflow-virid-phi.vercel.app`)

1. **Public Auth Screens & Closed Onboarding (Incognito Window, Desktop `1280x800` + Mobile `390x844`):**
   - Open `https://opsflow-virid-phi.vercel.app/` -> redirects to `/login`; confirm clean layout, zero horizontal overflow, and zero Console / HTTP 5xx errors in DevTools.
   - Visit `/register` -> verify `"Public registration is disabled"` notice displays accurately without submitting forms.
   - Visit `/dashboard` while logged out -> verify redirect to `/login`.
   - Visit `/forgot-password` -> confirm neutral submission UI.
2. **Optional Authenticated Production Walkthrough (Reconciling Scrubbed Credentials & Suspended Beta Membership):**
   - Because temporary scratch passwords were scrubbed, use `/forgot-password` on `https://opsflow-virid-phi.vercel.app` for any retained synthetic account (`+opsflow-beta-emh50` using the password from recovery acceptance, or `+opsflow-alpha-emh50`, `+opsflow-pm-emh50`, `+opsflow-lead-emh50`, `+opsflow-dev-emh50`).
   - **Suspended Beta membership note:** `Alpha` Owner (`+opsflow-alpha-emh50`) currently holds `1` active workspace (`OpsFlow D6 Alpha emh50`) and an intentionally `SUSPENDED` `PROJECT_MANAGER` membership in `OpsFlow D6 Beta emh50` (`403 FORBIDDEN` if accessed). To restore two active workspaces on production, `Beta` Owner (`+opsflow-beta-emh50`) can reactivate that membership under `/team`; otherwise expect Beta selection to fail closed as verified.
   - Capture Desktop + Mobile screenshots in `docs/screenshots/` (redact/crop any personal email aliases or sensitive banners) covering **Dashboard**, **Projects / Task Detail**, **Issues / Incidents**, **Analytics**, and **Notifications**, then log out and confirm `/dashboard` redirects to `/login`.

> **Post-Release Email UX Enhancement Backlog (Deferred to Future Release — No Implementation/Deploy Change in v1.1.0):**
> Production acceptance observed that identical subjects (`"Verify your OpsFlow email"`, `"Reset your OpsFlow password"`), Gmail thread grouping across replacement sends, limited account/organization identification, and GMT-only timestamps make older invalidated emails hard to distinguish from the newest valid email. Future enhancement scope:
> 1. Distinct and descriptive subject lines (reducing thread collision on replacement sends).
> 2. Clear account and organization identification where applicable.
> 3. Request generation and expiry timestamps with explicit timezone clarity.
> 4. Prominent warnings stating that issuing a replacement token immediately invalidates prior tokens.
> 5. Consistent, polished HTML and plain-text templates across verification, password reset, and invitations.

> **Legacy smoke script note:** [Backend/src/smoke-test.js](file:///d:/Final_Project/Ops%20Flow/opsFlow/Backend/src/smoke-test.js) Step 8 asserts `0` rows in `opsflow_dev` and will fail while development/demo records exist.
