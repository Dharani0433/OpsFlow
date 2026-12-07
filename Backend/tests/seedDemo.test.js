import { MembershipRole, TaskStatus } from '@prisma/client';
import { hashPassword } from '../src/utils/password.js';
import {
  DEMO_CONFIRM_FLAG,
  DEMO_IDS,
  DEMO_PASSWORD_ENV,
  DEMO_ROTATE_PASSWORDS_FLAG,
  DEMO_USERS,
  seedDemoDataset,
  validateDemoSeedEnvironment,
} from '../src/seed-demo.js';

function createStatefulMockPrisma() {
  const store = {
    organizations: new Map(),
    users: new Map(),
    memberships: new Map(),
    sessions: new Map(),
    projects: new Map(),
    projectMemberships: new Map(),
    tasks: new Map(),
    taskComments: new Map(),
    issues: new Map(),
    incidents: new Map(),
    notifications: new Map(),
    activityLogs: new Map(),
  };

  function matchOrClause(record, clause) {
    if (!clause) return false;
    for (const [k, v] of Object.entries(clause)) {
      if (record[k] !== v) return false;
    }
    return true;
  }

  function makeDelegate(bucket) {
    return {
      findFirst: async ({ where }) => {
        for (const rec of store[bucket].values()) {
          if (where?.OR?.some((clause) => matchOrClause(rec, clause))) {
            return { ...rec };
          }
        }
        return null;
      },
      create: async ({ data }) => {
        const rec = { ...data };
        store[bucket].set(rec.id, rec);
        return { ...rec };
      },
      update: async ({ where, data }) => {
        const existing = store[bucket].get(where.id);
        if (!existing) throw new Error(`Missing record ${where.id}`);
        const updated = { ...existing, ...data };
        store[bucket].set(where.id, updated);
        return { ...updated };
      },
      createMany: async ({ data, skipDuplicates }) => {
        let count = 0;
        for (const item of data) {
          if (skipDuplicates && store[bucket].has(item.id)) continue;
          store[bucket].set(item.id, { ...item });
          count += 1;
        }
        return { count };
      },
      count: async () => store[bucket].size,
    };
  }

  const tx = {
    organization: makeDelegate('organizations'),
    user: makeDelegate('users'),
    membership: makeDelegate('memberships'),
    session: {
      ...makeDelegate('sessions'),
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const [id, rec] of store.sessions.entries()) {
          if (rec.userId === where.userId && rec.revokedAt === where.revokedAt) {
            store.sessions.set(id, { ...rec, ...data });
            count += 1;
          }
        }
        return { count };
      },
    },
    project: makeDelegate('projects'),
    projectMembership: makeDelegate('projectMemberships'),
    task: makeDelegate('tasks'),
    taskComment: makeDelegate('taskComments'),
    issue: makeDelegate('issues'),
    incident: makeDelegate('incidents'),
    notification: makeDelegate('notifications'),
    activityLog: makeDelegate('activityLogs'),
  };

  return {
    store,
    prisma: {
      $transaction: async (cb) => cb(tx),
    },
  };
}

describe('Development Demonstration Seed Guards & Repeatable Dataset', () => {
  const validEnv = {
    NODE_ENV: 'development',
    DATABASE_URL: 'postgresql://opsflow_app:localdev@localhost:5432/opsflow_dev?schema=public',
    [DEMO_PASSWORD_ENV]: 'LocalDemoPass#2026',
  };

  test('fails closed without explicit --confirm flag or confirmation env', () => {
    expect(() =>
      validateDemoSeedEnvironment({ argv: [], env: validEnv })
    ).toThrow(/Explicit confirmation required/i);
  });

  test('blocks production, test, and missing NODE_ENV', () => {
    for (const badEnv of ['production', 'test', undefined]) {
      expect(() =>
        validateDemoSeedEnvironment({
          argv: [DEMO_CONFIRM_FLAG],
          env: { ...validEnv, NODE_ENV: badEnv },
        })
      ).toThrow(/Safety Abort/i);
    }
  });

  test('blocks protected test database, shadow database, test role, and non-localhost hosts', () => {
    expect(() =>
      validateDemoSeedEnvironment({
        argv: [DEMO_CONFIRM_FLAG],
        env: {
          ...validEnv,
          DATABASE_URL: 'postgresql://opsflow_test_app:pass@localhost:5432/opsflow_test?schema=public',
        },
      })
    ).toThrow(/Safety Abort/i);

    expect(() =>
      validateDemoSeedEnvironment({
        argv: [DEMO_CONFIRM_FLAG],
        env: {
          ...validEnv,
          DATABASE_URL: 'postgresql://opsflow_app:pass@localhost:5432/opsflow_shadow?schema=public',
        },
      })
    ).toThrow(/Safety Abort/i);

    expect(() =>
      validateDemoSeedEnvironment({
        argv: [DEMO_CONFIRM_FLAG],
        env: {
          ...validEnv,
          DATABASE_URL: 'postgresql://opsflow_app:pass@db.prod.example.com:5432/opsflow_dev',
        },
      })
    ).toThrow(/localhost/i);
  });

  test('requires explicit local demonstration password without hardcoded fallback', () => {
    const envWithoutPass = { ...validEnv };
    delete envWithoutPass[DEMO_PASSWORD_ENV];

    expect(() =>
      validateDemoSeedEnvironment({ argv: [DEMO_CONFIRM_FLAG], env: envWithoutPass })
    ).toThrow(/OPSFLOW_DEMO_PASSWORD/i);
  });

  test('parses explicit --rotate-passwords flag only when supplied', () => {
    const defaultCfg = validateDemoSeedEnvironment({
      argv: [DEMO_CONFIRM_FLAG],
      env: validEnv,
    });
    expect(defaultCfg.rotatePasswords).toBe(false);

    const rotateCfg = validateDemoSeedEnvironment({
      argv: [DEMO_CONFIRM_FLAG, DEMO_ROTATE_PASSWORDS_FLAG],
      env: validEnv,
    });
    expect(rotateCfg.rotatePasswords).toBe(true);
  });

  test('seeds all four roles, reports actual counts, preserves existing non-demo rows, and handles safe password rotation', async () => {
    const { store, prisma } = createStatefulMockPrisma();

    // Pre-existing unrelated organization and user
    const existingOrgId = '99999999-0000-4000-8000-000000000001';
    const existingUserId = '99999999-0000-4000-8000-000000000002';
    store.organizations.set(existingOrgId, { id: existingOrgId, name: 'Real Dev Org', slug: 'real-dev-org' });
    store.users.set(existingUserId, {
      id: existingUserId,
      fullName: 'Real User',
      email: 'real.dev@company.com',
      passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$existingreal',
    });

    // Run 1: initial creation
    const run1 = await seedDemoDataset(prisma, {
      demoPassword: 'LocalDemoPass#2026',
    });

    expect(run1.counts.organizations).toEqual({ created: 2, existing: 0 });
    expect(run1.counts.users).toEqual({ created: DEMO_USERS.length, existing: 0 });
    expect(run1.tableTotals.organizations).toBe(3); // 1 unrelated + 2 demo
    expect(run1.tableTotals.users).toBe(7); // 1 unrelated + 6 demo
    expect(run1.passwordStatus).toEqual({ initialized: 6, rotated: 0, keptMatching: 0, keptDifferent: 0 });

    const seededRoles = new Set(Array.from(store.memberships.values()).map((m) => m.role));
    expect(seededRoles).toEqual(
      new Set([
        MembershipRole.OWNER,
        MembershipRole.PROJECT_MANAGER,
        MembershipRole.TEAM_LEAD,
        MembershipRole.DEVELOPER,
      ])
    );

    const doneTask = store.tasks.get(DEMO_IDS.tasks.nsDone);
    expect(doneTask.status).toBe(TaskStatus.DONE);
    expect(doneTask.approvedByMembershipId).not.toBe(doneTask.assigneeMembershipId);
    expect(doneTask.approvedByMembershipId).not.toBe(doneTask.submittedForReviewByMembershipId);

    // Run 2: repeat with SAME password (non-destructive)
    const run2 = await seedDemoDataset(prisma, {
      demoPassword: 'LocalDemoPass#2026',
    });
    expect(run2.counts.organizations).toEqual({ created: 0, existing: 2 });
    expect(run2.counts.users).toEqual({ created: 0, existing: 6 });
    expect(run2.counts.tasks).toEqual({ created: 0, existing: 6 });
    expect(run2.passwordStatus).toEqual({ initialized: 0, rotated: 0, keptMatching: 6, keptDifferent: 0 });

    // Run 3: repeat with NEW password WITHOUT rotatePasswords -> keeps old hashes & reports keptDifferent honestly
    const oliviaHashBefore = store.users.get(DEMO_IDS.users.olivia).passwordHash;
    const run3 = await seedDemoDataset(prisma, {
      demoPassword: 'RotatedDemoPass#2026',
      rotatePasswords: false,
    });
    expect(run3.passwordStatus).toEqual({ initialized: 0, rotated: 0, keptMatching: 0, keptDifferent: 6 });
    expect(store.users.get(DEMO_IDS.users.olivia).passwordHash).toBe(oliviaHashBefore);

    // Run 4: explicit rotatePasswords -> updates ONLY demo users, never touches unrelated user
    const realHashBefore = store.users.get(existingUserId).passwordHash;
    store.sessions.set('sess-1', { id: 'sess-1', userId: DEMO_IDS.users.olivia, revokedAt: null });
    const run4 = await seedDemoDataset(prisma, {
      demoPassword: 'RotatedDemoPass#2026',
      rotatePasswords: true,
    });
    expect(run4.passwordStatus).toEqual({ initialized: 0, rotated: 6, keptMatching: 0, keptDifferent: 0 });
    expect(store.users.get(DEMO_IDS.users.olivia).passwordHash).not.toBe(oliviaHashBefore);
    expect(store.users.get(existingUserId).passwordHash).toBe(realHashBefore);
    expect(store.sessions.get('sess-1').revokedAt).toBeInstanceOf(Date);
  });

  test('aborts safely rather than adopting an existing unrelated organization or user with colliding natural key', async () => {
    const { store, prisma } = createStatefulMockPrisma();
    const unrelatedUserId = '99999999-0000-4000-8000-000000000099';
    store.users.set(unrelatedUserId, {
      id: unrelatedUserId,
      fullName: 'Collision User',
      email: 'olivia.owner@demo.opsflow.local',
      passwordHash: await hashPassword('ExistingOtherPass#99'),
    });

    await expect(
      seedDemoDataset(prisma, { demoPassword: 'LocalDemoPass#2026' })
    ).rejects.toThrow(/Refusing to adopt existing non-demo user account/i);
  });
});
