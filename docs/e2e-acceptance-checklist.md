# OpsFlow — End-to-End Acceptance Checklist

**Branch:** `feature/final-acceptance` (based on `058dba1` + SMTP timeout & transport cleanup hardening)

**Verification Legend:**
- **Browser E2E + Automated & Live HTTP Verified:** Executed directly in live Chrome via Chrome DevTools (`http://localhost:3000` -> `http://localhost:5000` -> `opsflow_dev`), alongside automated Backend unit/API, guarded PostgreSQL integration (`opsflow_test`), and Frontend test suites.
- **API / PG Integration / Sandbox Verified (Browser Token Flow Pending Owner Check):** Verified across Backend unit/API tests, PostgreSQL integration suites, live HTTP endpoints, and Ethereal SMTP submission (`smtp.ethereal.email:587`), while interactive browser email-link click-through from Ethereal webmail remains optional for the project owner.

---

## Acceptance Matrix

| # | Workflow | Verification Status | Evidence & Observed Results |
| :--- | :--- | :--- | :--- |
| 1 | **Registration and email verification** | **API / PG Integration & Ethereal Sandbox Verified (Browser E2E Not Executed)** | Backend unit, API, and PG integration tests cover signup, unverified `403`, token expiry/single-use, and resend (`503` on failure). Live Ethereal `sendVerificationEmail` returned `delivered: true` (`transportMode: "smtp"`). Interactive browser signup + Ethereal inbox link click pending manual owner check. |
| 2 | **Login and logout** | **Browser E2E + API / PG Integration Verified** | Live Chrome login/logout verified for all four demo roles (`olivia.owner`, `marcus.pm`, `elena.lead`, `devon.dev`), plus protected-route redirect (`/projects` -> `/login?redirect=%2Fprojects`). Unverified `403` verified in PG integration. |
| 3 | **Password recovery** | **API / PG Integration, Ethereal Sandbox & `/forgot-password` Browser UI Verified** | Live Chrome `/forgot-password` submission showed neutral `"Check your inbox"` state; live `POST /api/auth/forgot-password` returned `200` with Ethereal `sendPasswordResetEmail` delivery (`delivered: true`); atomic reset + old-session revocation verified in PG integration (`passwordRecovery.flow.integration.test.js`). Interactive reset-token link click in Chrome pending manual check. |
| 4 | **Employee invitations** | **API / PG Integration, Ethereal Sandbox & UI Route Verified** | Live Ethereal `sendInvitationEmail` returned `delivered: true`; Chrome verified `/accept-invitation` invalid/missing token alert and `/team` invitations list; full create/preview/accept/revoke lifecycle verified in PG integration (`invitation.integration.test.js`). Live Ethereal invite link click in Chrome pending manual check. |
| 5 | **Workspace selection and switching** | **Browser E2E + API / PG Integration Verified** | Chrome verified `/select-workspace` listing `Northstar Logistics` & `Veridian Cloud Ops` for `olivia.owner`, switching Northstar -> Veridian (`VR-SEC` only, zero Northstar leakage), and `page.reload` session restoration on `/dashboard` (`marcus.pm`). |
| 6 | **All four role dashboards** | **Browser E2E + API / PG Integration Verified** | Chrome verified live PostgreSQL dashboards for `OWNER` (`/dashboard`), `PROJECT_MANAGER` (`Project Manager Command Center`), `TEAM_LEAD` (`Team Lead Command Center`), and `DEVELOPER` (`Developer Workbench`) with role-scoped HTTP rejection checks (`403`). |
| 7 | **Project management** | **Browser E2E + API / PG Integration Verified** | Chrome verified creating synthetic project `"Acceptance Test Project"` (`ACC1`), opening Project Detail, and assigning `Elena Rostova` (`TEAM_LEAD`, `2 authorized members`). |
| 8 | **Task assignment and review** | **Browser E2E + API / PG Integration Verified** | Chrome verified assigning `"Verify browser workflow"` -> `Elena` progressing `TODO` -> `IN_PROGRESS` -> `IN_REVIEW` (with anti-self-approval notice banner) -> `Marcus` approving `IN_REVIEW` -> `DONE`. Live HTTP rejected Developer & submitter `DONE` attempts (`403 FORBIDDEN`); `FOR UPDATE` serialization (`[200, 409]`) verified in PG integration. |
| 9 | **Task comments & activity history** | **Browser E2E + API / PG Integration Verified** | Chrome verified posting `"Submitted via browser acceptance."` (`1 comments`) and full immutable Activity History timeline (`Created` -> `TODO->IN_PROGRESS` -> `IN_PROGRESS->IN_REVIEW` -> `Commented` -> `IN_REVIEW->DONE`). |
| 10 | **Team management** | **Browser UI & API / PG Integration Verified (Suspension Mutation in PG Suite)** | Chrome verified `/team` rendering 5 Northstar employees & role UI (`OWNER`/`PM`), with `Team` nav hidden from `TEAM_LEAD`/`DEVELOPER`. Membership suspension access rejection (`403`) verified cleanly in `workspaceAndBusiness.integration.test.js`. |
| 11 | **Issue tracking** | **Browser E2E + API / PG Integration Verified** | Chrome verified creating `"Synthetic browser issue"` in `ACC1` assigned to `Elena Rostova` and updating status to `RESOLVED`. |
| 12 | **Incident management** | **Browser E2E + API / PG Integration Verified** | Chrome verified declaring `"Synthetic browser incident"` in `ACC1` (`Marcus Vance` commander) and updating lifecycle stage to `RESOLVED` (with `MITIGATED` seeded/API tested). |
| 13 | **Notifications** | **Browser E2E + API / PG Integration Verified** | Chrome verified `Elena`'s unread notification badge incrementing (`4 unread`), opening `/notifications`, clicking `Mark Read` on assignment alert, badge decrementing to `3`, and row status changing to `Read`. |
| 14 | **Analytics** | **Browser E2E + API / PG Integration Verified** | Chrome verified `/analytics` Recharts views for `OWNER` and `TEAM_LEAD`, nav omission for `DEVELOPER`, and direct `/analytics` redirect to `/dashboard` for `DEVELOPER`; live HTTP confirmed `403` for `DEVELOPER`. |
| 15 | **Tenant isolation and unauthorized access rejection** | **Browser E2E + API / PG Integration Verified** | Verified across Chrome workspace switching & role redirects, live HTTP probes (`401` unauth/post-logout, `403` origin/CSRF/wrong-org/self-approval, `404` cross-tenant resource), and PG integration (suspended membership `403`, composite FK isolation). |

---

## Remaining Manual Verification (Optional Before Production Sign-Off)

1. Interactive browser walkthrough of full email-link clicks from Ethereal webmail for `/register` -> `/verify-email?token=...`, `/forgot-password` -> `/reset-password?token=...`, and `/team` Invite -> `/accept-invitation?token=...` (currently verified across Ethereal SMTP dispatch + Backend PG integration suites + UI validation/error states).
2. Configure production SMTP provider credentials, TLS termination (`NODE_ENV=production`), deployed `FRONTEND_URL`, and reverse-proxy `trust proxy` before non-local deployment.

> **Legacy smoke script note:** [Backend/src/smoke-test.js](file:///d:/Final_Project/Ops%20Flow/opsFlow/Backend/src/smoke-test.js) Step 8 asserts `0` rows in `opsflow_dev` and will fail while development/demo records exist. Do **not** delete dev records or weaken DB guards solely to pass Step 8.
