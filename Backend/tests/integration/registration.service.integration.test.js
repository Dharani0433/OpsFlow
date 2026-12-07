import crypto from 'crypto';
import { MembershipRole, MembershipStatus } from '@prisma/client';
import { setupTestDatabase, disconnectTestDatabase } from './helpers/testDatabase.js';
import {
  cleanTrackedRecords,
  verifyNoUnexpectedPreExistingRecords,
  verifyAllTablesEmpty,
  trackRecord,
} from './helpers/cleanup.js';
import { createOrganizationFixture } from './helpers/fixtures.js';
import { disconnectDatabase } from '../../src/config/database.js';
import { verifyPassword } from '../../src/utils/password.js';
import {
  registerOrganization,
  createRegistrationService,
  RegistrationError,
  REGISTRATION_ERROR_CODES,
} from '../../src/services/registration.service.js';

function uniqueTag() {
  return crypto.randomBytes(4).toString('hex').toLowerCase();
}

function buildIntegrationPayload(tag, overrides = {}) {
  return {
    companyName: `  TechNova ${tag}  `,
    fullName: `  Alice Owner ${tag}  `,
    email: `  Alice.${tag}@Example.Test  `,
    password: `  OpsFlow-Secret-${tag}!  `,
    confirmPassword: `  OpsFlow-Secret-${tag}!  `,
    acceptTerms: true,
    ...overrides,
  };
}

/**
 * Tracks known user and organization IDs immediately before performing
 * the follow-up lookup for the created membership ID.
 */
async function trackRegistrationResult(prisma, result) {
  if (result?.organization?.id) {
    trackRecord('organizations', result.organization.id);
  }
  if (result?.user?.id) {
    trackRecord('users', result.user.id);
  }

  if (result?.user?.id && result?.organization?.id) {
    const membership = await prisma.membership.findUnique({
      where: {
        userId_organizationId: {
          userId: result.user.id,
          organizationId: result.organization.id,
        },
      },
      select: { id: true },
    });

    if (membership?.id) {
      trackRecord('memberships', membership.id);
    }
  }
}

describe('Registration Service PostgreSQL Integration Tests (Milestone B4.6)', () => {
  let prisma;

  beforeAll(async () => {
    prisma = await setupTestDatabase();
    await verifyNoUnexpectedPreExistingRecords(prisma);
  });

  afterEach(async () => {
    await cleanTrackedRecords(prisma);
  });

  afterAll(async () => {
    await cleanTrackedRecords(prisma);
    await verifyAllTablesEmpty(prisma);
    await disconnectDatabase();
    await disconnectTestDatabase();
  });

  test('atomically creates User, Organization, and OWNER ACTIVE Membership with real Argon2id hash and zero tokens/sessions', async () => {
    const tag = uniqueTag();
    const rawPassword = `  OpsFlow-Secret-${tag}!  `;
    const payload = buildIntegrationPayload(tag, {
      companyName: `TechNova Solutions ${tag}`,
      fullName: `Alice Owner ${tag}`,
      email: `ALICE.${tag}@Example.Test`,
      password: rawPassword,
      confirmPassword: rawPassword,
    });

    const result = await registerOrganization(payload);
    await trackRegistrationResult(prisma, result);

    expect(result).toEqual({
      user: {
        id: expect.any(String),
        fullName: `Alice Owner ${tag}`,
        email: `alice.${tag}@example.test`,
        emailVerified: false,
      },
      organization: {
        id: expect.any(String),
        name: `TechNova Solutions ${tag}`,
        slug: `technova-solutions-${tag}`,
      },
      membership: {
        role: MembershipRole.OWNER,
        status: MembershipStatus.ACTIVE,
      },
      nextAction: 'VERIFY_EMAIL',
    });

    expect(result.user).not.toHaveProperty('passwordHash');

    // Verify persisted PostgreSQL records
    const dbUser = await prisma.user.findUnique({ where: { id: result.user.id } });
    const dbOrg = await prisma.organization.findUnique({ where: { id: result.organization.id } });
    const dbMembership = await prisma.membership.findUnique({
      where: {
        userId_organizationId: {
          userId: result.user.id,
          organizationId: result.organization.id,
        },
      },
    });

    expect(dbUser).not.toBeNull();
    expect(dbUser.email).toBe(`alice.${tag}@example.test`);
    expect(dbUser.emailVerifiedAt).toBeNull();
    expect(dbUser.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await verifyPassword(dbUser.passwordHash, rawPassword)).toBe(true);

    expect(dbOrg).not.toBeNull();
    expect(dbOrg.slug).toBe(`technova-solutions-${tag}`);

    expect(dbMembership).not.toBeNull();
    expect(dbMembership.userId).toBe(dbUser.id);
    expect(dbMembership.organizationId).toBe(dbOrg.id);
    expect(dbMembership.role).toBe(MembershipRole.OWNER);
    expect(dbMembership.status).toBe(MembershipStatus.ACTIVE);

    // Ensure 1 EMAIL_VERIFICATION AuthToken was issued for this user and zero sessions/invitations exist
    expect(await prisma.session.count()).toBe(0);
    expect(await prisma.invitation.count()).toBe(0);
    const issuedTokens = await prisma.authToken.findMany({ where: { userId: dbUser.id } });
    expect(issuedTokens).toHaveLength(1);
    expect(issuedTokens[0].type).toBe('EMAIL_VERIFICATION');
    expect(issuedTokens[0].tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(issuedTokens[0].usedAt).toBeNull();
    expect(issuedTokens[0].revokedAt).toBeNull();
    expect(issuedTokens[0].expiresAt.getTime()).toBeGreaterThan(
      issuedTokens[0].createdAt.getTime()
    );
  });

  test('verifies actual Prisma 7 adapter P2002 error metadata for duplicate user email and organization slug', async () => {
    const tag = uniqueTag();
    const first = await registerOrganization(buildIntegrationPayload(tag));
    await trackRegistrationResult(prisma, first);

    let emailErr = null;
    try {
      const unexpectedUser = await prisma.user.create({
        data: {
          fullName: 'Dup User',
          email: first.user.email,
          passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
        },
      });
      trackRecord('users', unexpectedUser.id);
    } catch (err) {
      emailErr = err;
    }

    expect(emailErr).not.toBeNull();
    expect(emailErr.code).toBe('P2002');
    expect(emailErr.meta?.modelName).toBe('User');
    expect(emailErr.meta?.driverAdapterError?.cause?.kind).toBe('UniqueConstraintViolation');
    expect(emailErr.meta?.driverAdapterError?.cause?.originalCode).toBe('23505');
    expect(emailErr.meta?.driverAdapterError?.cause?.constraint?.index).toBe('uq_users_email');
    expect(emailErr.meta?.driverAdapterError?.cause?.table).toBe('users');

    let slugErr = null;
    try {
      const unexpectedOrg = await prisma.organization.create({
        data: {
          name: 'Dup Org',
          slug: first.organization.slug,
        },
      });
      trackRecord('organizations', unexpectedOrg.id);
    } catch (err) {
      slugErr = err;
    }

    expect(slugErr).not.toBeNull();
    expect(slugErr.code).toBe('P2002');
    expect(slugErr.meta?.modelName).toBe('Organization');
    expect(slugErr.meta?.driverAdapterError?.cause?.kind).toBe('UniqueConstraintViolation');
    expect(slugErr.meta?.driverAdapterError?.cause?.originalCode).toBe('23505');
    expect(slugErr.meta?.driverAdapterError?.cause?.constraint?.index).toBe('uq_organizations_slug');
    expect(slugErr.meta?.driverAdapterError?.cause?.table).toBe('organizations');
  });

  test('rejects duplicate normalized email with REGISTRATION_CONFLICT (409) and leaves zero partial records', async () => {
    const tag = uniqueTag();
    const first = await registerOrganization(
      buildIntegrationPayload(tag, { email: `owner-${tag}@example.test` })
    );
    await trackRegistrationResult(prisma, first);

    const secondCompany = `Brand New Org ${tag}`;
    let unexpectedSecondResult = null;
    let caughtError = null;
    try {
      unexpectedSecondResult = await registerOrganization(
        buildIntegrationPayload(tag, {
          companyName: secondCompany,
          email: `  OWNER-${tag.toUpperCase()}@EXAMPLE.TEST  `,
        })
      );
    } catch (err) {
      caughtError = err;
    }

    if (unexpectedSecondResult) {
      await trackRegistrationResult(prisma, unexpectedSecondResult);
    }

    expect(caughtError).toBeInstanceOf(RegistrationError);
    expect(caughtError.code).toBe(REGISTRATION_ERROR_CODES.REGISTRATION_CONFLICT);
    expect(caughtError.statusCode).toBe(409);

    // Only 1 user, 1 org, 1 membership should exist (no partial Org created for second attempt)
    expect(await prisma.user.count()).toBe(1);
    expect(await prisma.organization.count()).toBe(1);
    expect(await prisma.membership.count()).toBe(1);
  });

  test('registers duplicate organization names sequentially using deterministic suffixed slugs', async () => {
    const tag = uniqueTag();
    const sharedCompany = `TechNova Solutions ${tag}`;

    const r1 = await registerOrganization(
      buildIntegrationPayload(tag, { companyName: sharedCompany, email: `u1-${tag}@example.test` })
    );
    await trackRegistrationResult(prisma, r1);

    const r2 = await registerOrganization(
      buildIntegrationPayload(tag, { companyName: sharedCompany, email: `u2-${tag}@example.test` })
    );
    await trackRegistrationResult(prisma, r2);

    const r3 = await registerOrganization(
      buildIntegrationPayload(tag, { companyName: sharedCompany, email: `u3-${tag}@example.test` })
    );
    await trackRegistrationResult(prisma, r3);

    expect(r1.organization.slug).toBe(`technova-solutions-${tag}`);
    expect(r2.organization.slug).toBe(`technova-solutions-${tag}-2`);
    expect(r3.organization.slug).toBe(`technova-solutions-${tag}-3`);
  });

  test('rolls back User and Organization atomically in PostgreSQL when Membership creation fails', async () => {
    const tag = uniqueTag();
    const rollbackEmail = `rollback-${tag}@example.test`;
    const rollbackCompany = `Rollback Org ${tag}`;

    let createdUserIdInTx = null;
    let createdOrgIdInTx = null;

    // Inject DI Prisma wrapper whose tx.membership.create fails after real User & Org inserts execute
    const injectedFailurePrisma = {
      $transaction: async (callback) => {
        return await prisma.$transaction(async (realTx) => {
          const wrappedTx = {
            user: {
              create: async (args) => {
                const u = await realTx.user.create(args);
                createdUserIdInTx = u.id;
                return u;
              },
            },
            organization: {
              create: async (args) => {
                const o = await realTx.organization.create(args);
                createdOrgIdInTx = o.id;
                return o;
              },
            },
            membership: {
              create: async () => {
                throw new Error('Simulated membership-stage database failure');
              },
            },
          };
          return await callback(wrappedTx);
        });
      },
    };

    const isolatedService = createRegistrationService({ prismaClient: injectedFailurePrisma });

    let unexpectedResult = null;
    let caught = null;
    try {
      unexpectedResult = await isolatedService.registerOrganization(
        buildIntegrationPayload(tag, {
          companyName: rollbackCompany,
          email: rollbackEmail,
        })
      );
    } catch (err) {
      caught = err;
    }

    if (unexpectedResult) {
      await trackRegistrationResult(prisma, unexpectedResult);
    }

    // Also track any unexpectedly leaked user/org IDs if transaction failed to roll back
    const leakedUser = createdUserIdInTx
      ? await prisma.user.findUnique({ where: { id: createdUserIdInTx }, select: { id: true } })
      : null;
    const leakedOrg = createdOrgIdInTx
      ? await prisma.organization.findUnique({ where: { id: createdOrgIdInTx }, select: { id: true } })
      : null;

    if (leakedOrg) {
      trackRecord('organizations', leakedOrg.id);
    }
    if (leakedUser) {
      trackRecord('users', leakedUser.id);
    }

    expect(caught).toBeInstanceOf(RegistrationError);
    expect(caught.code).toBe(REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR);
    expect(caught.statusCode).toBe(500);

    // Real PostgreSQL rollback verified: 0 orphaned users, 0 orphaned organizations, 0 memberships
    expect(leakedUser).toBeNull();
    expect(leakedOrg).toBeNull();
    expect(await prisma.user.findUnique({ where: { email: rollbackEmail } })).toBeNull();
    expect(await prisma.organization.findUnique({ where: { slug: `rollback-org-${tag}` } })).toBeNull();
    expect(await prisma.user.count()).toBe(0);
    expect(await prisma.organization.count()).toBe(0);
    expect(await prisma.membership.count()).toBe(0);
  });

  test('handles concurrent registrations with identical company name and different emails safely', async () => {
    const tag = uniqueTag();
    const sharedCompany = `Concurrent Corp ${tag}`;

    const attempts = [1, 2, 3, 4].map((idx) =>
      registerOrganization(
        buildIntegrationPayload(tag, {
          companyName: sharedCompany,
          fullName: `Founder ${idx} ${tag}`,
          email: `founder-${idx}-${tag}@example.test`,
        })
      )
    );

    const results = await Promise.allSettled(attempts);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    // Track every successfully committed registration BEFORE performing outcome-count assertions
    for (const outcome of fulfilled) {
      await trackRegistrationResult(prisma, outcome.value);
    }

    expect(fulfilled).toHaveLength(4);
    expect(rejected).toHaveLength(0);

    const slugs = new Set(fulfilled.map((outcome) => outcome.value.organization.slug));
    expect(slugs.size).toBe(4);
    expect(await prisma.user.count()).toBe(4);
    expect(await prisma.organization.count()).toBe(4);
    expect(await prisma.membership.count()).toBe(4);
  });

  test('concurrent registrations with the same normalized email allow exactly one success and roll back all losers', async () => {
    const tag = uniqueTag();
    const sharedEmail = `race-owner-${tag}@example.test`;

    const attempts = [1, 2, 3].map((idx) =>
      registerOrganization(
        buildIntegrationPayload(tag, {
          companyName: `Race Org ${idx} ${tag}`,
          fullName: `Race User ${idx} ${tag}`,
          email: idx % 2 === 0 ? sharedEmail.toUpperCase() : sharedEmail,
        })
      )
    );

    const results = await Promise.allSettled(attempts);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    // Track every successfully committed registration BEFORE performing outcome-count assertions
    for (const outcome of fulfilled) {
      await trackRegistrationResult(prisma, outcome.value);
    }

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(2);

    for (const failure of rejected) {
      expect(failure.reason).toBeInstanceOf(RegistrationError);
      expect(failure.reason.code).toBe(REGISTRATION_ERROR_CODES.REGISTRATION_CONFLICT);
      expect(failure.reason.statusCode).toBe(409);
    }

    expect(await prisma.user.count()).toBe(1);
    expect(await prisma.organization.count()).toBe(1);
    expect(await prisma.membership.count()).toBe(1);
  });

  test('exhausts bounded slug retries after 10 existing colliding organizations and leaves no orphaned user', async () => {
    const tag = uniqueTag();
    const companyName = `Exhaust Workspace ${tag}`;
    const baseSlug = `exhaust-workspace-${tag}`;

    // Pre-create all 10 candidate slugs (base + -2..-10)
    await createOrganizationFixture(prisma, { name: companyName, slug: baseSlug });
    for (let i = 2; i <= 10; i += 1) {
      await createOrganizationFixture(prisma, { name: companyName, slug: `${baseSlug}-${i}` });
    }

    const failingEmail = `exhaust-user-${tag}@example.test`;
    let unexpectedResult = null;
    let caughtError = null;
    try {
      unexpectedResult = await registerOrganization(
        buildIntegrationPayload(tag, {
          companyName,
          email: failingEmail,
        })
      );
    } catch (err) {
      caughtError = err;
    }

    if (unexpectedResult) {
      await trackRegistrationResult(prisma, unexpectedResult);
    }

    expect(caughtError).toBeInstanceOf(RegistrationError);
    expect(caughtError.code).toBe(REGISTRATION_ERROR_CODES.REGISTRATION_CONFLICT);
    expect(caughtError.statusCode).toBe(409);

    // No orphaned user or extra organization created
    expect(await prisma.user.findUnique({ where: { email: failingEmail } })).toBeNull();
    expect(await prisma.user.count()).toBe(0);
    expect(await prisma.organization.count()).toBe(10);
    expect(await prisma.membership.count()).toBe(0);
  });
});
