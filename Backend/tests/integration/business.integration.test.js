import crypto from 'crypto';
import request from 'supertest';
import {
  MembershipRole,
  MembershipStatus,
  ProjectStatus,
  TaskStatus,
  Priority,
} from '@prisma/client';
import { createApp } from '../../src/app.js';
import { disconnectDatabase } from '../../src/config/database.js';
import { setupTestDatabase, disconnectTestDatabase } from './helpers/testDatabase.js';
import {
  cleanTrackedRecords,
  verifyNoUnexpectedPreExistingRecords,
  verifyAllTablesEmpty,
  trackRecord,
} from './helpers/cleanup.js';
import { generateToken, hashToken } from '../../src/utils/token.js';
import { hashPassword } from '../../src/utils/password.js';
import { SESSION_COOKIE_NAME, CSRF_COOKIE_NAME } from '../../src/middleware/auth.middleware.js';
import { createBusinessRouter } from '../../src/routes/business.routes.js';

function uniqueTag() {
  return crypto.randomBytes(4).toString('hex').toLowerCase();
}

describe('Core Business PostgreSQL Integration Tests (Projects, Tasks, AuthZ, Dashboards, Analytics)', () => {
  let prisma;
  let app;

  beforeAll(async () => {
    prisma = await setupTestDatabase();
    await verifyNoUnexpectedPreExistingRecords(prisma);

    // Inject real PostgreSQL membership lookup matching Developer B's contract
    const resolveMembershipFn = async ({ userId, organizationId }) => {
      const m = await prisma.membership.findUnique({
        where: { userId_organizationId: { userId, organizationId } },
        include: { organization: { select: { id: true, name: true, slug: true } } },
      });
      if (!m || m.status !== MembershipStatus.ACTIVE) {
        return null;
      }
      return {
        organization: m.organization,
        membership: {
          id: m.id,
          userId: m.userId,
          organizationId: m.organizationId,
          role: m.role,
          status: m.status,
        },
      };
    };

    app = createApp({
      businessRouter: createBusinessRouter({ resolveMembershipFn }),
    });
  });

  afterEach(async () => {
    await cleanTrackedRecords(prisma);
  });

  afterAll(async () => {
    app?.locals?.shutdownRateLimiters?.();
    await cleanTrackedRecords(prisma);
    await verifyAllTablesEmpty(prisma);
    await disconnectDatabase();
    await disconnectTestDatabase();
  });

  async function seedActor(orgId, role, tag) {
    const pwHash = await hashPassword(`OpsFlow-${tag}!`);
    const user = await prisma.user.create({
      data: {
        fullName: `${role} User ${tag}`,
        email: `${role.toLowerCase()}.${tag}@example.test`,
        passwordHash: pwHash,
        emailVerifiedAt: new Date(),
      },
    });
    trackRecord('users', user.id);

    const membership = await prisma.membership.create({
      data: {
        userId: user.id,
        organizationId: orgId,
        role,
        status: MembershipStatus.ACTIVE,
      },
    });
    trackRecord('memberships', membership.id);

    const sid = generateToken();
    const csrf = generateToken();
    const session = await prisma.session.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(sid),
        expiresAt: new Date(Date.now() + 86400000),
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

  test('project lifecycle, cross-tenant rejection, task workflow, anti-self-approval, comments, dashboards, and analytics', async () => {
    const tag = uniqueTag();
    const orgA = await prisma.organization.create({
      data: { name: `Org A ${tag}`, slug: `org-a-${tag}` },
    });
    const orgB = await prisma.organization.create({
      data: { name: `Org B ${tag}`, slug: `org-b-${tag}` },
    });
    trackRecord('organizations', orgA.id);
    trackRecord('organizations', orgB.id);

    const ownerA = await seedActor(orgA.id, MembershipRole.OWNER, `oa-${tag}`);
    const pmA = await seedActor(orgA.id, MembershipRole.PROJECT_MANAGER, `pma-${tag}`);
    const leadA = await seedActor(orgA.id, MembershipRole.TEAM_LEAD, `tla-${tag}`);
    const devA = await seedActor(orgA.id, MembershipRole.DEVELOPER, `da-${tag}`);
    const devUnassigned = await seedActor(orgA.id, MembershipRole.DEVELOPER, `dua-${tag}`);
    const ownerB = await seedActor(orgB.id, MembershipRole.OWNER, `ob-${tag}`);

    // 1. PM creates a project in Org A
    const createProjRes = await request(app)
      .post('/api/projects')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', pmA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', pmA.csrf)
      .send({
        name: 'Core Platform',
        code: 'core-1',
        status: ProjectStatus.ACTIVE,
        startDate: '2026-12-01T00:00:00.000Z',
        dueDate: '2026-12-30T00:00:00.000Z',
      })
      .expect(201);

    const projectId = createProjRes.body.data.id;
    trackRecord('projects', projectId);
    expect(createProjRes.body.data.code).toBe('CORE-1');

    // 2. Developer cannot list or access Org A project before being added to ProjectMembership
    const devListBefore = await request(app)
      .get('/api/projects')
      .set('Cookie', devA.cookies)
      .set('X-Organization-Id', orgA.id)
      .expect(200);
    expect(devListBefore.body.data.items).toHaveLength(0);

    await request(app)
      .get(`/api/projects/${projectId}`)
      .set('Cookie', devA.cookies)
      .set('X-Organization-Id', orgA.id)
      .expect(403);

    // 3. Cross-tenant isolation: Owner B cannot access Org A project or be assigned to it
    await request(app)
      .get(`/api/projects/${projectId}`)
      .set('Cookie', ownerB.cookies)
      .set('X-Organization-Id', orgB.id)
      .expect(404);

    await request(app)
      .get(`/api/projects/${projectId}`)
      .set('Cookie', ownerB.cookies)
      .set('X-Organization-Id', orgA.id)
      .expect(403);

    await request(app)
      .post(`/api/projects/${projectId}/members`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', pmA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', pmA.csrf)
      .send({ membershipId: ownerB.membership.id, role: MembershipRole.DEVELOPER })
      .expect(404);

    // 4. PM assigns Team Lead & Developer A to project
    await request(app)
      .post(`/api/projects/${projectId}/members`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', pmA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', pmA.csrf)
      .send({ membershipId: leadA.membership.id, role: MembershipRole.TEAM_LEAD })
      .expect(200);

    await request(app)
      .post(`/api/projects/${projectId}/members`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', pmA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', pmA.csrf)
      .send({ membershipId: devA.membership.id, role: MembershipRole.DEVELOPER })
      .expect(200);

    // 5. Task creation rejects assigning a non-project member (devUnassigned)
    await request(app)
      .post(`/api/projects/${projectId}/tasks`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', leadA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', leadA.csrf)
      .send({
        title: 'Task for non-member',
        assigneeMembershipId: devUnassigned.membership.id,
      })
      .expect(403);

    // 6. Team Lead creates Task 1 assigned to Developer A, and Task 2 assigned to Team Lead
    const pastDue = new Date(Date.now() - 86400000).toISOString();
    const task1Res = await request(app)
      .post(`/api/projects/${projectId}/tasks`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', leadA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', leadA.csrf)
      .send({
        title: 'Build schema migrations',
        priority: Priority.HIGH,
        dueDate: pastDue,
        assigneeMembershipId: devA.membership.id,
      })
      .expect(201);
    const task1Id = task1Res.body.data.id;
    trackRecord('tasks', task1Id);

    const task2Res = await request(app)
      .post(`/api/projects/${projectId}/tasks`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', pmA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', pmA.csrf)
      .send({
        title: 'Prepare release checklist',
        priority: Priority.CRITICAL,
        assigneeMembershipId: leadA.membership.id,
      })
      .expect(201);
    const task2Id = task2Res.body.data.id;
    trackRecord('tasks', task2Id);

    // 7. Invalid state transition rejected (TODO -> DONE blocked)
    await request(app)
      .post(`/api/tasks/${task1Id}/transition`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', pmA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', pmA.csrf)
      .send({ status: TaskStatus.DONE })
      .expect(409);

    // 8. Developer A moves Task 1 TODO -> IN_PROGRESS -> IN_REVIEW and comments
    await request(app)
      .post(`/api/tasks/${task1Id}/transition`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', devA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', devA.csrf)
      .send({ status: TaskStatus.IN_PROGRESS })
      .expect(200);

    await request(app)
      .post(`/api/tasks/${task1Id}/transition`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', devA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', devA.csrf)
      .send({ status: TaskStatus.IN_REVIEW, comment: 'Ready for review' })
      .expect(200);

    // Developer A cannot approve own task (403)
    await request(app)
      .post(`/api/tasks/${task1Id}/transition`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', devA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', devA.csrf)
      .send({ status: TaskStatus.DONE })
      .expect(403);

    // Team Lead approves Task 1 -> DONE
    const approvedTask1 = await request(app)
      .post(`/api/tasks/${task1Id}/transition`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', leadA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', leadA.csrf)
      .send({ status: TaskStatus.DONE })
      .expect(200);
    expect(approvedTask1.body.data.status).toBe(TaskStatus.DONE);
    expect(approvedTask1.body.data.completedAt).not.toBeNull();

    // Anti-self-approval: Team Lead moves Task 2 IN_PROGRESS -> IN_REVIEW, then tries to approve own task -> 403 SELF_APPROVAL_FORBIDDEN!
    await request(app)
      .post(`/api/tasks/${task2Id}/transition`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', leadA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', leadA.csrf)
      .send({ status: TaskStatus.IN_PROGRESS })
      .expect(200);
    await request(app)
      .post(`/api/tasks/${task2Id}/transition`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', leadA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', leadA.csrf)
      .send({ status: TaskStatus.IN_REVIEW })
      .expect(200);

    const selfApproveRes = await request(app)
      .post(`/api/tasks/${task2Id}/transition`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', leadA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', leadA.csrf)
      .send({ status: TaskStatus.DONE })
      .expect(403);
    expect(selfApproveRes.body.code).toBe('SELF_APPROVAL_FORBIDDEN');

    // Add comment & inspect Task 1 detail + real activity timeline
    await request(app)
      .post(`/api/tasks/${task1Id}/comments`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', pmA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', pmA.csrf)
      .send({ body: 'Merged cleanly.' })
      .expect(201);

    const taskDetail = await request(app)
      .get(`/api/tasks/${task1Id}`)
      .set('Cookie', devA.cookies)
      .set('X-Organization-Id', orgA.id)
      .expect(200);
    expect(taskDetail.body.data.comments).toHaveLength(2);
    expect(taskDetail.body.data.activity.length).toBeGreaterThanOrEqual(4);

    // 9. Verify real project progress calculation (1 of 2 tasks DONE = 50%)
    const projectDetail = await request(app)
      .get(`/api/projects/${projectId}`)
      .set('Cookie', ownerA.cookies)
      .set('X-Organization-Id', orgA.id)
      .expect(200);
    expect(projectDetail.body.data.progress).toEqual({
      totalTasks: 2,
      completedTasks: 1,
      overdueTasks: 0,
      progressPercent: 50,
    });

    // 10. OWNER & PM Dashboards + Analytics reflect exact DB state; Team Lead / Dev blocked from Owner/PM Dashboard
    const ownerDash = await request(app)
      .get('/api/dashboards/overview')
      .set('Cookie', ownerA.cookies)
      .set('X-Organization-Id', orgA.id)
      .expect(200);
    expect(ownerDash.body.data.role).toBe(MembershipRole.OWNER);
    expect(ownerDash.body.data.summary.totalProjects).toBe(1);
    expect(ownerDash.body.data.summary.totalTasks).toBe(2);
    expect(ownerDash.body.data.summary.completedTasks).toBe(1);
    expect(ownerDash.body.data.summary.taskCompletionRate).toBe(50);
    expect(ownerDash.body.data.summary.activeTeamMembers).toBe(5);

    const pmDash = await request(app)
      .get('/api/dashboards/overview')
      .set('Cookie', pmA.cookies)
      .set('X-Organization-Id', orgA.id)
      .expect(200);
    expect(pmDash.body.data.role).toBe(MembershipRole.PROJECT_MANAGER);
    expect(pmDash.body.data.summary.authorizedProjects).toBe(1);

    await request(app)
      .get('/api/dashboards/overview')
      .set('Cookie', leadA.cookies)
      .set('X-Organization-Id', orgA.id)
      .expect(403);

    const analyticsRes = await request(app)
      .get(`/api/analytics?projectId=${projectId}`)
      .set('Cookie', pmA.cookies)
      .set('X-Organization-Id', orgA.id)
      .expect(200);
    expect(analyticsRes.body.data.scope.totalTasks).toBe(2);
    expect(analyticsRes.body.data.projectCompletion[0].completionRate).toBe(50);

    await request(app)
      .get('/api/analytics')
      .set('Cookie', devA.cookies)
      .set('X-Organization-Id', orgA.id)
      .expect(403);

    // 11. Archive project cleanly
    const archiveRes = await request(app)
      .post(`/api/projects/${projectId}/archive`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', ownerA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', ownerA.csrf)
      .expect(200);
    expect(archiveRes.body.data.status).toBe(ProjectStatus.ARCHIVED);

    // Direct PostgreSQL anti-self-approval constraint check (chk_tasks_no_self_approval)
    await expect(
      prisma.task.update({
        where: { id: task2Id },
        data: {
          status: TaskStatus.DONE,
          approvedByMembershipId: leadA.membership.id,
          approvedAt: new Date(),
          completedAt: new Date(),
        },
      })
    ).rejects.toThrow();

    // Clean tracked child notifications/activityLogs created by DB services
    const projNotifs = await prisma.notification.findMany({ where: { organizationId: orgA.id } });
    for (const n of projNotifs) trackRecord('notifications', n.id);
    const projComments = await prisma.taskComment.findMany({ where: { organizationId: orgA.id } });
    for (const c of projComments) trackRecord('taskComments', c.id);
    const projLogs = await prisma.activityLog.findMany({ where: { organizationId: orgA.id } });
    for (const l of projLogs) trackRecord('activityLogs', l.id);
    const projMembers = await prisma.projectMembership.findMany({ where: { organizationId: orgA.id } });
    for (const m of projMembers) trackRecord('projectMemberships', m.id);
  });

  test('suspended/removed members lose access, role escalation is blocked, concurrent transitions serialize, analytics enforce project isolation, and DB rejects cross-tenant links', async () => {
    const tag = uniqueTag();
    const orgA = await prisma.organization.create({
      data: { name: `Org Alpha ${tag}`, slug: `org-alpha-${tag}` },
    });
    const orgB = await prisma.organization.create({
      data: { name: `Org Beta ${tag}`, slug: `org-beta-${tag}` },
    });
    trackRecord('organizations', orgA.id);
    trackRecord('organizations', orgB.id);

    const ownerA = await seedActor(orgA.id, MembershipRole.OWNER, `oa2-${tag}`);
    const pmA = await seedActor(orgA.id, MembershipRole.PROJECT_MANAGER, `pma2-${tag}`);
    const leadA = await seedActor(orgA.id, MembershipRole.TEAM_LEAD, `tla2-${tag}`);
    const devA = await seedActor(orgA.id, MembershipRole.DEVELOPER, `da2-${tag}`);
    const ownerB = await seedActor(orgB.id, MembershipRole.OWNER, `ob2-${tag}`);

    // Create Project 1 (with Lead A & Dev A) and Project 2 (without Lead A) in Org A
    const p1Res = await request(app)
      .post('/api/projects')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', ownerA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', ownerA.csrf)
      .send({ name: 'Alpha One', code: 'A1', status: ProjectStatus.ACTIVE })
      .expect(201);
    const p1Id = p1Res.body.data.id;
    trackRecord('projects', p1Id);

    const p2Res = await request(app)
      .post('/api/projects')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', ownerA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', ownerA.csrf)
      .send({ name: 'Alpha Secret', code: 'A2', status: ProjectStatus.ACTIVE })
      .expect(201);
    const p2Id = p2Res.body.data.id;
    trackRecord('projects', p2Id);

    // Role escalation defense: cannot assign DEVELOPER as TEAM_LEAD or PROJECT_MANAGER on Project 1
    await request(app)
      .post(`/api/projects/${p1Id}/members`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', ownerA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', ownerA.csrf)
      .send({ membershipId: devA.membership.id, role: MembershipRole.TEAM_LEAD })
      .expect(403);

    // Assign PM, Lead A, Dev A cleanly to Project 1
    for (const [mId, r] of [
      [pmA.membership.id, MembershipRole.PROJECT_MANAGER],
      [leadA.membership.id, MembershipRole.TEAM_LEAD],
      [devA.membership.id, MembershipRole.DEVELOPER],
    ]) {
      await request(app)
        .post(`/api/projects/${p1Id}/members`)
        .set('Origin', 'http://localhost:3000')
        .set('Cookie', ownerA.cookies)
        .set('X-Organization-Id', orgA.id)
        .set('X-CSRF-Token', ownerA.csrf)
        .send({ membershipId: mId, role: r })
        .expect(200);
    }

    // Create 1 task in P1 and 1 task in P2
    const t1Res = await request(app)
      .post(`/api/projects/${p1Id}/tasks`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', ownerA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', ownerA.csrf)
      .send({ title: 'P1 Task', assigneeMembershipId: devA.membership.id })
      .expect(201);
    const t1Id = t1Res.body.data.id;
    trackRecord('tasks', t1Id);

    const t2Res = await request(app)
      .post(`/api/projects/${p2Id}/tasks`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', ownerA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', ownerA.csrf)
      .send({ title: 'P2 Secret Task' })
      .expect(201);
    trackRecord('tasks', t2Res.body.data.id);

    // Analytics isolation: Lead A sees ONLY P1 (1 project, 1 task) and gets 403 on P2
    const leadAnalytics = await request(app)
      .get('/api/analytics')
      .set('Cookie', leadA.cookies)
      .set('X-Organization-Id', orgA.id)
      .expect(200);
    expect(leadAnalytics.body.data.scope.authorizedProjectCount).toBe(1);
    expect(leadAnalytics.body.data.scope.totalTasks).toBe(1);

    await request(app)
      .get(`/api/analytics?projectId=${p2Id}`)
      .set('Cookie', leadA.cookies)
      .set('X-Organization-Id', orgA.id)
      .expect(403);

    // Concurrent task transition serialization:
    // 1) Race IN_PROGRESS -> TODO vs IN_PROGRESS -> IN_REVIEW
    await request(app)
      .post(`/api/tasks/${t1Id}/transition`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', devA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', devA.csrf)
      .send({ status: TaskStatus.IN_PROGRESS })
      .expect(200);

    const [raceToTodo, raceToReview] = await Promise.all([
      request(app)
        .post(`/api/tasks/${t1Id}/transition`)
        .set('Origin', 'http://localhost:3000')
        .set('Cookie', leadA.cookies)
        .set('X-Organization-Id', orgA.id)
        .set('X-CSRF-Token', leadA.csrf)
        .send({ status: TaskStatus.TODO }),
      request(app)
        .post(`/api/tasks/${t1Id}/transition`)
        .set('Origin', 'http://localhost:3000')
        .set('Cookie', devA.cookies)
        .set('X-Organization-Id', orgA.id)
        .set('X-CSRF-Token', devA.csrf)
        .send({ status: TaskStatus.IN_REVIEW }),
    ]);
    expect([raceToTodo.status, raceToReview.status].sort()).toEqual([200, 409]);

    // Move cleanly to IN_REVIEW if TODO won first, then race two IN_REVIEW -> DONE approvals
    if (raceToTodo.status === 200) {
      await request(app)
        .post(`/api/tasks/${t1Id}/transition`)
        .set('Origin', 'http://localhost:3000')
        .set('Cookie', devA.cookies)
        .set('X-Organization-Id', orgA.id)
        .set('X-CSRF-Token', devA.csrf)
        .send({ status: TaskStatus.IN_PROGRESS })
        .expect(200);
      await request(app)
        .post(`/api/tasks/${t1Id}/transition`)
        .set('Origin', 'http://localhost:3000')
        .set('Cookie', devA.cookies)
        .set('X-Organization-Id', orgA.id)
        .set('X-CSRF-Token', devA.csrf)
        .send({ status: TaskStatus.IN_REVIEW })
        .expect(200);
    }

    const [raceApprove1, raceApprove2] = await Promise.all([
      request(app)
        .post(`/api/tasks/${t1Id}/transition`)
        .set('Origin', 'http://localhost:3000')
        .set('Cookie', pmA.cookies)
        .set('X-Organization-Id', orgA.id)
        .set('X-CSRF-Token', pmA.csrf)
        .send({ status: TaskStatus.DONE }),
      request(app)
        .post(`/api/tasks/${t1Id}/transition`)
        .set('Origin', 'http://localhost:3000')
        .set('Cookie', ownerA.cookies)
        .set('X-Organization-Id', orgA.id)
        .set('X-CSRF-Token', ownerA.csrf)
        .send({ status: TaskStatus.DONE }),
    ]);
    expect([raceApprove1.status, raceApprove2.status].sort()).toEqual([200, 409]);

    // Removed project member loses immediate access to project & its tasks
    await request(app)
      .delete(`/api/projects/${p1Id}/members/${devA.membership.id}`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', ownerA.cookies)
      .set('X-Organization-Id', orgA.id)
      .set('X-CSRF-Token', ownerA.csrf)
      .expect(200);

    await request(app)
      .get(`/api/projects/${p1Id}`)
      .set('Cookie', devA.cookies)
      .set('X-Organization-Id', orgA.id)
      .expect(403);
    await request(app)
      .get(`/api/tasks/${t1Id}`)
      .set('Cookie', devA.cookies)
      .set('X-Organization-Id', orgA.id)
      .expect(403);

    // Suspended org membership immediately fails workspace access across all endpoints
    await prisma.membership.update({
      where: { id: pmA.membership.id },
      data: { status: MembershipStatus.SUSPENDED },
    });
    await request(app)
      .get('/api/projects')
      .set('Cookie', pmA.cookies)
      .set('X-Organization-Id', orgA.id)
      .expect(403);

    // PostgreSQL composite FK rejects inserting cross-tenant ProjectMembership & cross-tenant Task assignee
    await expect(
      prisma.projectMembership.create({
        data: {
          organizationId: orgA.id,
          projectId: p1Id,
          membershipId: ownerB.membership.id,
          role: MembershipRole.DEVELOPER,
        },
      })
    ).rejects.toThrow();

    await expect(
      prisma.task.create({
        data: {
          organizationId: orgA.id,
          projectId: p1Id,
          title: 'Cross tenant task',
          createdByMembershipId: ownerA.membership.id,
          assigneeMembershipId: ownerB.membership.id,
        },
      })
    ).rejects.toThrow();

    // Transaction rollback check: failure inside task+comment tx leaves zero partial task
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.task.create({
          data: {
            organizationId: orgA.id,
            projectId: p2Id,
            title: 'Should Rollback',
            createdByMembershipId: ownerA.membership.id,
          },
        });
        throw new Error('Simulated failure during audit log write');
      })
    ).rejects.toThrow('Simulated failure during audit log write');

    expect(
      await prisma.task.count({ where: { organizationId: orgA.id, title: 'Should Rollback' } })
    ).toBe(0);

    // Clean tracked child rows created during test
    for (const n of await prisma.notification.findMany({ where: { organizationId: orgA.id } })) {
      trackRecord('notifications', n.id);
    }
    for (const c of await prisma.taskComment.findMany({ where: { organizationId: orgA.id } })) {
      trackRecord('taskComments', c.id);
    }
    for (const l of await prisma.activityLog.findMany({ where: { organizationId: orgA.id } })) {
      trackRecord('activityLogs', l.id);
    }
    for (const m of await prisma.projectMembership.findMany({ where: { organizationId: orgA.id } })) {
      trackRecord('projectMemberships', m.id);
    }
  });
});
