import crypto from 'crypto';
import request from 'supertest';
import { jest } from '@jest/globals';
import { MembershipRole, MembershipStatus } from '@prisma/client';
import { createApp } from '../../src/app.js';
import { createAuthRouter } from '../../src/routes/auth.routes.js';
import { createRateLimiter } from '../../src/middleware/rateLimiter.js';
import { disconnectDatabase } from '../../src/config/database.js';
import { verifyPassword } from '../../src/utils/password.js';
import { setupTestDatabase, disconnectTestDatabase } from './helpers/testDatabase.js';
import {
  cleanTrackedRecords,
  verifyNoUnexpectedPreExistingRecords,
  verifyAllTablesEmpty,
  trackRecord,
} from './helpers/cleanup.js';

function uniqueTag() {
  return crypto.randomBytes(4).toString('hex').toLowerCase();
}

function buildApiPayload(tag, overrides = {}) {
  return {
    companyName: `  TechNova API ${tag}  `,
    fullName: `  Alice API ${tag}  `,
    email: `  Alice.API.${tag}@Example.Test  `,
    password: `  OpsFlow-HTTP-${tag}!  `,
    confirmPassword: `  OpsFlow-HTTP-${tag}!  `,
    acceptTerms: true,
    ...overrides,
  };
}

/**
 * Tracks created user, organization, and membership IDs deterministically:
 * 1. Captures user/organization IDs from HTTP body immediately BEFORE assertions.
 * 2. Performs narrowly scoped lookup using ONLY unique per-test identifiers (`emails`,
 *    `slugPrefixes`) so records committed even after unexpected controller/HTTP failures
 *    are still discovered and cleaned safely without ever touching unrelated records.
 * 3. Preserves and surfaces lookup errors after capturing every discovered ID.
 */
async function trackApiResponseRecords(
  prisma,
  responseBody,
  { emails = [], slugPrefixes = [] } = {}
) {
  const userIds = new Set();
  const organizationIds = new Set();

  const bodyUserId = responseBody?.data?.user?.id;
  const bodyOrganizationId = responseBody?.data?.organization?.id;

  if (typeof bodyOrganizationId === 'string' && bodyOrganizationId.length > 0) {
    organizationIds.add(bodyOrganizationId);
    trackRecord('organizations', bodyOrganizationId);
  }
  if (typeof bodyUserId === 'string' && bodyUserId.length > 0) {
    userIds.add(bodyUserId);
    trackRecord('users', bodyUserId);
  }

  const normalizedEmails = emails
    .filter((e) => typeof e === 'string' && e.length > 0)
    .map((e) => e.trim().toLowerCase());

  if (normalizedEmails.length > 0) {
    const matchedUsers = await prisma.user.findMany({
      where: { email: { in: normalizedEmails } },
      select: { id: true },
    });
    for (const user of matchedUsers) {
      userIds.add(user.id);
      trackRecord('users', user.id);
    }
  }

  for (const prefix of slugPrefixes) {
    if (typeof prefix !== 'string' || prefix.length === 0) continue;
    const matchedOrgs = await prisma.organization.findMany({
      where: { slug: { startsWith: prefix } },
      select: { id: true },
    });
    for (const org of matchedOrgs) {
      organizationIds.add(org.id);
      trackRecord('organizations', org.id);
    }
  }

  if (userIds.size > 0 || organizationIds.size > 0) {
    const memberships = await prisma.membership.findMany({
      where: {
        OR: [
          ...(userIds.size > 0 ? [{ userId: { in: Array.from(userIds) } }] : []),
          ...(organizationIds.size > 0
            ? [{ organizationId: { in: Array.from(organizationIds) } }]
            : []),
        ],
      },
      select: { id: true },
    });

    for (const membership of memberships) {
      trackRecord('memberships', membership.id);
    }
  }
}

describe('Registration HTTP API PostgreSQL Integration Tests (Milestone B4.7)', () => {
  let prisma;
  let testLimiter;
  let app;
  let pendingScope = { emails: [], slugPrefixes: [] };

  beforeAll(async () => {
    prisma = await setupTestDatabase();
    await verifyNoUnexpectedPreExistingRecords(prisma);
    testLimiter = createRateLimiter({
      name: 'integration-api-isolated',
      windowMs: 60000,
      limit: 50,
    });
    app = createApp({ registrationRateLimiter: testLimiter });
  });

  afterEach(async () => {
    const errors = [];
    try {
      await trackApiResponseRecords(prisma, null, pendingScope);
    } catch (err) {
      errors.push(err);
    } finally {
      pendingScope = { emails: [], slugPrefixes: [] };
      try {
        await cleanTrackedRecords(prisma);
      } catch (err) {
        errors.push(err);
      }
    }

    if (errors.length > 0) {
      throw new Error(errors.map((e) => e?.message || String(e)).join('\n'));
    }
  });

  afterAll(async () => {
    const errors = [];
    try {
      testLimiter?.shutdown?.();
      await cleanTrackedRecords(prisma);
      await verifyAllTablesEmpty(prisma);
    } catch (err) {
      errors.push(err);
    } finally {
      try {
        await disconnectDatabase();
      } catch (err) {
        errors.push(err);
      }
      try {
        await disconnectTestDatabase();
      } catch (err) {
        errors.push(err);
      }
    }

    if (errors.length > 0) {
      throw new Error(errors.map((e) => e?.message || String(e)).join('\n'));
    }
  });

  test('POST /api/auth/register creates 1 User, 1 Organization, 1 OWNER/ACTIVE Membership with real Argon2id hash and zero tokens/sessions', async () => {
    const tag = uniqueTag();
    const exactPassword = `  OpsFlow-HTTP-${tag}!  `;
    const email = `alice.api.${tag}@example.test`;
    pendingScope = { emails: [email], slugPrefixes: [`technova-api-${tag}`] };

    const res = await request(app)
      .post('/api/auth/register')
      .send(
        buildApiPayload(tag, {
          password: exactPassword,
          confirmPassword: exactPassword,
        })
      );

    await trackApiResponseRecords(prisma, res.body, {
      emails: [email],
      slugPrefixes: [`technova-api-${tag}`],
    });

    expect(res.headers['content-type']).toMatch(/json/);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      success: true,
      message: 'Registration successful.',
      data: {
        user: {
          id: expect.any(String),
          fullName: `Alice API ${tag}`,
          email,
          emailVerified: false,
        },
        organization: {
          id: expect.any(String),
          name: `TechNova API ${tag}`,
          slug: `technova-api-${tag}`,
        },
        membership: {
          role: MembershipRole.OWNER,
          status: MembershipStatus.ACTIVE,
        },
        nextAction: 'VERIFY_EMAIL',
      },
    });

    expect(res.body.data.user).not.toHaveProperty('passwordHash');
    expect(res.headers['set-cookie']).toBeUndefined();

    // Verify PostgreSQL records
    expect(await prisma.user.count()).toBe(1);
    expect(await prisma.organization.count()).toBe(1);
    expect(await prisma.membership.count()).toBe(1);

    const dbUser = await prisma.user.findUnique({ where: { id: res.body.data.user.id } });
    expect(dbUser).not.toBeNull();
    expect(dbUser.emailVerifiedAt).toBeNull();
    expect(dbUser.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await verifyPassword(dbUser.passwordHash, exactPassword)).toBe(true);

    // Ensure 1 EMAIL_VERIFICATION AuthToken was issued for the registered user and zero sessions/invitations exist
    expect(await prisma.session.count()).toBe(0);
    expect(await prisma.invitation.count()).toBe(0);
    const issuedTokens = await prisma.authToken.findMany({ where: { userId: dbUser.id } });
    expect(issuedTokens).toHaveLength(1);
    expect(issuedTokens[0].type).toBe('EMAIL_VERIFICATION');
    expect(issuedTokens[0].tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(issuedTokens[0].usedAt).toBeNull();
    expect(issuedTokens[0].revokedAt).toBeNull();
  });

  test('duplicate normalized email via HTTP returns exact 409 REGISTRATION_CONFLICT without partial records', async () => {
    const tag = uniqueTag();
    const normalizedEmail = `dup.api.${tag}@example.test`;
    pendingScope = {
      emails: [normalizedEmail],
      slugPrefixes: [`technova-api-${tag}`, `second-org-${tag}`],
    };

    const firstRes = await request(app)
      .post('/api/auth/register')
      .send(buildApiPayload(tag, { email: normalizedEmail }));

    await trackApiResponseRecords(prisma, firstRes.body, {
      emails: [normalizedEmail],
      slugPrefixes: [`technova-api-${tag}`, `second-org-${tag}`],
    });
    expect(firstRes.status).toBe(201);

    const secondRes = await request(app)
      .post('/api/auth/register')
      .send(
        buildApiPayload(tag, {
          companyName: `Second Org ${tag}`,
          email: `  DUP.API.${tag.toUpperCase()}@EXAMPLE.TEST  `,
        })
      );

    await trackApiResponseRecords(prisma, secondRes.body, {
      emails: [normalizedEmail],
      slugPrefixes: [`technova-api-${tag}`, `second-org-${tag}`],
    });

    expect(secondRes.status).toBe(409);
    expect(secondRes.body).toEqual({
      success: false,
      code: 'REGISTRATION_CONFLICT',
      message: 'Unable to complete registration.',
    });
    expect(secondRes.body.stack).toBeUndefined();

    // Only 1 user, 1 organization, and 1 membership should exist
    expect(await prisma.user.count()).toBe(1);
    expect(await prisma.organization.count()).toBe(1);
    expect(await prisma.membership.count()).toBe(1);
  });

  test('duplicate organization names via HTTP receive deterministic unique suffixed slugs', async () => {
    const tag = uniqueTag();
    const sharedCompany = `TechNova Shared ${tag}`;
    const email1 = `one.${tag}@example.test`;
    const email2 = `two.${tag}@example.test`;
    pendingScope = {
      emails: [email1, email2],
      slugPrefixes: [`technova-shared-${tag}`],
    };

    const res1 = await request(app)
      .post('/api/auth/register')
      .send(buildApiPayload(tag, { companyName: sharedCompany, email: email1 }));
    await trackApiResponseRecords(prisma, res1.body, {
      emails: [email1, email2],
      slugPrefixes: [`technova-shared-${tag}`],
    });
    expect(res1.status).toBe(201);

    const res2 = await request(app)
      .post('/api/auth/register')
      .send(buildApiPayload(tag, { companyName: sharedCompany, email: email2 }));
    await trackApiResponseRecords(prisma, res2.body, {
      emails: [email1, email2],
      slugPrefixes: [`technova-shared-${tag}`],
    });
    expect(res2.status).toBe(201);

    expect(res1.body.data.organization.slug).toBe(`technova-shared-${tag}`);
    expect(res2.body.data.organization.slug).toBe(`technova-shared-${tag}-2`);
    expect(await prisma.organization.count()).toBe(2);
  });

  test('invalid HTTP requests and special JSON properties return 400 and create zero database records across all 6 tables', async () => {
    const tag = uniqueTag();
    const email1 = `bad.${tag}@example.test`;
    pendingScope = {
      emails: [email1, `alice.api.${tag}@example.test`],
      slugPrefixes: [`technova-api-${tag}`],
    };

    const invalidRes = await request(app)
      .post('/api/auth/register')
      .send(
        buildApiPayload(tag, {
          email: 'bad-email',
          acceptTerms: false,
          role: 'OWNER',
        })
      );

    await trackApiResponseRecords(prisma, invalidRes.body, {
      emails: [email1, `alice.api.${tag}@example.test`],
      slugPrefixes: [`technova-api-${tag}`],
    });

    expect(invalidRes.status).toBe(400);
    expect(invalidRes.body.success).toBe(false);
    expect(invalidRes.body.code).toBe('VALIDATION_ERROR');
    expect(invalidRes.body.message).toBe('Please check your registration details.');
    expect(Array.isArray(invalidRes.body.errors)).toBe(true);

    // Password confirmation mismatch returns 400 without persisting records
    const mismatchRes = await request(app)
      .post('/api/auth/register')
      .send(
        buildApiPayload(tag, {
          email: email1,
          password: `OpsFlow-HTTP-${tag}!`,
          confirmPassword: `Mismatch-${tag}!`,
        })
      );
    await trackApiResponseRecords(prisma, mismatchRes.body, { emails: [email1] });
    expect(mismatchRes.status).toBe(400);
    expect(mismatchRes.body.code).toBe('VALIDATION_ERROR');

    const specialPropsPayload = `{"companyName":"TechNova API ${tag}","fullName":"Alice API ${tag}","email":"${email1}","password":"  OpsFlow-HTTP-${tag}!  ","confirmPassword":"  OpsFlow-HTTP-${tag}!  ","acceptTerms":true,"__proto__":{"polluted":true},"constructor":"bad","prototype":"bad"}`;
    const specialRes = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send(specialPropsPayload);

    await trackApiResponseRecords(prisma, specialRes.body, {
      emails: [email1],
      slugPrefixes: [`technova-api-${tag}`],
    });

    expect(specialRes.status).toBe(400);
    expect(specialRes.body).toEqual({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Please check your registration details.',
      errors: [{ field: 'body', message: 'Unexpected fields are not allowed.' }],
    });

    expect(await prisma.user.count()).toBe(0);
    expect(await prisma.organization.count()).toBe(0);
    expect(await prisma.membership.count()).toBe(0);
    expect(await prisma.session.count()).toBe(0);
    expect(await prisma.authToken.count()).toBe(0);
    expect(await prisma.invitation.count()).toBe(0);
  });

  test('B4.9 parser and content-type boundaries: malformed JSON (400), >100kb JSON (413), unsupported Content-Type (415), and sanitized 500 persist zero rows', async () => {
    const malformedRes = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send('{"companyName": invalidJson}');
    expect(malformedRes.status).toBe(400);
    expect(malformedRes.body).toEqual({
      success: false,
      message: 'Malformed JSON payload in request body',
    });

    const oversizedRes = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify(buildApiPayload(uniqueTag(), { companyName: 'A'.repeat(130 * 1024) })));
    expect(oversizedRes.status).toBe(413);
    expect(oversizedRes.body).toEqual({
      success: false,
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Request payload exceeds size limit',
    });

    const unsupportedCtRes = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'text/plain')
      .send('plain text payload');
    expect(unsupportedCtRes.status).toBe(415);
    expect(unsupportedCtRes.body).toEqual({
      success: false,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'Content-Type must be application/json.',
    });

    // Unexpected internal failure via injected failing service returns sanitized 500
    const errorApp = createApp({
      authRouter: createAuthRouter({
        registerOrganizationFn: jest.fn().mockRejectedValue(
          new Error('Simulated internal failure postgresql://secret@localhost/opsflow')
        ),
      }),
      registrationRateLimiter: createRateLimiter({
        name: 'integration-500-check',
        windowMs: 60000,
        limit: 10,
      }),
    });
    try {
      const errorRes = await request(errorApp)
        .post('/api/auth/register')
        .set('Content-Type', 'application/json')
        .send(buildApiPayload(uniqueTag()));
      expect(errorRes.status).toBe(500);
      expect(errorRes.body).toEqual({
        success: false,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected internal error occurred',
      });
    } finally {
      errorApp.locals?.registrationRateLimiter?.shutdown?.();
    }

    expect(await prisma.user.count()).toBe(0);
    expect(await prisma.organization.count()).toBe(0);
    expect(await prisma.membership.count()).toBe(0);
  });

  test('B4.9 default REGISTRATION_RATE_LIMIT allows 5 real PostgreSQL registrations and blocks 6th with HTTP 429', async () => {
    const defaultPolicyApp = createApp();
    const baseTag = uniqueTag();
    const createdEmails = [];
    const createdSlugPrefixes = [];

    for (let i = 1; i <= 6; i += 1) {
      const iterTag = `${baseTag}-${i}`;
      createdEmails.push(`alice.api.${iterTag}@example.test`);
      createdSlugPrefixes.push(`technova-api-${iterTag}`);
    }
    pendingScope = { emails: createdEmails, slugPrefixes: createdSlugPrefixes };

    try {
      for (let i = 1; i <= 5; i += 1) {
        const iterTag = `${baseTag}-${i}`;
        const res = await request(defaultPolicyApp)
          .post('/api/auth/register')
          .set('Content-Type', 'application/json')
          .send(buildApiPayload(iterTag));

        await trackApiResponseRecords(prisma, res.body, {
          emails: [createdEmails[i - 1]],
          slugPrefixes: [createdSlugPrefixes[i - 1]],
        });
        expect(res.status).toBe(201);
      }

      const sixthRes = await request(defaultPolicyApp)
        .post('/api/auth/register')
        .set('Content-Type', 'application/json')
        .send(buildApiPayload(`${baseTag}-6`));

      await trackApiResponseRecords(prisma, sixthRes.body, {
        emails: [createdEmails[5]],
        slugPrefixes: [createdSlugPrefixes[5]],
      });

      expect(sixthRes.status).toBe(429);
      expect(sixthRes.body).toEqual({
        success: false,
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests. Please try again later.',
      });
      expect(Number(sixthRes.headers['retry-after'])).toBeGreaterThan(0);
      expect(await prisma.user.count()).toBe(5);
      expect(await prisma.organization.count()).toBe(5);
      expect(await prisma.membership.count()).toBe(5);
    } finally {
      defaultPolicyApp.locals?.registrationRateLimiter?.shutdown?.();
    }
  });
});