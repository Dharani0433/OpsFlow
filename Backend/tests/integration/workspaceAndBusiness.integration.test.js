import request from 'supertest';
import { MembershipRole, MembershipStatus, ProjectStatus } from '@prisma/client';
import { setupTestDatabase, disconnectTestDatabase } from './helpers/testDatabase.js';
import {
  cleanTrackedRecords,
  verifyNoUnexpectedPreExistingRecords,
  verifyAllTablesEmpty,
  trackRecord,
} from './helpers/cleanup.js';
import {
  createOrganizationFixture,
  createUserFixture,
  createMembershipFixture,
} from './helpers/fixtures.js';
import { createApp } from '../../src/app.js';
import { generateToken, hashToken } from '../../src/utils/token.js';
import { SESSION_COOKIE_NAME, CSRF_COOKIE_NAME } from '../../src/middleware/auth.middleware.js';
import { resolveWorkspaceMembership } from '../../src/services/workspace.service.js';
import { setWorkspaceMembershipResolver } from '../../src/contracts/workspaceAuth.contract.js';

const TRUSTED_ORIGIN = 'http://localhost:3000';

describe('Workspace Authorization, Team, Issues, Incidents, Notifications & Role Dashboards (Protected PG Integration)', () => {
  let prisma;
  let app;
  const createdOrgIds = new Set();
  const createdUserIds = new Set();

  async function seedActor(organizationId, role, label, status = MembershipStatus.ACTIVE) {
    const user = await createUserFixture(prisma, {
      fullName: `Actor ${label}`,
      emailVerifiedAt: new Date(),
    });
    createdUserIds.add(user.id);

    const membership = await createMembershipFixture(prisma, {
      organizationId,
      userId: user.id,
      role,
      status,
    });

    const sid = generateToken();
    const csrf = generateToken();
    const session = await prisma.session.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(sid),
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    trackRecord('sessions', session.id);

    return {
      user,
      membership,
      cookies: [`${SESSION_COOKIE_NAME}=${sid}; ${CSRF_COOKIE_NAME}=${csrf}`],
      csrf,
    };
  }

  async function trackAllRecords() {
    if (createdOrgIds.size > 0) {
      const oids = Array.from(createdOrgIds);
      const [logs, notifs, incidents, issues, comments, tasks, pms, projects, invs, mems] =
        await Promise.all([
          prisma.activityLog.findMany({ where: { organizationId: { in: oids } }, select: { id: true } }),
          prisma.notification.findMany({ where: { organizationId: { in: oids } }, select: { id: true } }),
          prisma.incident.findMany({ where: { organizationId: { in: oids } }, select: { id: true } }),
          prisma.issue.findMany({ where: { organizationId: { in: oids } }, select: { id: true } }),
          prisma.taskComment.findMany({ where: { organizationId: { in: oids } }, select: { id: true } }),
          prisma.task.findMany({ where: { organizationId: { in: oids } }, select: { id: true } }),
          prisma.projectMembership.findMany({
            where: { organizationId: { in: oids } },
            select: { id: true },
          }),
          prisma.project.findMany({ where: { organizationId: { in: oids } }, select: { id: true } }),
          prisma.invitation.findMany({ where: { organizationId: { in: oids } }, select: { id: true } }),
          prisma.membership.findMany({ where: { organizationId: { in: oids } }, select: { id: true } }),
        ]);
      for (const r of logs) trackRecord('activityLogs', r.id);
      for (const r of notifs) trackRecord('notifications', r.id);
      for (const r of incidents) trackRecord('incidents', r.id);
      for (const r of issues) trackRecord('issues', r.id);
      for (const r of comments) trackRecord('taskComments', r.id);
      for (const r of tasks) trackRecord('tasks', r.id);
      for (const r of pms) trackRecord('projectMemberships', r.id);
      for (const r of projects) trackRecord('projects', r.id);
      for (const r of invs) trackRecord('invitations', r.id);
      for (const r of mems) trackRecord('memberships', r.id);
    }

    if (createdUserIds.size > 0) {
      const uids = Array.from(createdUserIds);
      const [tokens, sessions] = await Promise.all([
        prisma.authToken.findMany({ where: { userId: { in: uids } }, select: { id: true } }),
        prisma.session.findMany({ where: { userId: { in: uids } }, select: { id: true } }),
      ]);
      for (const r of tokens) trackRecord('authTokens', r.id);
      for (const r of sessions) trackRecord('sessions', r.id);
    }
  }

  beforeAll(async () => {
    prisma = await setupTestDatabase();
    await verifyNoUnexpectedPreExistingRecords(prisma);
    setWorkspaceMembershipResolver(resolveWorkspaceMembership);
    app = createApp();
  });

  afterEach(async () => {
    await trackAllRecords();
    await cleanTrackedRecords(prisma);
    createdOrgIds.clear();
    createdUserIds.clear();
  });

  afterAll(async () => {
    app?.locals?.shutdownRateLimiters?.();
    await trackAllRecords();
    await cleanTrackedRecords(prisma);
    await verifyAllTablesEmpty(prisma);
    await disconnectTestDatabase();
  });

  test('full real-DB flow: workspace selection/authz, team management, issues, incidents, recipient-isolated notifications, and TEAM_LEAD/DEVELOPER dashboards', async () => {
    const orgA = await createOrganizationFixture(prisma);
    const orgB = await createOrganizationFixture(prisma);
    createdOrgIds.add(orgA.id);
    createdOrgIds.add(orgB.id);

    const ownerA = await seedActor(orgA.id, MembershipRole.OWNER, 'OwnerA');
    const pmA = await seedActor(orgA.id, MembershipRole.PROJECT_MANAGER, 'PMA');
    const leadA = await seedActor(orgA.id, MembershipRole.TEAM_LEAD, 'LeadA');
    const devA = await seedActor(orgA.id, MembershipRole.DEVELOPER, 'DevA');
    const suspendedA = await seedActor(
      orgA.id,
      MembershipRole.DEVELOPER,
      'SuspendedA',
      MembershipStatus.SUSPENDED
    );
    const outsiderB = await seedActor(orgB.id, MembershipRole.OWNER, 'OwnerB');

    // 1. Workspace discovery & selection with real resolveWorkspaceMembership
    const listWorkspaces = await request(app).get('/api/workspaces').set('Cookie', leadA.cookies);
    expect(listWorkspaces.status).toBe(200);
    expect(listWorkspaces.body.data.workspaces).toHaveLength(1);
    expect(listWorkspaces.body.data.workspaces[0].membership.role).toBe('TEAM_LEAD');

    const selectOk = await request(app)
      .post('/api/workspaces/select')
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', leadA.cookies)
      .set('X-CSRF-Token', leadA.csrf)
      .send({ organizationId: orgA.id });
    expect(selectOk.status).toBe(200);
    expect(selectOk.body.data.organization.id).toBe(orgA.id);

    // Suspended member & non-member rejected 403
    const suspendedCheck = await request(app)
      .get('/api/workspaces/current')
      .set('Cookie', suspendedA.cookies)
      .set('X-Organization-Id', orgA.id);
    expect(suspendedCheck.status).toBe(403);

    const crossTenantCheck = await request(app)
      .get('/api/workspaces/current')
      .set('Cookie', outsiderB.cookies)
      .set('X-Organization-Id', orgA.id);
    expect(crossTenantCheck.status).toBe(403);

    // 2. Create project in Org A + assign PM, Lead, Dev
    const projRes = await request(app)
      .post('/api/projects')
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', pmA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', pmA.csrf)
      .send({
        name: 'Auth Modernization',
        code: `AUTH${Date.now().toString().slice(-4)}`,
        status: ProjectStatus.ACTIVE,
      });
    expect(projRes.status).toBe(201);
    const projectId = projRes.body.data.id;

    for (const actor of [leadA, devA]) {
      const assignRes = await request(app)
        .post(`/api/projects/${projectId}/members`)
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', pmA.cookies)
        .set('X-Organization-Id', orgA.id)
        .set('X-CSRF-Token', pmA.csrf)
        .send({ membershipId: actor.membership.id, role: actor.membership.role });
      expect(assignRes.status).toBe(200);
    }

    // Create task assigned to DevA
    const taskRes = await request(app)
      .post(`/api/projects/${projectId}/tasks`)
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', leadA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', leadA.csrf)
      .send({
        title: 'Verify PostgreSQL tenant boundaries',
        priority: 'HIGH',
        assigneeMembershipId: devA.membership.id,
      });
    expect(taskRes.status).toBe(201);

    // 3. Team Management: Owner lists team, promotes DevA? Wait keep DevA as DEVELOPER for dashboard test, promote/un-promote suspendedA or verify PM restriction!
    const teamList = await request(app)
      .get('/api/team/members')
      .set('Cookie', ownerA.cookies)
      .set('X-Organization-Id', orgA.id);
    expect(teamList.status).toBe(200);
    expect(teamList.body.data.items.length).toBeGreaterThanOrEqual(4);

    // PM cannot modify another PM/OWNER
    const pmPromoteFail = await request(app)
      .patch(`/api/team/members/${ownerA.membership.id}`)
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', pmA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', pmA.csrf)
      .send({ role: 'DEVELOPER' });
    expect(pmPromoteFail.status).toBe(403);

    // 4. Issues: DevA cannot assign to LeadA (403), logs unassigned issue, LeadA assigns to DevA
    const devAssignFail = await request(app)
      .post('/api/issues')
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', devA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', devA.csrf)
      .send({
        title: 'Session cookie edge case on mobile Safari',
        projectId,
        priority: 'HIGH',
        assigneeMembershipId: leadA.membership.id,
      });
    expect(devAssignFail.status).toBe(403);

    const issueRes = await request(app)
      .post('/api/issues')
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', devA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', devA.csrf)
      .send({
        title: 'Session cookie edge case on mobile Safari',
        projectId,
        priority: 'HIGH',
      });
    expect(issueRes.status).toBe(201);
    const issueId = issueRes.body.data.id;

    const issueAssignRes = await request(app)
      .patch(`/api/issues/${issueId}`)
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', leadA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', leadA.csrf)
      .send({
        assigneeMembershipId: devA.membership.id,
      });
    expect(issueAssignRes.status).toBe(200);

    // Cross-tenant access blocked
    const issueCrossTenant = await request(app)
      .get(`/api/issues/${issueId}`)
      .set('Cookie', outsiderB.cookies)
      .set('X-Organization-Id', orgB.id);
    expect(issueCrossTenant.status).toBe(404);

    // 5. Incidents: LeadA declares incident with commander DevA and transitions to INVESTIGATING
    const incidentRes = await request(app)
      .post('/api/incidents')
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', leadA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', leadA.csrf)
      .send({
        title: 'Elevated Auth Latency Spike',
        projectId,
        priority: 'CRITICAL',
        commanderMembershipId: devA.membership.id,
      });
    expect(incidentRes.status).toBe(201);
    const incidentId = incidentRes.body.data.id;

    const incPatch = await request(app)
      .patch(`/api/incidents/${incidentId}`)
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', leadA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', leadA.csrf)
      .send({ status: 'INVESTIGATING' });
    expect(incPatch.status).toBe(200);
    expect(incPatch.body.data.status).toBe('INVESTIGATING');

    // 6. Persisted Notifications & Recipient Isolation
    const devNotifs = await request(app)
      .get('/api/notifications')
      .set('Cookie', devA.cookies)
      .set('X-Organization-Id', orgA.id);
    expect(devNotifs.status).toBe(200);
    expect(devNotifs.body.data.unreadCount).toBeGreaterThanOrEqual(2);
    const devNotifId = devNotifs.body.data.items[0].id;

    // LeadA cannot mark DevA's notification read
    const foreignMarkRead = await request(app)
      .post(`/api/notifications/${devNotifId}/read`)
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', leadA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', leadA.csrf);
    expect(foreignMarkRead.status).toBe(404);

    const devMarkRead = await request(app)
      .post(`/api/notifications/${devNotifId}/read`)
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', devA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', devA.csrf);
    expect(devMarkRead.status).toBe(200);
    expect(devMarkRead.body.data.readAt).toBeTruthy();

    // 7. TEAM_LEAD & DEVELOPER Role Dashboards (real PostgreSQL aggregation + role isolation)
    const tlDash = await request(app)
      .get('/api/dashboards/team-lead')
      .set('Cookie', leadA.cookies)
      .set('X-Organization-Id', orgA.id);
    expect(tlDash.status).toBe(200);
    expect(tlDash.body.data.role).toBe('TEAM_LEAD');
    expect(tlDash.body.data.summary.assignedProjects).toBe(1);
    expect(tlDash.body.data.summary.totalTasks).toBe(1);
    expect(tlDash.body.data.summary.openIssues).toBe(1);
    expect(tlDash.body.data.summary.activeIncidents).toBe(1);

    // Wrong role blocked
    const devOnTlDash = await request(app)
      .get('/api/dashboards/team-lead')
      .set('Cookie', devA.cookies)
      .set('X-Organization-Id', orgA.id);
    expect(devOnTlDash.status).toBe(403);

    const devDash = await request(app)
      .get('/api/dashboards/developer')
      .set('Cookie', devA.cookies)
      .set('X-Organization-Id', orgA.id);
    expect(devDash.status).toBe(200);
    expect(devDash.body.data.role).toBe('DEVELOPER');
    expect(devDash.body.data.summary.assignedProjects).toBe(1);
    expect(devDash.body.data.summary.assignedTasksCount).toBe(1);
    expect(devDash.body.data.summary.unreadNotifications).toBeGreaterThanOrEqual(1);

    // 8. Removing DevA from project immediately revokes access from listIssues, listIncidents, and developer dashboard (H1/H2 regression check)
    const removeProjMem = await request(app)
      .delete(`/api/projects/${projectId}/members/${devA.membership.id}`)
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', pmA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', pmA.csrf);
    expect(removeProjMem.status).toBe(200);

    const issuesAfterRemoval = await request(app)
      .get('/api/issues')
      .set('Cookie', devA.cookies)
      .set('X-Organization-Id', orgA.id);
    expect(issuesAfterRemoval.status).toBe(200);
    expect(issuesAfterRemoval.body.data.items).toHaveLength(0);

    const incidentsAfterRemoval = await request(app)
      .get('/api/incidents')
      .set('Cookie', devA.cookies)
      .set('X-Organization-Id', orgA.id);
    expect(incidentsAfterRemoval.status).toBe(200);
    expect(incidentsAfterRemoval.body.data.items).toHaveLength(0);

    const devDashAfterRemoval = await request(app)
      .get('/api/dashboards/developer')
      .set('Cookie', devA.cookies)
      .set('X-Organization-Id', orgA.id);
    expect(devDashAfterRemoval.status).toBe(200);
    expect(devDashAfterRemoval.body.data.summary.assignedProjects).toBe(0);
    expect(devDashAfterRemoval.body.data.summary.assignedTasksCount).toBe(0);
    expect(devDashAfterRemoval.body.data.assignedIssues).toHaveLength(0);

    // 9. Incident RESOLVED timestamp preserved on non-status edit (M4 regression check)
    const resolveInc = await request(app)
      .patch(`/api/incidents/${incidentId}`)
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', leadA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', leadA.csrf)
      .send({ status: 'RESOLVED' });
    expect(resolveInc.status).toBe(200);
    const resolvedAtTs = resolveInc.body.data.resolvedAt;
    expect(resolvedAtTs).toBeTruthy();

    const editResolvedTitle = await request(app)
      .patch(`/api/incidents/${incidentId}`)
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', leadA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', leadA.csrf)
      .send({ title: 'Elevated Auth Latency Spike (Postmortem)' });
    expect(editResolvedTitle.status).toBe(200);
    expect(editResolvedTitle.body.data.resolvedAt).toBe(resolvedAtTs);

    // 10. Archiving project blocks issue & incident mutations with 409 (M1 regression check)
    const archiveProj = await request(app)
      .post(`/api/projects/${projectId}/archive`)
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', pmA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', pmA.csrf);
    expect(archiveProj.status).toBe(200);

    const mutateArchivedIssue = await request(app)
      .patch(`/api/issues/${issueId}`)
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', ownerA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', ownerA.csrf)
      .send({ status: 'RESOLVED' });
    expect(mutateArchivedIssue.status).toBe(409);

    // 11. Suspending DevA via Team Management immediately blocks workspace requests with 403
    const suspendDev = await request(app)
      .patch(`/api/team/members/${devA.membership.id}`)
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', ownerA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', ownerA.csrf)
      .send({ status: 'SUSPENDED' });
    expect(suspendDev.status).toBe(200);
    expect(suspendDev.body.data.status).toBe('SUSPENDED');

    const devBlockedAfterSuspend = await request(app)
      .get('/api/notifications')
      .set('Cookie', devA.cookies)
      .set('X-Organization-Id', orgA.id);
    expect(devBlockedAfterSuspend.status).toBe(403);
  });
});
