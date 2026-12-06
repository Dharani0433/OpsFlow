import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  ActivityEntityType,
  IncidentStatus,
  IssueStatus,
  MembershipRole,
  MembershipStatus,
  NotificationType,
  Priority,
  PrismaClient,
  ProjectStatus,
  TaskStatus,
} from '@prisma/client';
import { hashPassword, verifyPassword } from './utils/password.js';

export const DEMO_CONFIRM_FLAG = '--confirm';
export const DEMO_CONFIRM_ENV = 'OPSFLOW_CONFIRM_DEMO_SEED';
export const DEMO_ROTATE_PASSWORDS_FLAG = '--rotate-passwords';
export const DEMO_ROTATE_PASSWORDS_ENV = 'OPSFLOW_ROTATE_DEMO_PASSWORDS';
export const DEMO_PASSWORD_ENV = 'OPSFLOW_DEMO_PASSWORD';

const FORBIDDEN_DATABASES = new Set(['opsflow_test', 'opsflow_shadow', 'postgres', 'template0', 'template1']);
const FORBIDDEN_USERS = new Set(['opsflow_test_app']);

export const DEMO_IDS = Object.freeze({
  orgs: {
    northstar: '11111111-1111-4111-8111-111111111101',
    veridian: '11111111-1111-4111-8111-111111111102',
  },
  users: {
    olivia: '22222222-2222-4222-8222-222222222201',
    marcus: '22222222-2222-4222-8222-222222222202',
    elena: '22222222-2222-4222-8222-222222222203',
    devon: '22222222-2222-4222-8222-222222222204',
    priya: '22222222-2222-4222-8222-222222222205',
    sam: '22222222-2222-4222-8222-222222222206',
  },
  memberships: {
    nsOlivia: '33333333-3333-4333-8333-333333333301',
    nsMarcus: '33333333-3333-4333-8333-333333333302',
    nsElena: '33333333-3333-4333-8333-333333333303',
    nsDevon: '33333333-3333-4333-8333-333333333304',
    nsPriya: '33333333-3333-4333-8333-333333333305',
    vrOlivia: '33333333-3333-4333-8333-333333333306',
    vrMarcus: '33333333-3333-4333-8333-333333333307',
    vrSam: '33333333-3333-4333-8333-333333333308',
  },
  projects: {
    nsCore: '44444444-4444-4444-8444-444444444401',
    nsOps: '44444444-4444-4444-8444-444444444402',
    vrSec: '44444444-4444-4444-8444-444444444403',
  },
  projectMemberships: {
    nsCoreMarcus: '55555555-5555-4555-8555-555555555501',
    nsCoreElena: '55555555-5555-4555-8555-555555555502',
    nsCoreDevon: '55555555-5555-4555-8555-555555555503',
    nsCorePriya: '55555555-5555-4555-8555-555555555504',
    nsOpsMarcus: '55555555-5555-4555-8555-555555555505',
    nsOpsElena: '55555555-5555-4555-8555-555555555506',
    vrSecMarcus: '55555555-5555-4555-8555-555555555507',
    vrSecSam: '55555555-5555-4555-8555-555555555508',
  },
  tasks: {
    nsDone: '66666666-6666-4666-8666-666666666601',
    nsReview: '66666666-6666-4666-8666-666666666602',
    nsOverdue: '66666666-6666-4666-8666-666666666603',
    nsTodo: '66666666-6666-4666-8666-666666666604',
    nsOpsTodo: '66666666-6666-4666-8666-666666666605',
    vrInProgress: '66666666-6666-4666-8666-666666666606',
  },
  comments: {
    c1: '77777777-7777-4777-8777-777777777701',
    c2: '77777777-7777-4777-8777-777777777702',
    c3: '77777777-7777-4777-8777-777777777703',
  },
  issues: {
    i1: '88888888-8888-4888-8888-888888888801',
    i2: '88888888-8888-4888-8888-888888888802',
    i3: '88888888-8888-4888-8888-888888888803',
  },
  incidents: {
    inc1: '99999999-9999-4999-8999-999999999901',
    inc2: '99999999-9999-4999-8999-999999999902',
  },
  notifications: {
    n1: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
    n2: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa02',
    n3: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa03',
    n4: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa04',
  },
  activityLogs: {
    a1: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01',
    a2: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02',
    a3: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb03',
    a4: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb04',
    a5: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb05',
  },
});

export const DEMO_USERS = Object.freeze([
  {
    id: DEMO_IDS.users.olivia,
    fullName: 'Olivia Carter',
    email: 'olivia.owner@demo.opsflow.local',
    rolesSummary: 'OWNER (Northstar & Veridian)',
  },
  {
    id: DEMO_IDS.users.marcus,
    fullName: 'Marcus Vance',
    email: 'marcus.pm@demo.opsflow.local',
    rolesSummary: 'PROJECT_MANAGER (Northstar & Veridian)',
  },
  {
    id: DEMO_IDS.users.elena,
    fullName: 'Elena Rostova',
    email: 'elena.lead@demo.opsflow.local',
    rolesSummary: 'TEAM_LEAD (Northstar)',
  },
  {
    id: DEMO_IDS.users.devon,
    fullName: 'Devon Patel',
    email: 'devon.dev@demo.opsflow.local',
    rolesSummary: 'DEVELOPER (Northstar)',
  },
  {
    id: DEMO_IDS.users.priya,
    fullName: 'Priya Nair',
    email: 'priya.dev@demo.opsflow.local',
    rolesSummary: 'DEVELOPER (Northstar)',
  },
  {
    id: DEMO_IDS.users.sam,
    fullName: 'Sam Rivera',
    email: 'sam.veridian@demo.opsflow.local',
    rolesSummary: 'DEVELOPER (Veridian only)',
  },
]);

/**
 * Validates that demonstration seeding was explicitly invoked in local development,
 * targets only a safe local development database, and receives an explicit password
 * via `OPSFLOW_DEMO_PASSWORD` (never hardcoded).
 */
export function validateDemoSeedEnvironment({
  argv = process.argv.slice(2),
  env = process.env,
} = {}) {
  const hasConfirmFlag = argv.includes(DEMO_CONFIRM_FLAG);
  const hasConfirmEnv = String(env[DEMO_CONFIRM_ENV] || '').trim().toLowerCase() === 'true';

  if (!hasConfirmFlag && !hasConfirmEnv) {
    throw new Error(
      `Explicit confirmation required. Run with "${DEMO_CONFIRM_FLAG}" or set ${DEMO_CONFIRM_ENV}=true.`
    );
  }

  const nodeEnv = env.NODE_ENV;
  if (nodeEnv !== 'development') {
    throw new Error(
      `Safety Abort: Demonstration seeding is restricted to NODE_ENV="development". Received: "${nodeEnv || 'undefined'}".`
    );
  }

  const rawDatabaseUrl = env.DATABASE_URL;
  if (typeof rawDatabaseUrl !== 'string' || rawDatabaseUrl.trim().length === 0) {
    throw new Error('Safety Abort: DATABASE_URL must be configured in development before running demo seed.');
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(rawDatabaseUrl);
  } catch {
    throw new Error('Safety Abort: DATABASE_URL is not a valid URL.');
  }

  if (parsedUrl.protocol !== 'postgresql:' && parsedUrl.protocol !== 'postgres:') {
    throw new Error(`Safety Abort: Invalid DATABASE_URL protocol "${parsedUrl.protocol}".`);
  }

  const hostname = parsedUrl.hostname.toLowerCase();
  if (hostname !== 'localhost' && hostname !== '127.0.0.1') {
    throw new Error(
      `Safety Abort: Demonstration seeding is restricted to localhost PostgreSQL instances. Received host: "${hostname}".`
    );
  }

  const dbName = parsedUrl.pathname.replace(/^\//, '').toLowerCase();
  const dbUser = decodeURIComponent(parsedUrl.username || '').toLowerCase();

  if (
    !dbName ||
    FORBIDDEN_DATABASES.has(dbName) ||
    /test|shadow|prod|staging/i.test(dbName)
  ) {
    throw new Error(
      `Safety Abort: Refusing to seed forbidden or protected database "${dbName || 'empty'}". Expected "opsflow_dev".`
    );
  }

  if (FORBIDDEN_USERS.has(dbUser) || /test/i.test(dbUser)) {
    throw new Error(`Safety Abort: Refusing to seed using protected test role "${dbUser}".`);
  }

  const demoPassword = env[DEMO_PASSWORD_ENV];
  if (typeof demoPassword !== 'string' || demoPassword.length < 8 || demoPassword.length > 128) {
    throw new Error(
      `Configuration Required: Supply a local demonstration password via ${DEMO_PASSWORD_ENV} (8-128 characters). Do not commit real passwords.`
    );
  }

  const rotatePasswords =
    argv.includes(DEMO_ROTATE_PASSWORDS_FLAG) ||
    String(env[DEMO_ROTATE_PASSWORDS_ENV] || '').trim().toLowerCase() === 'true';

  return {
    nodeEnv,
    databaseUrl: rawDatabaseUrl.trim(),
    databaseName: dbName,
    databaseUser: dbUser,
    hostname,
    demoPassword,
    rotatePasswords,
  };
}

/**
 * Verifies the live PostgreSQL connection identity before any write occurs.
 */
export async function verifyLiveDevelopmentDatabase(connectionString, ClientClass = pg.Client) {
  const client = new ClientClass({ connectionString });
  try {
    await client.connect();
    const res = await client.query('SELECT current_database() AS db, current_user AS usr;');
    const row = res.rows[0] || {};
    const db = String(row.db || '').toLowerCase();
    const usr = String(row.usr || '').toLowerCase();

    if (!db || FORBIDDEN_DATABASES.has(db) || /test|shadow|prod|staging/i.test(db)) {
      throw new Error(`CRITICAL SAFETY ABORT: Live database "${row.db}" is protected and cannot be demo-seeded.`);
    }
    if (FORBIDDEN_USERS.has(usr) || /test/i.test(usr)) {
      throw new Error(`CRITICAL SAFETY ABORT: Live database user "${row.usr}" is a protected test role.`);
    }
    return { database: row.db, user: row.usr };
  } finally {
    await client.end().catch(() => {});
  }
}

async function ensureStableRecord(modelDelegate, { expectedId, conflictWhere, label, data }) {
  const existing = await modelDelegate.findFirst({
    where: {
      OR: [{ id: expectedId }, ...(conflictWhere ? [conflictWhere] : [])],
    },
  });

  if (existing) {
    if (existing.id !== expectedId) {
      throw new Error(
        `Safety Abort: Refusing to overwrite or adopt existing unrelated ${label} (id="${existing.id}").`
      );
    }
    return { record: existing, created: false };
  }

  const created = await modelDelegate.create({ data });
  return { record: created, created: true };
}

/**
 * Repeatable, non-destructive seed transaction keyed strictly by stable deterministic UUIDs.
 * Rejects natural-key collisions against unrelated non-demo rows, preserves existing records,
 * and rotates demo account passwords only when `rotatePasswords: true` is explicitly passed.
 */
export async function seedDemoDataset(
  prisma,
  { demoPassword, rotatePasswords = false, now = new Date() }
) {
  const verifiedAt = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const twoDaysAgo = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const nextWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const nextMonth = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  const passwordHashes = new Map();
  for (const user of DEMO_USERS) {
    passwordHashes.set(user.id, await hashPassword(demoPassword));
  }

  return prisma.$transaction(async (tx) => {
    const counts = {
      organizations: { created: 0, existing: 0 },
      users: { created: 0, existing: 0 },
      memberships: { created: 0, existing: 0 },
      projects: { created: 0, existing: 0 },
      projectMemberships: { created: 0, existing: 0 },
      tasks: { created: 0, existing: 0 },
      taskComments: { created: 0, existing: 0 },
      issues: { created: 0, existing: 0 },
      incidents: { created: 0, existing: 0 },
      notifications: { created: 0, existing: 0 },
      activityLogs: { created: 0, existing: 0 },
    };

    const passwordStatus = {
      initialized: 0,
      rotated: 0,
      keptMatching: 0,
      keptDifferent: 0,
    };

    const northstarRes = await ensureStableRecord(tx.organization, {
      expectedId: DEMO_IDS.orgs.northstar,
      conflictWhere: { slug: 'northstar-logistics' },
      label: 'organization "northstar-logistics"',
      data: {
        id: DEMO_IDS.orgs.northstar,
        name: 'Northstar Logistics',
        slug: 'northstar-logistics',
      },
    });
    counts.organizations[northstarRes.created ? 'created' : 'existing'] += 1;
    const northstar = northstarRes.record;

    const veridianRes = await ensureStableRecord(tx.organization, {
      expectedId: DEMO_IDS.orgs.veridian,
      conflictWhere: { slug: 'veridian-cloud-ops' },
      label: 'organization "veridian-cloud-ops"',
      data: {
        id: DEMO_IDS.orgs.veridian,
        name: 'Veridian Cloud Ops',
        slug: 'veridian-cloud-ops',
      },
    });
    counts.organizations[veridianRes.created ? 'created' : 'existing'] += 1;
    const veridian = veridianRes.record;

    const userMap = {};
    for (const demoUser of DEMO_USERS) {
      const existingUser = await tx.user.findFirst({
        where: {
          OR: [{ id: demoUser.id }, { email: demoUser.email }],
        },
        select: {
          id: true,
          fullName: true,
          email: true,
          passwordHash: true,
          emailVerifiedAt: true,
        },
      });

      if (existingUser) {
        if (existingUser.id !== demoUser.id) {
          throw new Error(
            `Safety Abort: Refusing to adopt existing non-demo user account "${demoUser.email}" (id="${existingUser.id}").`
          );
        }

        counts.users.existing += 1;
        if (rotatePasswords) {
          const updatedUser = await tx.user.update({
            where: { id: demoUser.id },
            data: { passwordHash: passwordHashes.get(demoUser.id) },
            select: {
              id: true,
              fullName: true,
              email: true,
              emailVerifiedAt: true,
            },
          });
          await tx.session.updateMany({
            where: { userId: demoUser.id, revokedAt: null },
            data: { revokedAt: now },
          });
          passwordStatus.rotated += 1;
          userMap[demoUser.email] = updatedUser;
        } else {
          let matches = false;
          try {
            matches = await verifyPassword(existingUser.passwordHash, demoPassword);
          } catch {
            matches = false;
          }
          if (matches) {
            passwordStatus.keptMatching += 1;
          } else {
            passwordStatus.keptDifferent += 1;
          }
          userMap[demoUser.email] = existingUser;
        }
      } else {
        const createdUser = await tx.user.create({
          data: {
            id: demoUser.id,
            fullName: demoUser.fullName,
            email: demoUser.email,
            passwordHash: passwordHashes.get(demoUser.id),
            emailVerifiedAt: verifiedAt,
          },
        });
        counts.users.created += 1;
        passwordStatus.initialized += 1;
        userMap[demoUser.email] = createdUser;
      }
    }

    const membershipDefinitions = [
      { key: 'nsOlivia', id: DEMO_IDS.memberships.nsOlivia, userEmail: 'olivia.owner@demo.opsflow.local', orgId: northstar.id, role: MembershipRole.OWNER },
      { key: 'nsMarcus', id: DEMO_IDS.memberships.nsMarcus, userEmail: 'marcus.pm@demo.opsflow.local', orgId: northstar.id, role: MembershipRole.PROJECT_MANAGER },
      { key: 'nsElena', id: DEMO_IDS.memberships.nsElena, userEmail: 'elena.lead@demo.opsflow.local', orgId: northstar.id, role: MembershipRole.TEAM_LEAD },
      { key: 'nsDevon', id: DEMO_IDS.memberships.nsDevon, userEmail: 'devon.dev@demo.opsflow.local', orgId: northstar.id, role: MembershipRole.DEVELOPER },
      { key: 'nsPriya', id: DEMO_IDS.memberships.nsPriya, userEmail: 'priya.dev@demo.opsflow.local', orgId: northstar.id, role: MembershipRole.DEVELOPER },
      { key: 'vrOlivia', id: DEMO_IDS.memberships.vrOlivia, userEmail: 'olivia.owner@demo.opsflow.local', orgId: veridian.id, role: MembershipRole.OWNER },
      { key: 'vrMarcus', id: DEMO_IDS.memberships.vrMarcus, userEmail: 'marcus.pm@demo.opsflow.local', orgId: veridian.id, role: MembershipRole.PROJECT_MANAGER },
      { key: 'vrSam', id: DEMO_IDS.memberships.vrSam, userEmail: 'sam.veridian@demo.opsflow.local', orgId: veridian.id, role: MembershipRole.DEVELOPER },
    ];

    const membershipMap = {};
    for (const def of membershipDefinitions) {
      const userId = userMap[def.userEmail].id;
      const res = await ensureStableRecord(tx.membership, {
        expectedId: def.id,
        conflictWhere: { userId, organizationId: def.orgId },
        label: `membership for ${def.userEmail}`,
        data: {
          id: def.id,
          userId,
          organizationId: def.orgId,
          role: def.role,
          status: MembershipStatus.ACTIVE,
        },
      });
      counts.memberships[res.created ? 'created' : 'existing'] += 1;
      membershipMap[def.key] = res.record;
    }

    const nsCoreRes = await ensureStableRecord(tx.project, {
      expectedId: DEMO_IDS.projects.nsCore,
      conflictWhere: { organizationId: northstar.id, code: 'NS-CORE' },
      label: 'project "NS-CORE"',
      data: {
        id: DEMO_IDS.projects.nsCore,
        organizationId: northstar.id,
        name: 'Northstar Customer Portal Revamp',
        code: 'NS-CORE',
        description: 'Client tracking dashboard, shipment alerts, and SLA reporting portal.',
        status: ProjectStatus.ACTIVE,
        startDate: sevenDaysAgo,
        dueDate: nextMonth,
        createdByMembershipId: membershipMap.nsOlivia.id,
      },
    });
    counts.projects[nsCoreRes.created ? 'created' : 'existing'] += 1;
    const nsCore = nsCoreRes.record;

    const nsOpsRes = await ensureStableRecord(tx.project, {
      expectedId: DEMO_IDS.projects.nsOps,
      conflictWhere: { organizationId: northstar.id, code: 'NS-OPS' },
      label: 'project "NS-OPS"',
      data: {
        id: DEMO_IDS.projects.nsOps,
        organizationId: northstar.id,
        name: 'Warehouse Telemetry Rollout',
        code: 'NS-OPS',
        description: 'Automated barcode scanner ingestion and regional hub monitoring.',
        status: ProjectStatus.PLANNED,
        startDate: yesterday,
        dueDate: nextMonth,
        createdByMembershipId: membershipMap.nsMarcus.id,
      },
    });
    counts.projects[nsOpsRes.created ? 'created' : 'existing'] += 1;
    const nsOps = nsOpsRes.record;

    const vrSecRes = await ensureStableRecord(tx.project, {
      expectedId: DEMO_IDS.projects.vrSec,
      conflictWhere: { organizationId: veridian.id, code: 'VR-SEC' },
      label: 'project "VR-SEC"',
      data: {
        id: DEMO_IDS.projects.vrSec,
        organizationId: veridian.id,
        name: 'Zero-Trust Gateway Hardening',
        code: 'VR-SEC',
        description: 'Service mesh mTLS rollout and API gateway audit logging.',
        status: ProjectStatus.ACTIVE,
        startDate: sevenDaysAgo,
        dueDate: nextMonth,
        createdByMembershipId: membershipMap.vrOlivia.id,
      },
    });
    counts.projects[vrSecRes.created ? 'created' : 'existing'] += 1;
    const vrSec = vrSecRes.record;

    const projectMembershipDefs = [
      { id: DEMO_IDS.projectMemberships.nsCoreMarcus, orgId: northstar.id, projectId: nsCore.id, membershipId: membershipMap.nsMarcus.id, role: MembershipRole.PROJECT_MANAGER },
      { id: DEMO_IDS.projectMemberships.nsCoreElena, orgId: northstar.id, projectId: nsCore.id, membershipId: membershipMap.nsElena.id, role: MembershipRole.TEAM_LEAD },
      { id: DEMO_IDS.projectMemberships.nsCoreDevon, orgId: northstar.id, projectId: nsCore.id, membershipId: membershipMap.nsDevon.id, role: MembershipRole.DEVELOPER },
      { id: DEMO_IDS.projectMemberships.nsCorePriya, orgId: northstar.id, projectId: nsCore.id, membershipId: membershipMap.nsPriya.id, role: MembershipRole.DEVELOPER },
      { id: DEMO_IDS.projectMemberships.nsOpsMarcus, orgId: northstar.id, projectId: nsOps.id, membershipId: membershipMap.nsMarcus.id, role: MembershipRole.PROJECT_MANAGER },
      { id: DEMO_IDS.projectMemberships.nsOpsElena, orgId: northstar.id, projectId: nsOps.id, membershipId: membershipMap.nsElena.id, role: MembershipRole.TEAM_LEAD },
      { id: DEMO_IDS.projectMemberships.vrSecMarcus, orgId: veridian.id, projectId: vrSec.id, membershipId: membershipMap.vrMarcus.id, role: MembershipRole.PROJECT_MANAGER },
      { id: DEMO_IDS.projectMemberships.vrSecSam, orgId: veridian.id, projectId: vrSec.id, membershipId: membershipMap.vrSam.id, role: MembershipRole.DEVELOPER },
    ];

    for (const pm of projectMembershipDefs) {
      const res = await ensureStableRecord(tx.projectMembership, {
        expectedId: pm.id,
        conflictWhere: { projectId: pm.projectId, membershipId: pm.membershipId },
        label: `projectMembership "${pm.id}"`,
        data: {
          id: pm.id,
          organizationId: pm.orgId,
          projectId: pm.projectId,
          membershipId: pm.membershipId,
          role: pm.role,
        },
      });
      counts.projectMemberships[res.created ? 'created' : 'existing'] += 1;
    }

    const taskDefs = [
      {
        id: DEMO_IDS.tasks.nsDone,
        organizationId: northstar.id,
        projectId: nsCore.id,
        title: 'Implement shipment webhook verification',
        description: 'Validate carrier HMAC signatures before ingesting delivery state events.',
        status: TaskStatus.DONE,
        priority: Priority.HIGH,
        dueDate: nextWeek,
        createdByMembershipId: membershipMap.nsMarcus.id,
        assigneeMembershipId: membershipMap.nsDevon.id,
        submittedForReviewByMembershipId: membershipMap.nsDevon.id,
        submittedForReviewAt: twoDaysAgo,
        approvedByMembershipId: membershipMap.nsElena.id,
        approvedAt: yesterday,
        completedAt: yesterday,
      },
      {
        id: DEMO_IDS.tasks.nsReview,
        organizationId: northstar.id,
        projectId: nsCore.id,
        title: 'Build carrier SLA exception summary table',
        description: 'Surface delayed routes and exportable CSV filtering for account managers.',
        status: TaskStatus.IN_REVIEW,
        priority: Priority.CRITICAL,
        dueDate: nextWeek,
        createdByMembershipId: membershipMap.nsElena.id,
        assigneeMembershipId: membershipMap.nsPriya.id,
        submittedForReviewByMembershipId: membershipMap.nsPriya.id,
        submittedForReviewAt: yesterday,
      },
      {
        id: DEMO_IDS.tasks.nsOverdue,
        organizationId: northstar.id,
        projectId: nsCore.id,
        title: 'Optimize customs manifest batch query',
        description: 'Add composite index support for multi-pallet manifest pagination.',
        status: TaskStatus.IN_PROGRESS,
        priority: Priority.MEDIUM,
        dueDate: twoDaysAgo,
        createdByMembershipId: membershipMap.nsMarcus.id,
        assigneeMembershipId: membershipMap.nsDevon.id,
      },
      {
        id: DEMO_IDS.tasks.nsTodo,
        organizationId: northstar.id,
        projectId: nsCore.id,
        title: 'Draft regional carrier onboarding checklist',
        description: 'Document API credentials rotation and webhook replay verification.',
        status: TaskStatus.TODO,
        priority: Priority.LOW,
        dueDate: nextMonth,
        createdByMembershipId: membershipMap.nsElena.id,
        assigneeMembershipId: membershipMap.nsPriya.id,
      },
      {
        id: DEMO_IDS.tasks.nsOpsTodo,
        organizationId: northstar.id,
        projectId: nsOps.id,
        title: 'Configure handheld scanner firmware profiles',
        description: 'Prepare staging fleet configuration bundle for Hub East.',
        status: TaskStatus.TODO,
        priority: Priority.MEDIUM,
        dueDate: nextWeek,
        createdByMembershipId: membershipMap.nsMarcus.id,
        assigneeMembershipId: membershipMap.nsElena.id,
      },
      {
        id: DEMO_IDS.tasks.vrInProgress,
        organizationId: veridian.id,
        projectId: vrSec.id,
        title: 'Rotate ingress mTLS intermediate certificates',
        description: 'Verify zero-downtime certificate reload on edge proxy nodes.',
        status: TaskStatus.IN_PROGRESS,
        priority: Priority.HIGH,
        dueDate: nextWeek,
        createdByMembershipId: membershipMap.vrMarcus.id,
        assigneeMembershipId: membershipMap.vrSam.id,
      },
    ];

    for (const task of taskDefs) {
      const res = await ensureStableRecord(tx.task, {
        expectedId: task.id,
        label: `task "${task.id}"`,
        data: task,
      });
      counts.tasks[res.created ? 'created' : 'existing'] += 1;
    }

    const commentData = [
      {
        id: DEMO_IDS.comments.c1,
        organizationId: northstar.id,
        projectId: nsCore.id,
        taskId: DEMO_IDS.tasks.nsDone,
        authorMembershipId: membershipMap.nsDevon.id,
        body: 'Added timing-safe HMAC verification and replay window tests; ready for review.',
      },
      {
        id: DEMO_IDS.comments.c2,
        organizationId: northstar.id,
        projectId: nsCore.id,
        taskId: DEMO_IDS.tasks.nsDone,
        authorMembershipId: membershipMap.nsElena.id,
        body: 'Verified signature rejection paths and edge cases. Approved for release.',
      },
      {
        id: DEMO_IDS.comments.c3,
        organizationId: northstar.id,
        projectId: nsCore.id,
        taskId: DEMO_IDS.tasks.nsReview,
        authorMembershipId: membershipMap.nsPriya.id,
        body: 'SLA exception summary table is awaiting Team Lead or Project Manager review.',
      },
    ];
    const commentRes = await tx.taskComment.createMany({ skipDuplicates: true, data: commentData });
    counts.taskComments.created = commentRes.count;
    counts.taskComments.existing = commentData.length - commentRes.count;

    const issueData = [
      {
        id: DEMO_IDS.issues.i1,
        organizationId: northstar.id,
        projectId: nsCore.id,
        title: 'Timezone offset shifts nightly carrier cutoff summary',
        description: 'UTC boundary causes shipments scanned at 23:55 EST to appear in next-day bucket.',
        status: IssueStatus.IN_PROGRESS,
        priority: Priority.HIGH,
        reporterMembershipId: membershipMap.nsElena.id,
        assigneeMembershipId: membershipMap.nsDevon.id,
      },
      {
        id: DEMO_IDS.issues.i2,
        organizationId: northstar.id,
        projectId: nsOps.id,
        title: 'Scanner retry backoff drops offline queue badge count',
        description: 'Offline indicator resets before buffered scans flush.',
        status: IssueStatus.OPEN,
        priority: Priority.MEDIUM,
        reporterMembershipId: membershipMap.nsMarcus.id,
        assigneeMembershipId: membershipMap.nsElena.id,
      },
      {
        id: DEMO_IDS.issues.i3,
        organizationId: veridian.id,
        projectId: vrSec.id,
        title: 'Legacy health probe hits deprecated TLS 1.2 cipher',
        description: 'Update internal load balancer check to TLS 1.3.',
        status: IssueStatus.RESOLVED,
        priority: Priority.LOW,
        reporterMembershipId: membershipMap.vrMarcus.id,
        assigneeMembershipId: membershipMap.vrSam.id,
        resolvedAt: yesterday,
      },
    ];
    const issueRes = await tx.issue.createMany({ skipDuplicates: true, data: issueData });
    counts.issues.created = issueRes.count;
    counts.issues.existing = issueData.length - issueRes.count;

    const incidentData = [
      {
        id: DEMO_IDS.incidents.inc1,
        organizationId: northstar.id,
        projectId: nsCore.id,
        title: 'Elevated p95 latency on carrier tracking webhook worker',
        description: 'Queue depth spiked during morning hub sync; autoscaling stabilized throughput.',
        status: IncidentStatus.MITIGATED,
        priority: Priority.HIGH,
        reporterMembershipId: membershipMap.nsElena.id,
        commanderMembershipId: membershipMap.nsMarcus.id,
        mitigatedAt: yesterday,
      },
      {
        id: DEMO_IDS.incidents.inc2,
        organizationId: veridian.id,
        projectId: vrSec.id,
        title: 'Intermittent 502 responses on staging token introspection node',
        description: 'Investigating connection pool saturation under burst key rotation.',
        status: IncidentStatus.OPEN,
        priority: Priority.CRITICAL,
        reporterMembershipId: membershipMap.vrSam.id,
        commanderMembershipId: membershipMap.vrMarcus.id,
      },
    ];
    const incidentRes = await tx.incident.createMany({ skipDuplicates: true, data: incidentData });
    counts.incidents.created = incidentRes.count;
    counts.incidents.existing = incidentData.length - incidentRes.count;

    const notificationData = [
      {
        id: DEMO_IDS.notifications.n1,
        organizationId: northstar.id,
        recipientMembershipId: membershipMap.nsElena.id,
        type: NotificationType.TASK_REVIEW_REQUESTED,
        title: 'Task awaiting review',
        message: 'Priya Nair submitted "Build carrier SLA exception summary table" for review.',
        entityType: ActivityEntityType.TASK,
        entityId: DEMO_IDS.tasks.nsReview,
      },
      {
        id: DEMO_IDS.notifications.n2,
        organizationId: northstar.id,
        recipientMembershipId: membershipMap.nsDevon.id,
        type: NotificationType.TASK_APPROVED,
        title: 'Task review approved',
        message: 'Elena Rostova approved "Implement shipment webhook verification".',
        entityType: ActivityEntityType.TASK,
        entityId: DEMO_IDS.tasks.nsDone,
        readAt: yesterday,
      },
      {
        id: DEMO_IDS.notifications.n3,
        organizationId: northstar.id,
        recipientMembershipId: membershipMap.nsMarcus.id,
        type: NotificationType.INCIDENT_ASSIGNED,
        title: 'Assigned as incident commander',
        message: 'Assigned as commander on "Elevated p95 latency on carrier tracking webhook worker".',
        entityType: ActivityEntityType.INCIDENT,
        entityId: DEMO_IDS.incidents.inc1,
      },
      {
        id: DEMO_IDS.notifications.n4,
        organizationId: veridian.id,
        recipientMembershipId: membershipMap.vrSam.id,
        type: NotificationType.TASK_ASSIGNED,
        title: 'New task assigned',
        message: 'Marcus Vance assigned "Rotate ingress mTLS intermediate certificates" to you.',
        entityType: ActivityEntityType.TASK,
        entityId: DEMO_IDS.tasks.vrInProgress,
      },
    ];
    const notificationRes = await tx.notification.createMany({ skipDuplicates: true, data: notificationData });
    counts.notifications.created = notificationRes.count;
    counts.notifications.existing = notificationData.length - notificationRes.count;

    const activityData = [
      {
        id: DEMO_IDS.activityLogs.a1,
        organizationId: northstar.id,
        projectId: nsCore.id,
        actorMembershipId: membershipMap.nsOlivia.id,
        entityType: ActivityEntityType.PROJECT,
        entityId: nsCore.id,
        action: 'PROJECT_CREATED',
        summary: 'Olivia Carter created project NS-CORE (Northstar Customer Portal Revamp).',
      },
      {
        id: DEMO_IDS.activityLogs.a2,
        organizationId: northstar.id,
        projectId: nsCore.id,
        actorMembershipId: membershipMap.nsElena.id,
        entityType: ActivityEntityType.TASK,
        entityId: DEMO_IDS.tasks.nsDone,
        action: 'TASK_APPROVED',
        summary: 'Elena Rostova approved task "Implement shipment webhook verification".',
      },
      {
        id: DEMO_IDS.activityLogs.a3,
        organizationId: northstar.id,
        projectId: nsCore.id,
        actorMembershipId: membershipMap.nsPriya.id,
        entityType: ActivityEntityType.TASK,
        entityId: DEMO_IDS.tasks.nsReview,
        action: 'TASK_SUBMITTED_FOR_REVIEW',
        summary: 'Priya Nair submitted "Build carrier SLA exception summary table" for review.',
      },
      {
        id: DEMO_IDS.activityLogs.a4,
        organizationId: northstar.id,
        projectId: nsCore.id,
        actorMembershipId: membershipMap.nsMarcus.id,
        entityType: ActivityEntityType.INCIDENT,
        entityId: DEMO_IDS.incidents.inc1,
        action: 'INCIDENT_MITIGATED',
        summary: 'Marcus Vance mitigated incident "Elevated p95 latency on carrier tracking webhook worker".',
      },
      {
        id: DEMO_IDS.activityLogs.a5,
        organizationId: veridian.id,
        projectId: vrSec.id,
        actorMembershipId: membershipMap.vrOlivia.id,
        entityType: ActivityEntityType.PROJECT,
        entityId: vrSec.id,
        action: 'PROJECT_CREATED',
        summary: 'Olivia Carter created project VR-SEC (Zero-Trust Gateway Hardening).',
      },
    ];
    const activityRes = await tx.activityLog.createMany({ skipDuplicates: true, data: activityData });
    counts.activityLogs.created = activityRes.count;
    counts.activityLogs.existing = activityData.length - activityRes.count;

    const tableTotals = {
      organizations: await tx.organization.count(),
      users: await tx.user.count(),
      memberships: await tx.membership.count(),
      projects: await tx.project.count(),
      projectMemberships: await tx.projectMembership.count(),
      tasks: await tx.task.count(),
      taskComments: await tx.taskComment.count(),
      issues: await tx.issue.count(),
      incidents: await tx.incident.count(),
      notifications: await tx.notification.count(),
      activityLogs: await tx.activityLog.count(),
    };

    return {
      counts,
      tableTotals,
      passwordStatus,
      rotatedPasswords: Boolean(rotatePasswords),
    };
  });
}

export async function runDemoSeed({
  argv = process.argv.slice(2),
  env = process.env,
  loadEnv = true,
} = {}) {
  if (loadEnv) {
    dotenv.config();
  }

  const config = validateDemoSeedEnvironment({ argv, env });
  const liveInfo = await verifyLiveDevelopmentDatabase(config.databaseUrl);

  const pool = new pg.Pool({ connectionString: config.databaseUrl });
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });

  try {
    await prisma.$connect();
    const seedResult = await seedDemoDataset(prisma, {
      demoPassword: config.demoPassword,
      rotatePasswords: config.rotatePasswords,
    });

    return {
      database: liveInfo.database,
      user: liveInfo.user,
      ...seedResult,
      demoAccounts: DEMO_USERS.map((u) => ({
        fullName: u.fullName,
        email: u.email,
        rolesSummary: u.rolesSummary,
      })),
    };
  } finally {
    await prisma.$disconnect().catch(() => {});
    await pool.end().catch(() => {});
  }
}

const isDirectExecution =
  process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

if (isDirectExecution) {
  runDemoSeed()
    .then((result) => {
      console.log('===============================================================');
      console.log(' OpsFlow — Development Demonstration Seed Complete');
      console.log('===============================================================');
      console.log(`Target database: ${result.database} (role: ${result.user})`);
      console.log('Record counts (created / already existing / actual DB table total):');
      for (const [key, stat] of Object.entries(result.counts)) {
        const total = result.tableTotals[key];
        console.log(`  - ${key}: created=${stat.created}, existing=${stat.existing}, dbTotal=${total}`);
      }
      console.log('\nPassword status across demo accounts:');
      console.log(
        `  - initialized=${result.passwordStatus.initialized}, rotated=${result.passwordStatus.rotated}, keptMatching=${result.passwordStatus.keptMatching}, keptDifferent=${result.passwordStatus.keptDifferent}`
      );
      if (result.passwordStatus.keptDifferent > 0) {
        console.warn(
          `[Demo Seed Warning] ${result.passwordStatus.keptDifferent} existing demo user(s) retained their prior passwordHash and were NOT updated. Pass "${DEMO_ROTATE_PASSWORDS_FLAG}" (or ${DEMO_ROTATE_PASSWORDS_ENV}=true) to rotate fixed demo account passwords.`
        );
      }
      console.log('\nDemo accounts:');
      for (const account of result.demoAccounts) {
        console.log(`  - ${account.email} (${account.rolesSummary})`);
      }
    })
    .catch((err) => {
      console.error('[Demo Seed Error]', err?.message || 'Unable to run demonstration seed.');
      process.exit(1);
    });
}
