# OpsFlow

**A multi-tenant project and operations management platform for teams to organize workspaces, manage projects, track tasks, coordinate teams, resolve issues, and monitor operational progress.**

Built with React, Node.js, Express, PostgreSQL, and Prisma.

<p align="center">
  <a href="https://opsflow-virid-phi.vercel.app/">
    <strong>Live Application</strong>
  </a>
  &nbsp; | &nbsp;
  <a href="https://github.com/Dharani0433/OpsFlow">
    <strong>GitHub Repository</strong>
  </a>
</p>
---

## Overview

OpsFlow is a full-stack, multi-tenant operations management application designed to help organizations coordinate their teams and manage their daily workflows from a centralized workspace.

The application provides role-based access, workspace management, project and task workflows, team coordination, issue tracking, incident management, notifications, and operational analytics.

Each organization operates within its own workspace, with access controlled by assigned roles and permissions.

**Current deployment information**

- Latest release: `v1.2.0`
- Deployment platform: Vercel
- Deployment status: Ready
- Database: Neon PostgreSQL
- Public registration: Currently disabled
- Application URL: [https://opsflow-virid-phi.vercel.app/](https://opsflow-virid-phi.vercel.app/)

## Application Screenshots

### Login
![OpsFlow Login](docs/screenshots/login-1280x720.png)

### Workspace Registration
![OpsFlow Registration](docs/screenshots/register-1280x720.png)

### Dashboard
![OpsFlow Dashboard](docs/screenshots/dashboard-empty.webp.png)

**Note:** The dashboard currently shows an empty workspace.
No project or task records have been created, so the metrics
and analytics are not populated.



**Note:** The dashboard screenshot currently represents an empty workspace. No project or task records have been created in this workspace, so the dashboard metrics and analytics have no populated data to display.

---

## Key Features

### 1. Authentication and Account Management

- User authentication and session management.
- Email verification.
- Password recovery and reset.
- Google OAuth 2.0 / OpenID Connect integration.
- Secure HTTP-only session cookies.
- CSRF protection and origin validation.
- Session revocation and account security controls.

### 2. Multi-Tenant Workspace Management

- Organization-based workspaces.
- Workspace membership management.
- Multiple workspace support.
- Workspace switching.
- Invitation-based onboarding.
- Role-based workspace access.

### 3. Role-Based Access Control

OpsFlow supports four primary roles:

| Role            | Responsibility                            |
| --------------- | ----------------------------------------- |
| OWNER           | Organization and workspace administration |
| PROJECT_MANAGER | Project and team coordination             |
| TEAM_LEAD       | Team-level task and workflow management   |
| DEVELOPER       | Assigned project and task execution       |

Each role receives permissions according to its responsibilities.

### 4. Project and Task Management

- Project creation and management.
- Project membership management.
- Task assignment and tracking.
- Task status management.
- Task comments and activity history.
- Task review and approval workflow.
- Role-based task permissions.

### 5. Team Management

- Team member management.
- Role hierarchy management.
- Membership suspension.
- Workspace-level team coordination.

### 6. Issue and Incident Management

- Issue tracking.
- Incident reporting and management.
- Status tracking.
- Organization-scoped issue and incident access.

### 7. Notifications

- Persistent notifications.
- Unread notification count.
- Notification management.
- Activity-related updates.

### 8. Operational Analytics

- Project progress overview.
- Task completion metrics.
- Task status distribution.
- Organization and project-level analytics.

Analytics depend on available project and task records. An empty workspace will display empty metrics until data is added.

---

## Technology Stack

### Frontend

- React 19
- Vite 6
- JavaScript
- React Router 7
- Tailwind CSS 3
- Recharts 3

### Backend

- Node.js 24
- Express 5
- REST APIs
- Prisma ORM 7
- PostgreSQL
- Zod
- Nodemailer

### Authentication and Security

- Argon2id password hashing
- Google OAuth 2.0 / OIDC
- Secure HTTP-only cookies
- CSRF protection
- Helmet security headers
- CORS and origin validation
- Role-based authorization

### Database and Deployment

- PostgreSQL
- Neon Database
- Vercel
- Git and GitHub

### Testing

- Jest
- Supertest
- Node.js native test runner
- PostgreSQL integration testing

---

## System Architecture

The application follows a frontend-backend architecture.

```text
                  User
                   |
                   v
            React Frontend
              (Vite SPA)
                   |
                   v
             REST API
             (Express)
                   |
          Authentication
          Workspace Access
          Request Validation
                   |
                   v
             Prisma ORM
                   |
                   v
             PostgreSQL
             (Neon DB)

                   |
                   v
             Email Service
               (SMTP)
```

### Architecture Highlights

- React frontend communicates with the Express backend through REST APIs.
- Express handles authentication, authorization, request validation, and business logic.
- Prisma ORM manages database operations.
- PostgreSQL stores application and workspace data.
- Tenant-scoped database relationships help maintain organization-level data isolation.
- Email services support account verification, password recovery, and invitations.

---

## Role Permissions

| Capability                | OWNER             | PROJECT_MANAGER   | TEAM_LEAD         | DEVELOPER         |
| ------------------------- | ----------------- | ----------------- | ----------------- | ----------------- |
| Organization management   | Yes               | No                | No                | No                |
| Project management        | All projects      | Assigned projects | Assigned projects | Assigned projects |
| Task creation and editing | Yes               | Yes               | Assigned projects | No                |
| Task approval             | Yes               | Yes               | Yes               | No                |
| Team role management      | Yes               | Limited           | No                | No                |
| Analytics                 | Organization-wide | Assigned projects | Assigned projects | No                |
| Issue and incident access | Yes               | Yes               | Yes               | Assigned/reported |

Access is enforced through backend authorization and workspace membership checks.

---

## My Contributions

- Designed and developed the OpsFlow application.
- Developed the React frontend and Express backend.
- Worked on PostgreSQL database design using Prisma ORM.
- Implemented authentication and role-based authorization.
- Developed multi-tenant workspace management.
- Implemented project, task, team, issue, and incident workflows.
- Integrated Google authentication and email functionality.
- Developed automated tests and deployment configuration.

---

## Project Structure

```text
OpsFlow/
│
├── Backend/
│   ├── src/
│   │   ├── controllers/
│   │   ├── middleware/
│   │   ├── routes/
│   │   ├── services/
│   │   └── ...
│   ├── prisma/
│   ├── .env.example
│   └── package.json
│
├── Frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── services/
│   │   └── ...
│   ├── .env.example
│   └── package.json
│
├── api/
├── docs/
│   └── screenshots/
├── vercel.json
├── package.json
└── README.md
```

---

## Getting Started

### Prerequisites

Install the following before running the application:

- Node.js 24 or compatible version.
- npm.
- PostgreSQL.
- Git.

### 1. Clone the Repository

```bash
git clone https://github.com/Dharani0433/OpsFlow.git

cd OpsFlow
```

### 2. Install Backend Dependencies

```bash
cd Backend
npm install
```

### 3. Configure Backend Environment

Create a local `.env` file using the provided example:

```bash
cp .env.example .env
```

Configure the required values:

```env
NODE_ENV=development
PORT=5000
FRONTEND_URL=http://localhost:3000

DATABASE_URL=your_postgresql_connection_string
SHADOW_DATABASE_URL=your_shadow_database_connection_string

SMTP_HOST=your_smtp_host
SMTP_PORT=your_smtp_port
SMTP_USER=your_email
SMTP_PASS=your_email_password
EMAIL_FROM=your_sender_email
```

Configure Google OAuth credentials if you want to test Google authentication locally.

Never commit real credentials or environment files.

### 4. Run Database Migrations

From the `Backend` directory:

```bash
npx prisma validate --config prisma.config.ts

npx prisma migrate deploy --config prisma.config.ts

npx prisma migrate status --config prisma.config.ts
```

### 5. Start the Backend

```bash
npm start
```

The backend runs at:

`http://localhost:5000`

### 6. Install Frontend Dependencies

Open another terminal:

```bash
cd Frontend
npm install
```

### 7. Start the Frontend

```bash
npm run dev
```

The frontend runs at:

`http://localhost:3000`

---

## Demo Data

A local demonstration dataset can be created using the demo seed script.

From the `Backend` directory, configure a local demo password and run:

```powershell
$env:OPSFLOW_DEMO_PASSWORD = "your-local-demo-password"

npm run seed:demo -- --confirm

Remove-Item Env:OPSFLOW_DEMO_PASSWORD
```

This creates sample organizations, users, memberships, projects, tasks, issues, incidents, notifications, and activity records in the local development database.

**Important:** Demo data is intended for local development. Do not publish passwords or use local demo credentials on the public deployment.

---

## Testing

OpsFlow includes backend, frontend, and PostgreSQL integration tests.

### Backend Tests

```bash
cd Backend
npm test
```

### Backend Integration Tests

```bash
npm run test:integration
```

### Frontend Tests

```bash
cd Frontend
npm test
```

### Production Build

From the repository root:

```bash
npm run build
```

### Latest Automated Verification

The documented v1.2.0 automated verification recorded:

| Test Category                |   Test Results |
| ---------------------------- | -------------: |
| Backend unit and API tests   |     636 passed |
| PostgreSQL integration tests |     178 passed |
| Frontend tests               |      69 passed |
| **Total**                    | **883 passed** |

These results represent automated verification, including local integration testing. They should not be interpreted as 883 tests executed against the live Vercel deployment.

---

## Deployment

OpsFlow is deployed using:

- **Frontend and Backend:** Vercel
- **Database:** Neon PostgreSQL
- **Email:** SMTP through Nodemailer

### Deployment Steps

1. Push the application code to GitHub.
2. Import the repository into Vercel.
3. Configure the required server-side environment variables.
4. Configure the Neon PostgreSQL connection.
5. Configure authentication and email settings.
6. Deploy the application.
7. Verify application health and authentication flows.

Live application:

[https://opsflow-virid-phi.vercel.app/](https://opsflow-virid-phi.vercel.app/)

Public registration is currently disabled on the deployed application. Workspace onboarding is controlled through invitations.

---

## Known Limitations and Future Improvements

- Public registration is currently disabled on the deployed application.
- Consumer Gmail SMTP may not consistently deliver messages to inboxes.
- Free-tier hosting can introduce cold-start delays and resource limits.
- Frontend bundle size can be improved through code splitting and lazy loading.
- The currently shown dashboard has no populated project or task records, so analytics are empty.
- Additional production browser verification and performance optimization remain useful improvements.

### Future Improvements

- Add realistic demonstration data for guided product walkthroughs.
- Improve analytics visualizations with populated datasets.
- Optimize frontend bundle size.
- Improve email deliverability with a verified domain and transactional email provider.
- Expand production monitoring and performance testing.

---

## Author

**Dharanidharan M**

B.Tech — Computer and Communication Engineering

Amrita Vishwa Vidyapeetham

- GitHub: [https://github.com/Dharani0433](https://github.com/Dharani0433)
- LinkedIn:www.linkedin.com/in/dharanidharan-m-250751459

---

**OpsFlow — Bringing teams, projects, and operations together.**
