import { jest } from '@jest/globals';
import { MembershipRole, MembershipStatus } from '@prisma/client';
import {
  REGISTRATION_LIMITS,
  REGISTRATION_NEXT_ACTIONS,
  REGISTRATION_ERROR_CODES,
  RegistrationError,
  classifyUniqueConstraintConflict,
  createRegistrationService,
} from '../src/services/registration.service.js';
import { PasswordError, PASSWORD_ERROR_CODES } from '../src/utils/password.js';
import { SlugError, SLUG_ERROR_CODES } from '../src/utils/slug.js';

const VALID_SYNTHETIC_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

function buildValidPayload(overrides = {}) {
  return {
    companyName: 'TechNova Solutions',
    fullName: 'Alice Johnson',
    email: 'alice@technova.example',
    password: '  Correct Horse 123!  ',
    confirmPassword: '  Correct Horse 123!  ',
    acceptTerms: true,
    ...overrides,
  };
}

function makePrisma7P2002Error({
  modelName,
  table,
  index,
  fields,
  originalCode = '23505',
  kind = 'UniqueConstraintViolation',
  rawMessage = 'Unique constraint violation',
} = {}) {
  const err = new Error(rawMessage);
  err.name = 'PrismaClientKnownRequestError';
  err.code = 'P2002';
  err.meta = {
    ...(modelName !== undefined ? { modelName } : {}),
    driverAdapterError: {
      name: 'DriverAdapterError',
      cause: {
        originalCode,
        originalMessage: rawMessage,
        kind,
        constraint: index ? { index } : fields ? { fields } : undefined,
        ...(table !== undefined ? { table } : {}),
      },
    },
  };
  return err;
}

function createMockPrismaHarness(customTxHandler = null) {
  const txClients = [];
  const outerCalls = {
    userCreate: jest.fn(),
    organizationCreate: jest.fn(),
    membershipCreate: jest.fn(),
  };

  const prismaClient = {
    user: { create: outerCalls.userCreate },
    organization: { create: outerCalls.organizationCreate },
    membership: { create: outerCalls.membershipCreate },
    $transaction: jest.fn(async (callback) => {
      const attemptIndex = txClients.length + 1;
      const tx = {
        attemptIndex,
        user: {
          create: jest.fn(async (args) => ({
            id: '11111111-1111-4111-8111-111111111111',
            fullName: args.data.fullName,
            email: args.data.email,
            emailVerifiedAt: args.data.emailVerifiedAt ?? null,
          })),
        },
        organization: {
          create: jest.fn(async (args) => ({
            id: '22222222-2222-4222-8222-222222222222',
            name: args.data.name,
            slug: args.data.slug,
          })),
        },
        membership: {
          create: jest.fn(async (args) => ({
            id: '33333333-3333-4333-8333-333333333333',
            role: args.data.role,
            status: args.data.status,
          })),
        },
        session: { create: jest.fn() },
        authToken: { create: jest.fn() },
        invitation: { create: jest.fn() },
      };

      if (customTxHandler) {
        customTxHandler(tx, attemptIndex);
      }

      txClients.push(tx);
      return await callback(tx);
    }),
  };

  return { prismaClient, txClients, outerCalls };
}

describe('OpsFlow Organization Registration Service Unit Tests (Milestone B4.6)', () => {
  describe('1. Successful Registration, Normalization & Safe Output Contract', () => {
    test('registers user, organization, and OWNER ACTIVE membership atomically and returns safe fields only', async () => {
      const { prismaClient, txClients, outerCalls } = createMockPrismaHarness();
      const callOrder = [];

      const hashPasswordFn = jest.fn(async () => {
        callOrder.push('HASH');
        return VALID_SYNTHETIC_HASH;
      });
      const origTx = prismaClient.$transaction;
      prismaClient.$transaction = jest.fn(async (cb) => {
        callOrder.push('TX');
        return origTx(cb);
      });

      const { registerOrganization } = createRegistrationService({
        prismaClient,
        hashPasswordFn,
      });

      const payload = buildValidPayload({
        companyName: '  TechNova Solutions  ',
        fullName: '  Alice Johnson  ',
        email: '  Alice.Johnson+Ops@TechNova.COM  ',
      });

      const result = await registerOrganization(payload);

      // Exact safe output contract
      expect(result).toEqual({
        user: {
          id: '11111111-1111-4111-8111-111111111111',
          fullName: 'Alice Johnson',
          email: 'alice.johnson+ops@technova.com',
          emailVerified: false,
        },
        organization: {
          id: '22222222-2222-4222-8222-222222222222',
          name: 'TechNova Solutions',
          slug: 'technova-solutions',
        },
        membership: {
          role: MembershipRole.OWNER,
          status: MembershipStatus.ACTIVE,
        },
        nextAction: REGISTRATION_NEXT_ACTIONS.VERIFY_EMAIL,
      });

      // Never exposes passwordHash or extra internal fields
      expect(result.user).not.toHaveProperty('passwordHash');
      expect(result.user).not.toHaveProperty('emailVerifiedAt');

      // Hashing occurred ONCE before transaction opened
      expect(hashPasswordFn).toHaveBeenCalledTimes(1);
      expect(hashPasswordFn).toHaveBeenCalledWith('  Correct Horse 123!  ');
      expect(callOrder).toEqual(['HASH', 'TX']);

      // All operations used transaction-scoped tx, NOT outer prismaClient
      expect(outerCalls.userCreate).not.toHaveBeenCalled();
      expect(outerCalls.organizationCreate).not.toHaveBeenCalled();
      expect(outerCalls.membershipCreate).not.toHaveBeenCalled();
      expect(txClients).toHaveLength(1);

      const tx = txClients[0];
      expect(tx.user.create).toHaveBeenCalledWith({
        data: {
          fullName: 'Alice Johnson',
          email: 'alice.johnson+ops@technova.com',
          passwordHash: VALID_SYNTHETIC_HASH,
          emailVerifiedAt: null,
        },
        select: {
          id: true,
          fullName: true,
          email: true,
          emailVerifiedAt: true,
        },
      });

      expect(tx.organization.create).toHaveBeenCalledWith({
        data: {
          name: 'TechNova Solutions',
          slug: 'technova-solutions',
        },
        select: {
          id: true,
          name: true,
          slug: true,
        },
      });

      expect(tx.membership.create).toHaveBeenCalledWith({
        data: {
          userId: '11111111-1111-4111-8111-111111111111',
          organizationId: '22222222-2222-4222-8222-222222222222',
          role: MembershipRole.OWNER,
          status: MembershipStatus.ACTIVE,
        },
        select: {
          role: true,
          status: true,
        },
      });

      // No sessions, tokens, or invitations created
      expect(tx.session.create).not.toHaveBeenCalled();
      expect(tx.authToken.create).not.toHaveBeenCalled();
      expect(tx.invitation.create).not.toHaveBeenCalled();
    });

    test('preserves exact password characters including spaces, case, and Unicode NFC/NFD', async () => {
      const { prismaClient } = createMockPrismaHarness();
      const hashPasswordFn = jest.fn().mockResolvedValue(VALID_SYNTHETIC_HASH);
      const { registerOrganization } = createRegistrationService({
        prismaClient,
        hashPasswordFn,
      });

      const exactPassword = '  \tCafé-OpsFlow-🔐-Naïve  ';
      await registerOrganization(
        buildValidPayload({
          password: exactPassword,
          confirmPassword: exactPassword,
        })
      );

      expect(hashPasswordFn).toHaveBeenCalledWith(exactPassword);
    });
  });

  describe('2. Service-Level Input Invariants & Rejection Rules', () => {
    const { prismaClient } = createMockPrismaHarness();
    const hashPasswordFn = jest.fn().mockResolvedValue(VALID_SYNTHETIC_HASH);
    const { registerOrganization } = createRegistrationService({
      prismaClient,
      hashPasswordFn,
    });

    beforeEach(() => {
      jest.clearAllMocks();
    });

    test.each([null, undefined, 'string', 123, true, ['array'], new Date()])(
      'rejects non-plain-object payload %p with VALIDATION_ERROR (400)',
      async (badPayload) => {
        await expect(registerOrganization(badPayload)).rejects.toMatchObject({
          name: 'RegistrationError',
          code: REGISTRATION_ERROR_CODES.VALIDATION_ERROR,
          statusCode: 400,
        });
        expect(hashPasswordFn).not.toHaveBeenCalled();
        expect(prismaClient.$transaction).not.toHaveBeenCalled();
      }
    );

    const unexpectedFieldCases = [
      { role: 'ADMIN' },
      { membershipRole: 'OWNER' },
      { status: 'ACTIVE' },
      { membershipStatus: 'SUSPENDED' },
      { userId: '00000000-0000-0000-0000-000000000001' },
      { organizationId: '00000000-0000-0000-0000-000000000002' },
      { id: '00000000-0000-0000-0000-000000000003' },
      { slug: 'custom-slug' },
      { emailVerified: true },
      { emailVerifiedAt: new Date().toISOString() },
      { passwordHash: VALID_SYNTHETIC_HASH },
      { extraUnknownField: 'value' },
    ];

    test.each(unexpectedFieldCases)(
      'rejects unexpected/privileged client-supplied fields %p with VALIDATION_ERROR (400)',
      async (extraField) => {
        await expect(
          registerOrganization(buildValidPayload(extraField))
        ).rejects.toMatchObject({
          name: 'RegistrationError',
          code: REGISTRATION_ERROR_CODES.VALIDATION_ERROR,
          statusCode: 400,
        });
        expect(hashPasswordFn).not.toHaveBeenCalled();
        expect(prismaClient.$transaction).not.toHaveBeenCalled();
      }
    );

    test('enforces companyName boundaries (2-150 Unicode code points after trim)', async () => {
      await expect(
        registerOrganization(buildValidPayload({ companyName: ' X ' }))
      ).rejects.toMatchObject({ code: REGISTRATION_ERROR_CODES.VALIDATION_ERROR, statusCode: 400 });

      await expect(
        registerOrganization(buildValidPayload({ companyName: 'A'.repeat(151) }))
      ).rejects.toMatchObject({ code: REGISTRATION_ERROR_CODES.VALIDATION_ERROR, statusCode: 400 });

      // 150 emoji code points (UTF-16 length 300, code points 150) should be accepted
      await expect(
        registerOrganization(buildValidPayload({ companyName: '🏢'.repeat(150) }))
      ).resolves.toHaveProperty('nextAction', 'VERIFY_EMAIL');
    });

    test('enforces fullName boundaries (2-100 Unicode code points after trim)', async () => {
      await expect(
        registerOrganization(buildValidPayload({ fullName: ' A ' }))
      ).rejects.toMatchObject({ code: REGISTRATION_ERROR_CODES.VALIDATION_ERROR, statusCode: 400 });

      await expect(
        registerOrganization(buildValidPayload({ fullName: 'B'.repeat(101) }))
      ).rejects.toMatchObject({ code: REGISTRATION_ERROR_CODES.VALIDATION_ERROR, statusCode: 400 });

      await expect(
        registerOrganization(buildValidPayload({ fullName: '🧑'.repeat(100) }))
      ).resolves.toHaveProperty('nextAction', 'VERIFY_EMAIL');
    });

    test('validates email format and 254-character maximum', async () => {
      const invalidEmails = [
        '',
        '   ',
        'plainaddress',
        '@missinglocal.com',
        'user@',
        'user@localhost',
        'user@domain.c',
        'user name@domain.com',
        'user..dot@domain.com',
        '.user@domain.com',
        'user.@domain.com',
        'user@sub..domain.com',
        `${'a'.repeat(65)}@domain.com`,
        `${'a'.repeat(60)}@${'b'.repeat(190)}.com`, // > 254 chars
        12345,
      ];

      for (const badEmail of invalidEmails) {
        await expect(
          registerOrganization(buildValidPayload({ email: badEmail }))
        ).rejects.toMatchObject({
          code: REGISTRATION_ERROR_CODES.VALIDATION_ERROR,
          statusCode: 400,
        });
      }
    });

    test('enforces password length in Unicode code points (8-128) without counting UTF-16 surrogates doubly', async () => {
      // 7 emojis = 14 UTF-16 code units, but only 7 Unicode code points -> MUST BE REJECTED
      const sevenEmojis = '🔐'.repeat(7);
      await expect(
        registerOrganization(
          buildValidPayload({ password: sevenEmojis, confirmPassword: sevenEmojis })
        )
      ).rejects.toMatchObject({ code: REGISTRATION_ERROR_CODES.VALIDATION_ERROR, statusCode: 400 });

      // 8 emojis = 8 Unicode code points -> MUST SUCCEED
      const eightEmojis = '🔐'.repeat(8);
      await expect(
        registerOrganization(
          buildValidPayload({ password: eightEmojis, confirmPassword: eightEmojis })
        )
      ).resolves.toHaveProperty('nextAction', 'VERIFY_EMAIL');

      // 128 emojis = 128 Unicode code points -> MUST SUCCEED
      const maxEmojis = '🔐'.repeat(128);
      await expect(
        registerOrganization(
          buildValidPayload({ password: maxEmojis, confirmPassword: maxEmojis })
        )
      ).resolves.toHaveProperty('nextAction', 'VERIFY_EMAIL');

      // 129 emojis -> MUST BE REJECTED
      const overMaxEmojis = '🔐'.repeat(129);
      await expect(
        registerOrganization(
          buildValidPayload({ password: overMaxEmojis, confirmPassword: overMaxEmojis })
        )
      ).rejects.toMatchObject({ code: REGISTRATION_ERROR_CODES.VALIDATION_ERROR, statusCode: 400 });
    });

    test('rejects malformed Unicode (unpaired surrogates) and PostgreSQL NUL characters in persisted text fields', async () => {
      const badUnicode = 'Acme\uD800Corp';
      await expect(
        registerOrganization(buildValidPayload({ companyName: badUnicode }))
      ).rejects.toMatchObject({ code: REGISTRATION_ERROR_CODES.VALIDATION_ERROR, statusCode: 400 });

      await expect(
        registerOrganization(buildValidPayload({ fullName: badUnicode }))
      ).rejects.toMatchObject({ code: REGISTRATION_ERROR_CODES.VALIDATION_ERROR, statusCode: 400 });

      await expect(
        registerOrganization(buildValidPayload({ email: `alice\uDFFF@technova.example` }))
      ).rejects.toMatchObject({ code: REGISTRATION_ERROR_CODES.VALIDATION_ERROR, statusCode: 400 });

      const badPassword = 'ValidPass\uD800123';
      await expect(
        registerOrganization(
          buildValidPayload({ password: badPassword, confirmPassword: badPassword })
        )
      ).rejects.toMatchObject({ code: REGISTRATION_ERROR_CODES.VALIDATION_ERROR, statusCode: 400 });

      // Persisted NUL bytes
      await expect(
        registerOrganization(buildValidPayload({ companyName: 'Acme\0Corp' }))
      ).rejects.toMatchObject({ code: REGISTRATION_ERROR_CODES.VALIDATION_ERROR, statusCode: 400 });

      await expect(
        registerOrganization(buildValidPayload({ fullName: 'Alice\0User' }))
      ).rejects.toMatchObject({ code: REGISTRATION_ERROR_CODES.VALIDATION_ERROR, statusCode: 400 });

      await expect(
        registerOrganization(buildValidPayload({ email: 'alice\0@technova.example' }))
      ).rejects.toMatchObject({ code: REGISTRATION_ERROR_CODES.VALIDATION_ERROR, statusCode: 400 });
    });

    test('rejects password confirmation mismatch (including whitespace or case differences)', async () => {
      await expect(
        registerOrganization(
          buildValidPayload({
            password: 'MySecretPassword',
            confirmPassword: 'MySecretPassword ',
          })
        )
      ).rejects.toMatchObject({ code: REGISTRATION_ERROR_CODES.VALIDATION_ERROR, statusCode: 400 });
    });

    test.each([false, 'true', 1, 0, null, undefined])(
      'rejects non-strictly-true acceptTerms (%p) with VALIDATION_ERROR (400)',
      async (badTerms) => {
        await expect(
          registerOrganization(buildValidPayload({ acceptTerms: badTerms }))
        ).rejects.toMatchObject({ code: REGISTRATION_ERROR_CODES.VALIDATION_ERROR, statusCode: 400 });
      }
    );
  });

  describe('3. Unique Constraint Classification, Retries & Hashing Placement', () => {
    test('duplicate email P2002 throws REGISTRATION_CONFLICT (409) immediately WITHOUT retrying', async () => {
      const { prismaClient, txClients } = createMockPrismaHarness((tx) => {
        tx.user.create = jest.fn().mockRejectedValue(
          makePrisma7P2002Error({
            modelName: 'User',
            table: 'users',
            index: 'uq_users_email',
            rawMessage: 'duplicate key value violates unique constraint "uq_users_email" for alice@technova.example',
          })
        );
      });

      const hashPasswordFn = jest.fn().mockResolvedValue(VALID_SYNTHETIC_HASH);
      const { registerOrganization } = createRegistrationService({
        prismaClient,
        hashPasswordFn,
      });

      let caught;
      try {
        await registerOrganization(buildValidPayload());
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(RegistrationError);
      expect(caught.code).toBe(REGISTRATION_ERROR_CODES.REGISTRATION_CONFLICT);
      expect(caught.statusCode).toBe(409);
      expect(caught.message).not.toContain('alice@technova.example');
      expect(caught.message).not.toContain('uq_users_email');

      expect(prismaClient.$transaction).toHaveBeenCalledTimes(1);
      expect(txClients[0].organization.create).not.toHaveBeenCalled();
      expect(txClients[0].membership.create).not.toHaveBeenCalled();
    });

    test('slug collision retries in fresh transactions while reusing the single password hash', async () => {
      const attemptedSlugs = [];
      const { prismaClient, txClients } = createMockPrismaHarness((tx, attemptIndex) => {
        tx.organization.create = jest.fn(async (args) => {
          attemptedSlugs.push(args.data.slug);
          if (attemptIndex <= 3) {
            throw makePrisma7P2002Error({
              modelName: 'Organization',
              table: 'organizations',
              index: 'uq_organizations_slug',
              rawMessage: `duplicate key value violates unique constraint "uq_organizations_slug"`,
            });
          }
          return {
            id: '22222222-2222-4222-8222-222222222224',
            name: args.data.name,
            slug: args.data.slug,
          };
        });
      });

      const hashPasswordFn = jest.fn().mockResolvedValue(VALID_SYNTHETIC_HASH);
      const { registerOrganization } = createRegistrationService({
        prismaClient,
        hashPasswordFn,
      });

      const result = await registerOrganization(buildValidPayload());

      expect(result.organization.slug).toBe('technova-solutions-4');
      expect(attemptedSlugs).toEqual([
        'technova-solutions',
        'technova-solutions-2',
        'technova-solutions-3',
        'technova-solutions-4',
      ]);

      // Password hashed EXACTLY ONCE despite 4 transaction attempts
      expect(hashPasswordFn).toHaveBeenCalledTimes(1);
      // 4 fresh transactions opened
      expect(prismaClient.$transaction).toHaveBeenCalledTimes(4);
      expect(txClients).toHaveLength(4);

      // Every retry transaction reused the exact same passwordHash
      for (const tx of txClients) {
        expect(tx.user.create).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({ passwordHash: VALID_SYNTHETIC_HASH }),
          })
        );
      }
      // Failed transactions 1-3 never called membership.create
      expect(txClients[0].membership.create).not.toHaveBeenCalled();
      expect(txClients[1].membership.create).not.toHaveBeenCalled();
      expect(txClients[2].membership.create).not.toHaveBeenCalled();
      // Attempt 4 succeeded
      expect(txClients[3].membership.create).toHaveBeenCalledTimes(1);
    });

    test('retry exhaustion after exactly 10 attempts throws sanitized REGISTRATION_CONFLICT (409)', async () => {
      const attemptedSlugs = [];
      const { prismaClient } = createMockPrismaHarness((tx) => {
        tx.organization.create = jest.fn(async (args) => {
          attemptedSlugs.push(args.data.slug);
          throw makePrisma7P2002Error({
            modelName: 'Organization',
            table: 'organizations',
            index: 'uq_organizations_slug',
          });
        });
      });

      const hashPasswordFn = jest.fn().mockResolvedValue(VALID_SYNTHETIC_HASH);
      const { registerOrganization } = createRegistrationService({
        prismaClient,
        hashPasswordFn,
      });

      await expect(registerOrganization(buildValidPayload())).rejects.toMatchObject({
        name: 'RegistrationError',
        code: REGISTRATION_ERROR_CODES.REGISTRATION_CONFLICT,
        statusCode: 409,
      });

      expect(REGISTRATION_LIMITS.maxSlugAttempts).toBe(10);
      expect(prismaClient.$transaction).toHaveBeenCalledTimes(10);
      expect(hashPasswordFn).toHaveBeenCalledTimes(1);
      expect(attemptedSlugs).toEqual([
        'technova-solutions',
        'technova-solutions-2',
        'technova-solutions-3',
        'technova-solutions-4',
        'technova-solutions-5',
        'technova-solutions-6',
        'technova-solutions-7',
        'technova-solutions-8',
        'technova-solutions-9',
        'technova-solutions-10',
      ]);
    });

    test('unknown unique constraints and P2002 without reliable metadata are NOT retried as slug collisions', async () => {
      // Case A: P2002 on unknown constraint during ORGANIZATION_CREATE
      const { prismaClient: prismaA } = createMockPrismaHarness((tx) => {
        tx.organization.create = jest.fn().mockRejectedValue(
          makePrisma7P2002Error({
            modelName: 'Organization',
            table: 'organizations',
            index: 'uq_organizations_some_other_col',
            rawMessage: 'uq_organizations_slug mentioned misleadingly in raw message',
          })
        );
      });

      const svcA = createRegistrationService({
        prismaClient: prismaA,
        hashPasswordFn: jest.fn().mockResolvedValue(VALID_SYNTHETIC_HASH),
      });

      await expect(svcA.registerOrganization(buildValidPayload())).rejects.toMatchObject({
        code: REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
        statusCode: 500,
      });
      expect(prismaA.$transaction).toHaveBeenCalledTimes(1);

      // Case B: P2002 with uq_organizations_slug somehow thrown during USER_CREATE stage
      const { prismaClient: prismaB } = createMockPrismaHarness((tx) => {
        tx.user.create = jest.fn().mockRejectedValue(
          makePrisma7P2002Error({
            modelName: 'Organization',
            table: 'organizations',
            index: 'uq_organizations_slug',
          })
        );
      });

      const svcB = createRegistrationService({
        prismaClient: prismaB,
        hashPasswordFn: jest.fn().mockResolvedValue(VALID_SYNTHETIC_HASH),
      });

      await expect(svcB.registerOrganization(buildValidPayload())).rejects.toMatchObject({
        code: REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR,
        statusCode: 500,
      });
      expect(prismaB.$transaction).toHaveBeenCalledTimes(1);

      // Direct unit check on classifyUniqueConstraintConflict
      const slugErr = makePrisma7P2002Error({
        modelName: 'Organization',
        table: 'organizations',
        index: 'uq_organizations_slug',
      });
      expect(classifyUniqueConstraintConflict(slugErr, 'ORGANIZATION_CREATE')).toBe('SLUG_CONFLICT');
      expect(classifyUniqueConstraintConflict(slugErr, 'USER_CREATE')).toBeNull();
      expect(classifyUniqueConstraintConflict(slugErr, 'MEMBERSHIP_CREATE')).toBeNull();
    });
  });

  describe('4. Database Stage Failures, Dependency Errors & Error Sanitization', () => {
    test('user, organization, and membership stage failures throw sanitized 500 without retries', async () => {
      const stages = ['USER', 'ORG', 'MEMBERSHIP'];
      for (const stage of stages) {
        const sensitiveDbError = new Error(
          `postgresql://opsflow_app:SuperSecret@localhost:5432/opsflow_dev INSERT INTO ${stage}`
        );
        const { prismaClient } = createMockPrismaHarness((tx) => {
          if (stage === 'USER') tx.user.create = jest.fn().mockRejectedValue(sensitiveDbError);
          if (stage === 'ORG') tx.organization.create = jest.fn().mockRejectedValue(sensitiveDbError);
          if (stage === 'MEMBERSHIP') {
            tx.membership.create = jest.fn().mockRejectedValue(sensitiveDbError);
          }
        });

        const { registerOrganization } = createRegistrationService({
          prismaClient,
          hashPasswordFn: jest.fn().mockResolvedValue(VALID_SYNTHETIC_HASH),
        });

        let caught;
        try {
          await registerOrganization(buildValidPayload());
        } catch (err) {
          caught = err;
        }

        expect(caught).toBeInstanceOf(RegistrationError);
        expect(caught.code).toBe(REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR);
        expect(caught.statusCode).toBe(500);
        expect(caught.message).toBe('Unable to complete registration due to an internal error');
        expect(caught.message).not.toContain('SuperSecret');
        expect(caught.message).not.toContain('opsflow_dev');
        expect(caught.message).not.toContain('INSERT');
        expect(prismaClient.$transaction).toHaveBeenCalledTimes(1);
      }
    });

    test('hashing failure aborts cleanly before transaction and sanitizes raw library error', async () => {
      const { prismaClient } = createMockPrismaHarness();
      const hashPasswordFn = jest
        .fn()
        .mockRejectedValue(
          new PasswordError(PASSWORD_ERROR_CODES.HASHING_FAILED, 'Sensitive raw internal detail', 500)
        );

      const { registerOrganization } = createRegistrationService({
        prismaClient,
        hashPasswordFn,
      });

      let caught;
      try {
        await registerOrganization(buildValidPayload());
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(RegistrationError);
      expect(caught.code).toBe(REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR);
      expect(caught.statusCode).toBe(500);
      expect(caught.message).not.toContain('Sensitive raw internal detail');
      expect(prismaClient.$transaction).not.toHaveBeenCalled();
    });

    test('slug utility failure is sanitized without opening transactions', async () => {
      const { prismaClient } = createMockPrismaHarness();
      const { registerOrganization } = createRegistrationService({
        prismaClient,
        hashPasswordFn: jest.fn().mockResolvedValue(VALID_SYNTHETIC_HASH),
        generateBaseSlugFn: jest.fn(() => {
          throw new SlugError(SLUG_ERROR_CODES.GENERATION_FAILED, 'Raw internal slug leak', 500);
        }),
      });

      let caught;
      try {
        await registerOrganization(buildValidPayload());
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(RegistrationError);
      expect(caught.code).toBe(REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR);
      expect(caught.message).not.toContain('Raw internal slug leak');
      expect(prismaClient.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('5. Corrective Review Patch: Dependency Sanitization, Strict P2002 Classification & Bounded Retries', () => {
    test('sanitizes synthetic sensitive RegistrationError instances thrown by any injected dependency', async () => {
      const sensitiveSecret = 'SENSITIVE-CREDENTIAL-LEAK-xyz123';
      const poisonedError = new RegistrationError(
        REGISTRATION_ERROR_CODES.VALIDATION_ERROR,
        `Leaked internal secret: ${sensitiveSecret}`,
        400
      );

      const dependencyCases = [
        {
          name: 'generateBaseSlugFn',
          deps: {
            generateBaseSlugFn: jest.fn(() => {
              throw poisonedError;
            }),
          },
        },
        {
          name: 'isValidSlugFn',
          deps: {
            isValidSlugFn: jest.fn(() => {
              throw poisonedError;
            }),
          },
        },
        {
          name: 'hashPasswordFn',
          deps: {
            hashPasswordFn: jest.fn().mockRejectedValue(poisonedError),
          },
        },
        {
          name: 'generateSlugCandidateFn',
          deps: {
            hashPasswordFn: jest.fn().mockResolvedValue(VALID_SYNTHETIC_HASH),
            generateSlugCandidateFn: jest.fn(() => {
              throw poisonedError;
            }),
          },
        },
        {
          name: 'prismaClient.$transaction',
          deps: {
            hashPasswordFn: jest.fn().mockResolvedValue(VALID_SYNTHETIC_HASH),
            prismaClient: {
              $transaction: jest.fn().mockRejectedValue(poisonedError),
            },
          },
        },
      ];

      for (const testCase of dependencyCases) {
        const { prismaClient } = createMockPrismaHarness();
        const { registerOrganization } = createRegistrationService({
          prismaClient,
          ...testCase.deps,
        });

        let caught = null;
        try {
          await registerOrganization(buildValidPayload());
        } catch (err) {
          caught = err;
        }

        expect(caught).toBeInstanceOf(RegistrationError);
        expect(caught.code).toBe(REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR);
        expect(caught.statusCode).toBe(500);
        expect(caught.message).toBe('Unable to complete registration due to an internal error');
        expect(caught.message).not.toContain(sensitiveSecret);
      }
    });

    test('strictly rejects missing, incomplete, contradictory, unknown-index, and wrong-stage P2002 metadata', () => {
      // 1. Missing meta / missing driverAdapterError
      expect(classifyUniqueConstraintConflict({ code: 'P2002' }, 'USER_CREATE')).toBeNull();
      expect(
        classifyUniqueConstraintConflict(
          { code: 'P2002', meta: { modelName: 'User', target: ['email'] } },
          'USER_CREATE'
        )
      ).toBeNull();

      // 2. Wrong/contradictory modelName or table
      expect(
        classifyUniqueConstraintConflict(
          makePrisma7P2002Error({
            modelName: 'Organization',
            table: 'users',
            index: 'uq_users_email',
          }),
          'USER_CREATE'
        )
      ).toBeNull();

      expect(
        classifyUniqueConstraintConflict(
          makePrisma7P2002Error({
            modelName: 'User',
            table: 'organizations',
            index: 'uq_users_email',
          }),
          'USER_CREATE'
        )
      ).toBeNull();

      expect(
        classifyUniqueConstraintConflict(
          makePrisma7P2002Error({
            modelName: undefined,
            table: 'organizations',
            index: 'uq_organizations_slug',
          }),
          'ORGANIZATION_CREATE'
        )
      ).toBeNull();

      // 3. Contradictory driverAdapterError kind / originalCode
      expect(
        classifyUniqueConstraintConflict(
          makePrisma7P2002Error({
            modelName: 'Organization',
            table: 'organizations',
            index: 'uq_organizations_slug',
            kind: 'ForeignKeyConstraintViolation',
          }),
          'ORGANIZATION_CREATE'
        )
      ).toBeNull();

      expect(
        classifyUniqueConstraintConflict(
          makePrisma7P2002Error({
            modelName: 'Organization',
            table: 'organizations',
            index: 'uq_organizations_slug',
            originalCode: '23503',
          }),
          'ORGANIZATION_CREATE'
        )
      ).toBeNull();

      // 4. Unexpected explicit index MUST NOT be overridden by matching fields or meta.target fallback
      const mismatchedIndexWithFields = {
        code: 'P2002',
        meta: {
          modelName: 'Organization',
          target: ['slug'],
          driverAdapterError: {
            cause: {
              kind: 'UniqueConstraintViolation',
              originalCode: '23505',
              table: 'organizations',
              constraint: {
                index: 'uq_organizations_unexpected',
                fields: ['slug'],
              },
            },
          },
        },
      };
      expect(
        classifyUniqueConstraintConflict(mismatchedIndexWithFields, 'ORGANIZATION_CREATE')
      ).toBeNull();

      // 5. Wrong transaction stage
      const validEmailErr = makePrisma7P2002Error({
        modelName: 'User',
        table: 'users',
        index: 'uq_users_email',
      });
      expect(classifyUniqueConstraintConflict(validEmailErr, 'USER_CREATE')).toBe('EMAIL_CONFLICT');
      expect(classifyUniqueConstraintConflict(validEmailErr, 'ORGANIZATION_CREATE')).toBeNull();
      expect(classifyUniqueConstraintConflict(validEmailErr, 'MEMBERSHIP_CREATE')).toBeNull();

      const validSlugErr = makePrisma7P2002Error({
        modelName: 'Organization',
        table: 'organizations',
        index: 'uq_organizations_slug',
      });
      expect(classifyUniqueConstraintConflict(validSlugErr, 'ORGANIZATION_CREATE')).toBe('SLUG_CONFLICT');
      expect(classifyUniqueConstraintConflict(validSlugErr, 'USER_CREATE')).toBeNull();
      expect(classifyUniqueConstraintConflict(validSlugErr, 'MEMBERSHIP_CREATE')).toBeNull();
    });

    test('permits valid smaller maxSlugAttempts overrides (1..10) and rejects invalid or >10 overrides', async () => {
      // Valid smaller override: 3 attempts
      const { prismaClient } = createMockPrismaHarness((tx) => {
        tx.organization.create = jest.fn().mockRejectedValue(
          makePrisma7P2002Error({
            modelName: 'Organization',
            table: 'organizations',
            index: 'uq_organizations_slug',
          })
        );
      });
      const hashPasswordFn = jest.fn().mockResolvedValue(VALID_SYNTHETIC_HASH);
      const boundedSvc = createRegistrationService({
        prismaClient,
        hashPasswordFn,
        maxSlugAttempts: 3,
      });

      await expect(boundedSvc.registerOrganization(buildValidPayload())).rejects.toMatchObject({
        code: REGISTRATION_ERROR_CODES.REGISTRATION_CONFLICT,
        statusCode: 409,
      });
      expect(prismaClient.$transaction).toHaveBeenCalledTimes(3);
      expect(hashPasswordFn).toHaveBeenCalledTimes(1);

      // Valid boundary overrides 1 and 10 succeed creation
      expect(() => createRegistrationService({ maxSlugAttempts: 1 })).not.toThrow();
      expect(() => createRegistrationService({ maxSlugAttempts: 10 })).not.toThrow();

      // Invalid overrides (> 10, <= 0, float, NaN, non-number) fail fast
      for (const badOverride of [11, 100, 0, -1, 1.5, NaN, Infinity, '3', null]) {
        expect(() => createRegistrationService({ maxSlugAttempts: badOverride })).toThrow(
          RegistrationError
        );
      }
    });
  });
});
