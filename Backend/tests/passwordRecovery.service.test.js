import crypto from 'crypto';
import { jest } from '@jest/globals';
import {
  PASSWORD_RESET_TOKEN_TTL_MS,
  PASSWORD_RESET_TOKEN_TYPE,
  PASSWORD_RECOVERY_ERROR_CODES,
  GENERIC_INVALID_RESET_TOKEN_MESSAGE,
  PasswordRecoveryError,
  InvalidResetTokenError,
  createPasswordRecoveryService,
} from '../src/services/passwordRecovery.service.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID_2 = '22222222-2222-4222-8222-222222222222';
const TOKEN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function deterministicSha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function makeHexToken(char = 'a') {
  return char.repeat(64);
}

/**
 * Builds an isolated, deterministic in-memory Prisma double with full call-order
 * and transaction-rollback simulation for unit testing without a live DB.
 */
function createPrismaDouble(initialState = {}) {
  const state = {
    users: new Map(
      initialState.users || [
        [
          USER_ID,
          {
            id: USER_ID,
            email: 'alice@example.com',
            fullName: 'Alice Developer',
            passwordHash: '$argon2id$old-hash',
            isActive: true,
          },
        ],
      ]
    ),
    authTokens: new Map(initialState.authTokens || []),
    sessions: new Map(initialState.sessions || []),
  };

  const callOrder = [];
  let tokenSeq = 1;

  function makeDelegates(targetState, isTx = false) {
    const prefix = isTx ? 'tx' : 'prisma';

    const $queryRaw = jest.fn(async (strings, ...values) => {
      callOrder.push(`${prefix}.$queryRaw`);
      const sql = Array.isArray(strings) ? strings.join('?') : String(strings);
      if (sql.includes('FROM "users"') && sql.includes('FOR UPDATE')) {
        const requestedId = values[0];
        const user = targetState.users.get(requestedId);
        return user ? [{ id: user.id }] : [];
      }
      return [];
    });

    const user = {
      findUnique: jest.fn(async ({ where, select }) => {
        callOrder.push(`${prefix}.user.findUnique`);
        let found = null;
        if (where.id !== undefined) {
          found = targetState.users.get(where.id) || null;
        } else if (where.email !== undefined) {
          for (const row of targetState.users.values()) {
            if (row.email === where.email) {
              found = row;
              break;
            }
          }
        }
        if (!found) return null;
        if (!select) return { ...found };
        const picked = {};
        for (const [k, v] of Object.entries(select)) {
          if (v) picked[k] = found[k];
        }
        return picked;
      }),

      update: jest.fn(async ({ where, data }) => {
        callOrder.push(`${prefix}.user.update`);
        const existing = targetState.users.get(where.id);
        if (!existing) {
          throw new Error(`User ${where.id} not found`);
        }
        const updated = { ...existing, ...data };
        targetState.users.set(where.id, updated);
        return { ...updated };
      }),
    };

    const session = {
      updateMany: jest.fn(async ({ where, data }) => {
        callOrder.push(`${prefix}.session.updateMany`);
        let count = 0;
        for (const [id, row] of targetState.sessions.entries()) {
          if (where.userId !== undefined && row.userId !== where.userId) continue;
          if (where.revokedAt === null && row.revokedAt !== null) continue;
          if (where.expiresAt?.gt instanceof Date && !(row.expiresAt > where.expiresAt.gt)) {
            continue;
          }
          targetState.sessions.set(id, { ...row, ...data });
          count += 1;
        }
        return { count };
      }),
    };

    const authToken = {
      findUnique: jest.fn(async ({ where }) => {
        callOrder.push(`${prefix}.authToken.findUnique`);
        for (const row of targetState.authTokens.values()) {
          if (where.tokenHash && row.tokenHash === where.tokenHash) {
            const associatedUser = targetState.users.get(row.userId) || null;
            return {
              ...row,
              user: associatedUser ? { id: associatedUser.id } : null,
            };
          }
        }
        return null;
      }),

      updateMany: jest.fn(async ({ where, data }) => {
        callOrder.push(`${prefix}.authToken.updateMany`);
        let count = 0;

        for (const [id, row] of targetState.authTokens.entries()) {
          if (typeof where.id === 'string' && row.id !== where.id) continue;
          if (where.id?.not !== undefined && row.id === where.id.not) continue;
          if (where.userId !== undefined && row.userId !== where.userId) continue;
          if (where.tokenHash !== undefined && row.tokenHash !== where.tokenHash) continue;
          if (where.type !== undefined && row.type !== where.type) continue;
          if (where.usedAt === null && row.usedAt !== null) continue;
          if (where.revokedAt === null && row.revokedAt !== null) continue;
          if (where.expiresAt?.gt instanceof Date && !(row.expiresAt > where.expiresAt.gt)) {
            continue;
          }

          targetState.authTokens.set(id, {
            ...row,
            ...data,
          });
          count += 1;
        }

        return { count };
      }),

      create: jest.fn(async ({ data }) => {
        callOrder.push(`${prefix}.authToken.create`);
        const id = data.id || `00000000-0000-4000-8000-${String(tokenSeq++).padStart(12, '0')}`;
        const record = {
          id,
          userId: data.userId,
          tokenHash: data.tokenHash,
          type: data.type,
          expiresAt: data.expiresAt,
          usedAt: data.usedAt ?? null,
          revokedAt: data.revokedAt ?? null,
          createdAt: data.createdAt ?? new Date(),
        };
        targetState.authTokens.set(id, record);
        return { ...record };
      }),
    };

    return { $queryRaw, user, session, authToken };
  }

  const rootDelegates = makeDelegates(state, false);
  let lastTxDelegates = null;

  const prisma = {
    ...rootDelegates,
    $transaction: jest.fn(async (callback) => {
      callOrder.push('prisma.$transaction');
      // Snapshot state to simulate ACID rollback on error
      const txState = {
        users: new Map(
          Array.from(state.users.entries(), ([k, v]) => [k, { ...v }])
        ),
        authTokens: new Map(
          Array.from(state.authTokens.entries(), ([k, v]) => [k, { ...v }])
        ),
        sessions: new Map(
          Array.from(state.sessions.entries(), ([k, v]) => [k, { ...v }])
        ),
      };

      const txDelegates = makeDelegates(txState, true);
      lastTxDelegates = txDelegates;

      const result = await callback(txDelegates);

      // Commit txState back to root state only on success
      state.users = txState.users;
      state.authTokens = txState.authTokens;
      state.sessions = txState.sessions;

      return result;
    }),
  };

  return {
    prisma,
    state,
    callOrder,
    getLastTx: () => lastTxDelegates,
  };
}

describe('Password Recovery Token Lifecycle Service (Unit Tests — B7.3)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('1. Dependency Injection & Configuration Validation', () => {
    test('rejects missing or invalid injected dependencies', () => {
      const { prisma } = createPrismaDouble();
      const generateToken = () => makeHexToken('a');
      const hashToken = deterministicSha256;

      expect(() => createPasswordRecoveryService()).toThrow(PasswordRecoveryError);
      expect(() =>
        createPasswordRecoveryService({ prisma: {}, generateToken, hashToken })
      ).toThrow(PasswordRecoveryError);
      expect(() =>
        createPasswordRecoveryService({ prisma, generateToken: 'nope', hashToken })
      ).toThrow(PasswordRecoveryError);
      expect(() =>
        createPasswordRecoveryService({ prisma, generateToken, hashToken: null })
      ).toThrow(PasswordRecoveryError);
      expect(() =>
        createPasswordRecoveryService({ prisma, generateToken, hashToken, now: 'bad-clock' })
      ).toThrow(PasswordRecoveryError);
    });

    test('rejects invalid clock return values during operations', async () => {
      const { prisma } = createPrismaDouble();
      const service = createPasswordRecoveryService({
        prisma,
        generateToken: () => makeHexToken('a'),
        hashToken: deterministicSha256,
        now: () => new Date('invalid-date'),
      });

      await expect(service.issuePasswordResetToken(USER_ID)).rejects.toMatchObject({
        code: PASSWORD_RECOVERY_ERROR_CODES.INVALID_CONFIGURATION,
      });

      await expect(
        service.validateAndConsumePasswordResetToken(makeHexToken('a'))
      ).rejects.toMatchObject({
        code: PASSWORD_RECOVERY_ERROR_CODES.INVALID_CONFIGURATION,
      });
    });
  });

  describe('2. Token Issuance (issuePasswordResetToken)', () => {
    test('issues a valid token with exact 15-minute expiry, lets model generate createdAt, persists only digest, and returns only rawToken + expiresAt', async () => {
      const fixedNow = new Date(Date.now() + 5_000);
      const rawToken = makeHexToken('1');
      const expectedDigest = deterministicSha256(rawToken);

      const { prisma, state, getLastTx } = createPrismaDouble();
      const generateToken = jest.fn(() => rawToken);
      const hashToken = jest.fn(deterministicSha256);

      const service = createPasswordRecoveryService({
        prisma,
        generateToken,
        hashToken,
        now: () => fixedNow,
      });

      const result = await service.issuePasswordResetToken(USER_ID);
      const expectedExpiresAt = new Date(fixedNow.getTime() + 900_000);

      expect(result).toEqual({
        rawToken,
        expiresAt: expectedExpiresAt,
      });
      expect(PASSWORD_RESET_TOKEN_TTL_MS).toBe(900_000);
      expect(result).not.toHaveProperty('tokenHash');
      expect(result).not.toHaveProperty('digest');
      expect(JSON.stringify(result)).not.toContain(expectedDigest);

      expect(generateToken).toHaveBeenCalledTimes(1);
      expect(hashToken).toHaveBeenCalledTimes(1);
      expect(hashToken).toHaveBeenCalledWith(rawToken);

      const tx = getLastTx();
      expect(tx.authToken.create).toHaveBeenCalledWith({
        data: {
          userId: USER_ID,
          tokenHash: expectedDigest,
          type: PASSWORD_RESET_TOKEN_TYPE,
          expiresAt: expectedExpiresAt,
        },
      });

      const persisted = Array.from(state.authTokens.values());
      expect(persisted).toHaveLength(1);
      expect(persisted[0]).toMatchObject({
        userId: USER_ID,
        tokenHash: expectedDigest,
        type: PASSWORD_RESET_TOKEN_TYPE,
        expiresAt: expectedExpiresAt,
        usedAt: null,
        revokedAt: null,
      });
      expect(persisted[0].createdAt).toBeInstanceOf(Date);
      expect(Number.isNaN(persisted[0].createdAt.getTime())).toBe(false);
      expect(persisted[0].expiresAt.getTime()).toBeGreaterThan(persisted[0].createdAt.getTime());
      expect(persisted[0].tokenHash).not.toBe(rawToken);
    });

    test('rejects email addresses and non-UUID user identifiers without touching the database', async () => {
      const { prisma } = createPrismaDouble();
      const service = createPasswordRecoveryService({
        prisma,
        generateToken: () => makeHexToken('a'),
        hashToken: deterministicSha256,
        now: () => new Date('2026-12-05T10:00:00.000Z'),
      });

      for (const invalidId of [
        'alice@example.com',
        '',
        '   ',
        null,
        undefined,
        12345,
        { userId: USER_ID },
        'not-a-uuid',
      ]) {
        await expect(service.issuePasswordResetToken(invalidId)).rejects.toMatchObject({
          code: PASSWORD_RECOVERY_ERROR_CODES.INVALID_USER_ID,
        });
      }

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    test('does not create an orphan token when the user does not exist', async () => {
      const { prisma, state, getLastTx } = createPrismaDouble({ users: [] });
      const generateToken = jest.fn(() => makeHexToken('a'));
      const hashToken = jest.fn(deterministicSha256);

      const service = createPasswordRecoveryService({
        prisma,
        generateToken,
        hashToken,
        now: () => new Date('2026-12-05T10:00:00.000Z'),
      });

      const result = await service.issuePasswordResetToken(USER_ID);

      expect(result).toBeNull();
      expect(state.authTokens.size).toBe(0);
      expect(generateToken).not.toHaveBeenCalled();
      expect(hashToken).not.toHaveBeenCalled();
      const tx = getLastTx();
      expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
      expect(tx.authToken.updateMany).not.toHaveBeenCalled();
      expect(tx.authToken.create).not.toHaveBeenCalled();
    });

    test('revokes previous outstanding PASSWORD_RESET tokens while leaving EMAIL_VERIFICATION tokens untouched', async () => {
      const t0 = new Date('2026-12-05T09:55:00.000Z');
      const t1 = new Date('2026-12-05T10:00:00.000Z');

      const priorResetId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
      const emailVerifyId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
      const otherUserResetId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

      const { prisma, state } = createPrismaDouble({
        users: [
          [USER_ID, { id: USER_ID }],
          [USER_ID_2, { id: USER_ID_2 }],
        ],
        authTokens: [
          [
            priorResetId,
            {
              id: priorResetId,
              userId: USER_ID,
              tokenHash: makeHexToken('2'),
              type: 'PASSWORD_RESET',
              expiresAt: new Date(t0.getTime() + 900_000),
              usedAt: null,
              revokedAt: null,
              createdAt: t0,
            },
          ],
          [
            emailVerifyId,
            {
              id: emailVerifyId,
              userId: USER_ID,
              tokenHash: makeHexToken('3'),
              type: 'EMAIL_VERIFICATION',
              expiresAt: new Date(t0.getTime() + 3_600_000),
              usedAt: null,
              revokedAt: null,
              createdAt: t0,
            },
          ],
          [
            otherUserResetId,
            {
              id: otherUserResetId,
              userId: USER_ID_2,
              tokenHash: makeHexToken('4'),
              type: 'PASSWORD_RESET',
              expiresAt: new Date(t0.getTime() + 900_000),
              usedAt: null,
              revokedAt: null,
              createdAt: t0,
            },
          ],
        ],
      });

      const service = createPasswordRecoveryService({
        prisma,
        generateToken: () => makeHexToken('5'),
        hashToken: deterministicSha256,
        now: () => t1,
      });

      await service.issuePasswordResetToken(USER_ID);

      expect(state.authTokens.get(priorResetId).revokedAt).toEqual(t1);
      expect(state.authTokens.get(emailVerifyId).revokedAt).toBeNull();
      expect(state.authTokens.get(otherUserResetId).revokedAt).toBeNull();
    });

    test('acquires user row lock via tx.$queryRaw BEFORE revoking and creating tokens, and uses tx consistently', async () => {
      const { prisma, callOrder, getLastTx } = createPrismaDouble();
      const service = createPasswordRecoveryService({
        prisma,
        generateToken: () => makeHexToken('6'),
        hashToken: deterministicSha256,
        now: () => new Date('2026-12-05T10:00:00.000Z'),
      });

      await service.issuePasswordResetToken(USER_ID);

      expect(callOrder).toEqual([
        'prisma.$transaction',
        'tx.$queryRaw',
        'tx.user.findUnique',
        'tx.authToken.updateMany',
        'tx.authToken.create',
      ]);

      // Outer prisma delegates must never be bypassed into during transaction work
      expect(prisma.$queryRaw).not.toHaveBeenCalled();
      expect(prisma.authToken.updateMany).not.toHaveBeenCalled();
      expect(prisma.authToken.create).not.toHaveBeenCalled();

      // Verify SQL targets actual "users" table, "id" column, and FOR UPDATE
      const tx = getLastTx();
      const [strings, param] = tx.$queryRaw.mock.calls[0];
      const sqlText = strings.join('?');
      expect(sqlText).toMatch(/SELECT\s+"id"\s+FROM\s+"users"\s+WHERE\s+"id"\s*=/i);
      expect(sqlText).toMatch(/FOR UPDATE/i);
      expect(param).toBe(USER_ID);
    });

    test('rejects invalid generated tokens before revoking or creating database records', async () => {
      const badGeneratedTokens = [
        undefined,
        null,
        12345,
        '',
        'a'.repeat(63),
        'a'.repeat(65),
        'A'.repeat(64),
        'g'.repeat(64),
        `${'a'.repeat(63)}-`,
      ];

      for (const badToken of badGeneratedTokens) {
        const { prisma, state, getLastTx } = createPrismaDouble();
        const service = createPasswordRecoveryService({
          prisma,
          generateToken: () => badToken,
          hashToken: deterministicSha256,
          now: () => new Date('2026-12-05T10:00:00.000Z'),
        });

        await expect(service.issuePasswordResetToken(USER_ID)).rejects.toMatchObject({
          code: PASSWORD_RECOVERY_ERROR_CODES.INVALID_GENERATED_TOKEN,
        });

        expect(state.authTokens.size).toBe(0);
        const tx = getLastTx();
        expect(tx.authToken.updateMany).not.toHaveBeenCalled();
        expect(tx.authToken.create).not.toHaveBeenCalled();
      }
    });

    test('rejects invalid digests returned by hashToken before revoking or creating records', async () => {
      const badDigests = [
        undefined,
        null,
        12345,
        '',
        'b'.repeat(63),
        'b'.repeat(65),
        'B'.repeat(64),
        'z'.repeat(64),
      ];

      for (const badDigest of badDigests) {
        const { prisma, state, getLastTx } = createPrismaDouble();
        const service = createPasswordRecoveryService({
          prisma,
          generateToken: () => makeHexToken('a'),
          hashToken: () => badDigest,
          now: () => new Date('2026-12-05T10:00:00.000Z'),
        });

        await expect(service.issuePasswordResetToken(USER_ID)).rejects.toMatchObject({
          code: PASSWORD_RECOVERY_ERROR_CODES.INVALID_TOKEN_DIGEST,
        });

        expect(state.authTokens.size).toBe(0);
        const tx = getLastTx();
        expect(tx.authToken.updateMany).not.toHaveBeenCalled();
        expect(tx.authToken.create).not.toHaveBeenCalled();
      }
    });

    test('rolls back revocation when token creation fails inside transaction and propagates sanitized DB error', async () => {
      const priorResetId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
      const t0 = new Date('2026-12-05T09:50:00.000Z');
      const { prisma, state } = createPrismaDouble({
        authTokens: [
          [
            priorResetId,
            {
              id: priorResetId,
              userId: USER_ID,
              tokenHash: makeHexToken('2'),
              type: 'PASSWORD_RESET',
              expiresAt: new Date(t0.getTime() + 900_000),
              usedAt: null,
              revokedAt: null,
              createdAt: t0,
            },
          ],
        ],
      });

      const originalTransaction = prisma.$transaction;
      prisma.$transaction = jest.fn(async (cb) => {
        return originalTransaction(async (tx) => {
          tx.authToken.create = jest.fn(async () => {
            throw new Error(
              'Unique constraint failed on postgresql://user:supersecret@localhost:5432/opsflow'
            );
          });
          return cb(tx);
        });
      });

      const service = createPasswordRecoveryService({
        prisma,
        generateToken: () => makeHexToken('7'),
        hashToken: deterministicSha256,
        now: () => new Date('2026-12-05T10:00:00.000Z'),
      });

      let caught;
      try {
        await service.issuePasswordResetToken(USER_ID);
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(PasswordRecoveryError);
      expect(caught.code).toBe(PASSWORD_RECOVERY_ERROR_CODES.DATABASE_ERROR);
      expect(caught.message).not.toContain('supersecret');
      expect(caught.message).not.toContain('postgresql://');

      // Previous token remains unrevoked after transaction rollback
      expect(state.authTokens.get(priorResetId).revokedAt).toBeNull();
      expect(state.authTokens.size).toBe(1);
    });
  });

  describe('3. Token Validation & Atomic Consumption (validateAndConsumePasswordResetToken)', () => {
    test('rejects malformed raw tokens before calling hashToken or querying the database', async () => {
      const { prisma } = createPrismaDouble();
      const hashToken = jest.fn(deterministicSha256);
      const service = createPasswordRecoveryService({
        prisma,
        generateToken: () => makeHexToken('a'),
        hashToken,
        now: () => new Date('2026-12-05T10:00:00.000Z'),
      });

      const malformedTokens = [
        undefined,
        null,
        1234567890,
        {},
        [],
        '',
        '   ',
        'a'.repeat(63),
        'a'.repeat(65),
        'A'.repeat(64),
        'g'.repeat(64),
        ` ${'a'.repeat(64)}`,
        `${'a'.repeat(64)} `,
        `${'a'.repeat(63)}_`,
      ];

      for (const bad of malformedTokens) {
        await expect(service.validateAndConsumePasswordResetToken(bad)).rejects.toThrow(
          InvalidResetTokenError
        );
      }

      expect(hashToken).not.toHaveBeenCalled();
      expect(prisma.authToken.findUnique).not.toHaveBeenCalled();
      expect(prisma.authToken.updateMany).not.toHaveBeenCalled();
    });

    test('rejects invalid digest produced by hashToken during consumption', async () => {
      const { prisma } = createPrismaDouble();
      const service = createPasswordRecoveryService({
        prisma,
        generateToken: () => makeHexToken('a'),
        hashToken: () => 'INVALID_DIGEST',
        now: () => new Date('2026-12-05T10:00:00.000Z'),
      });

      await expect(
        service.validateAndConsumePasswordResetToken(makeHexToken('a'))
      ).rejects.toMatchObject({
        code: PASSWORD_RECOVERY_ERROR_CODES.INVALID_TOKEN_DIGEST,
      });

      expect(prisma.authToken.findUnique).not.toHaveBeenCalled();
    });

    test('consumes a valid token once and repeats all validity conditions in updateMany', async () => {
      const rawToken = makeHexToken('9');
      const tokenHash = deterministicSha256(rawToken);
      const issuedAt = new Date('2026-12-05T10:00:00.000Z');
      const consumeAt = new Date('2026-12-05T10:05:00.000Z');
      const expiresAt = new Date(issuedAt.getTime() + PASSWORD_RESET_TOKEN_TTL_MS);

      const { prisma, state } = createPrismaDouble({
        authTokens: [
          [
            TOKEN_ID,
            {
              id: TOKEN_ID,
              userId: USER_ID,
              tokenHash,
              type: 'PASSWORD_RESET',
              expiresAt,
              usedAt: null,
              revokedAt: null,
              createdAt: issuedAt,
            },
          ],
        ],
      });

      const service = createPasswordRecoveryService({
        prisma,
        generateToken: () => rawToken,
        hashToken: deterministicSha256,
        now: () => consumeAt,
      });

      const result = await service.validateAndConsumePasswordResetToken(rawToken);

      expect(result).toEqual({
        tokenId: TOKEN_ID,
        userId: USER_ID,
        consumedAt: consumeAt,
      });

      expect(prisma.authToken.updateMany).toHaveBeenCalledWith({
        where: {
          id: TOKEN_ID,
          userId: USER_ID,
          tokenHash,
          type: 'PASSWORD_RESET',
          usedAt: null,
          revokedAt: null,
          expiresAt: { gt: consumeAt },
        },
        data: {
          usedAt: consumeAt,
        },
      });

      expect(state.authTokens.get(TOKEN_ID).usedAt).toEqual(consumeAt);

      // Second attempt must fail uniformly
      await expect(service.validateAndConsumePasswordResetToken(rawToken)).rejects.toThrow(
        InvalidResetTokenError
      );
    });

    test('supports optional transaction-scoped { tx } client for B7.4 atomic reset composition', async () => {
      const rawToken = makeHexToken('b');
      const tokenHash = deterministicSha256(rawToken);
      const nowTime = new Date('2026-12-05T10:05:00.000Z');

      const { prisma } = createPrismaDouble();
      const txDouble = {
        authToken: {
          findUnique: jest.fn(async () => ({
            id: TOKEN_ID,
            userId: USER_ID,
            tokenHash,
            type: 'PASSWORD_RESET',
            expiresAt: new Date(nowTime.getTime() + 60_000),
            usedAt: null,
            revokedAt: null,
            user: { id: USER_ID },
          })),
          updateMany: jest.fn(async () => ({ count: 1 })),
          create: jest.fn(),
        },
      };

      const service = createPasswordRecoveryService({
        prisma,
        generateToken: () => rawToken,
        hashToken: deterministicSha256,
        now: () => nowTime,
      });

      const result = await service.validateAndConsumePasswordResetToken(rawToken, { tx: txDouble });

      expect(result).toEqual({
        tokenId: TOKEN_ID,
        userId: USER_ID,
        consumedAt: nowTime,
      });
      expect(txDouble.authToken.findUnique).toHaveBeenCalledTimes(1);
      expect(txDouble.authToken.updateMany).toHaveBeenCalledTimes(1);
      expect(prisma.authToken.findUnique).not.toHaveBeenCalled();
      expect(prisma.authToken.updateMany).not.toHaveBeenCalled();
    });

    test('rejects token at the exact expiry boundary (now >= expiresAt) and after expiry', async () => {
      const rawToken = makeHexToken('c');
      const tokenHash = deterministicSha256(rawToken);
      const expiresAt = new Date('2026-12-05T10:15:00.000Z');

      for (const testNow of [
        expiresAt, // exact boundary: now === expiresAt
        new Date(expiresAt.getTime() + 1), // 1ms past expiry
      ]) {
        const { prisma } = createPrismaDouble({
          authTokens: [
            [
              TOKEN_ID,
              {
                id: TOKEN_ID,
                userId: USER_ID,
                tokenHash,
                type: 'PASSWORD_RESET',
                expiresAt,
                usedAt: null,
                revokedAt: null,
                createdAt: new Date('2026-12-05T10:00:00.000Z'),
              },
            ],
          ],
        });

        const service = createPasswordRecoveryService({
          prisma,
          generateToken: () => rawToken,
          hashToken: deterministicSha256,
          now: () => testNow,
        });

        await expect(service.validateAndConsumePasswordResetToken(rawToken)).rejects.toThrow(
          InvalidResetTokenError
        );
        expect(prisma.authToken.updateMany).not.toHaveBeenCalled();
      }
    });

    test('rejects token when first clock reading is before expiry and second clock reading before updateMany is at exact expiry', async () => {
      const rawToken = makeHexToken('c');
      const tokenHash = deterministicSha256(rawToken);
      const expiresAt = new Date('2026-12-05T10:15:00.000Z');
      const lookupTime = new Date(expiresAt.getTime() - 10);

      const { prisma } = createPrismaDouble({
        authTokens: [
          [
            TOKEN_ID,
            {
              id: TOKEN_ID,
              userId: USER_ID,
              tokenHash,
              type: 'PASSWORD_RESET',
              expiresAt,
              usedAt: null,
              revokedAt: null,
              createdAt: new Date('2026-12-05T10:00:00.000Z'),
            },
          ],
        ],
      });

      const now = jest.fn().mockReturnValueOnce(lookupTime).mockReturnValueOnce(expiresAt);

      const service = createPasswordRecoveryService({
        prisma,
        generateToken: () => rawToken,
        hashToken: deterministicSha256,
        now,
      });

      await expect(service.validateAndConsumePasswordResetToken(rawToken)).rejects.toThrow(
        InvalidResetTokenError
      );
      expect(now).toHaveBeenCalledTimes(2);
      expect(prisma.authToken.findUnique).toHaveBeenCalledTimes(1);
      expect(prisma.authToken.updateMany).not.toHaveBeenCalled();
    });

    test('succeeds when first clock reading is before expiry and second clock reading before updateMany is 1ms before expiry', async () => {
      const rawToken = makeHexToken('c');
      const tokenHash = deterministicSha256(rawToken);
      const expiresAt = new Date('2026-12-05T10:15:00.000Z');
      const lookupTime = new Date(expiresAt.getTime() - 10);
      const oneMsBeforeExpiry = new Date(expiresAt.getTime() - 1);

      const { prisma, state } = createPrismaDouble({
        authTokens: [
          [
            TOKEN_ID,
            {
              id: TOKEN_ID,
              userId: USER_ID,
              tokenHash,
              type: 'PASSWORD_RESET',
              expiresAt,
              usedAt: null,
              revokedAt: null,
              createdAt: new Date('2026-12-05T10:00:00.000Z'),
            },
          ],
        ],
      });

      const now = jest
        .fn()
        .mockReturnValueOnce(lookupTime)
        .mockReturnValueOnce(oneMsBeforeExpiry);

      const service = createPasswordRecoveryService({
        prisma,
        generateToken: () => rawToken,
        hashToken: deterministicSha256,
        now,
      });

      const result = await service.validateAndConsumePasswordResetToken(rawToken);

      expect(now).toHaveBeenCalledTimes(2);
      expect(result).toEqual({
        tokenId: TOKEN_ID,
        userId: USER_ID,
        consumedAt: oneMsBeforeExpiry,
      });
      expect(prisma.authToken.updateMany).toHaveBeenCalledWith({
        where: {
          id: TOKEN_ID,
          userId: USER_ID,
          tokenHash,
          type: 'PASSWORD_RESET',
          usedAt: null,
          revokedAt: null,
          expiresAt: { gt: oneMsBeforeExpiry },
        },
        data: {
          usedAt: oneMsBeforeExpiry,
        },
      });
      expect(state.authTokens.get(TOKEN_ID).usedAt).toEqual(oneMsBeforeExpiry);
    });

    test('rejects nonexistent, used, revoked, wrong-type, and missing-user tokens with uniform error message', async () => {
      const rawToken = makeHexToken('d');
      const tokenHash = deterministicSha256(rawToken);
      const nowTime = new Date('2026-12-05T10:05:00.000Z');
      const future = new Date('2026-12-05T10:15:00.000Z');

      const scenarios = [
        {
          name: 'nonexistent',
          users: [[USER_ID, { id: USER_ID }]],
          authTokens: [],
        },
        {
          name: 'already used',
          users: [[USER_ID, { id: USER_ID }]],
          authTokens: [
            [
              TOKEN_ID,
              {
                id: TOKEN_ID,
                userId: USER_ID,
                tokenHash,
                type: 'PASSWORD_RESET',
                expiresAt: future,
                usedAt: new Date('2026-12-05T10:02:00.000Z'),
                revokedAt: null,
              },
            ],
          ],
        },
        {
          name: 'revoked',
          users: [[USER_ID, { id: USER_ID }]],
          authTokens: [
            [
              TOKEN_ID,
              {
                id: TOKEN_ID,
                userId: USER_ID,
                tokenHash,
                type: 'PASSWORD_RESET',
                expiresAt: future,
                usedAt: null,
                revokedAt: new Date('2026-12-05T10:02:00.000Z'),
              },
            ],
          ],
        },
        {
          name: 'wrong token type (EMAIL_VERIFICATION)',
          users: [[USER_ID, { id: USER_ID }]],
          authTokens: [
            [
              TOKEN_ID,
              {
                id: TOKEN_ID,
                userId: USER_ID,
                tokenHash,
                type: 'EMAIL_VERIFICATION',
                expiresAt: future,
                usedAt: null,
                revokedAt: null,
              },
            ],
          ],
        },
        {
          name: 'missing associated user',
          users: [],
          authTokens: [
            [
              TOKEN_ID,
              {
                id: TOKEN_ID,
                userId: USER_ID,
                tokenHash,
                type: 'PASSWORD_RESET',
                expiresAt: future,
                usedAt: null,
                revokedAt: null,
              },
            ],
          ],
        },
      ];

      for (const scenario of scenarios) {
        const { prisma } = createPrismaDouble({
          users: scenario.users,
          authTokens: scenario.authTokens,
        });

        const service = createPasswordRecoveryService({
          prisma,
          generateToken: () => rawToken,
          hashToken: deterministicSha256,
          now: () => nowTime,
        });

        let caught;
        try {
          await service.validateAndConsumePasswordResetToken(rawToken);
        } catch (err) {
          caught = err;
        }

        expect(caught).toBeInstanceOf(InvalidResetTokenError);
        expect(caught.code).toBe(PASSWORD_RECOVERY_ERROR_CODES.INVALID_RESET_TOKEN);
        expect(caught.statusCode).toBe(400);
        expect(caught.message).toBe(GENERIC_INVALID_RESET_TOKEN_MESSAGE);
        expect(caught.message).not.toContain(rawToken);
        expect(caught.message).not.toContain(tokenHash);
        expect(prisma.authToken.updateMany).not.toHaveBeenCalled();
      }
    });

    test('fails when conditional updateMany affects zero rows (or non-1 count) after initial lookup succeeds', async () => {
      const rawToken = makeHexToken('e');
      const tokenHash = deterministicSha256(rawToken);
      const nowTime = new Date('2026-12-05T10:05:00.000Z');
      const future = new Date('2026-12-05T10:15:00.000Z');

      for (const affectedCount of [0, 2]) {
        const { prisma } = createPrismaDouble({
          authTokens: [
            [
              TOKEN_ID,
              {
                id: TOKEN_ID,
                userId: USER_ID,
                tokenHash,
                type: 'PASSWORD_RESET',
                expiresAt: future,
                usedAt: null,
                revokedAt: null,
              },
            ],
          ],
        });

        prisma.authToken.updateMany = jest.fn(async () => ({ count: affectedCount }));

        const service = createPasswordRecoveryService({
          prisma,
          generateToken: () => rawToken,
          hashToken: deterministicSha256,
          now: () => nowTime,
        });

        await expect(service.validateAndConsumePasswordResetToken(rawToken)).rejects.toMatchObject({
          name: 'InvalidResetTokenError',
          code: PASSWORD_RECOVERY_ERROR_CODES.INVALID_RESET_TOKEN,
          message: GENERIC_INVALID_RESET_TOKEN_MESSAGE,
        });
      }
    });

    test('propagates database errors safely without leaking token, digest, or connection secrets', async () => {
      const rawToken = makeHexToken('f');
      const tokenHash = deterministicSha256(rawToken);
      const { prisma } = createPrismaDouble();

      prisma.authToken.findUnique = jest.fn(async () => {
        throw new Error(
          `Connection failed for token=${rawToken} digest=${tokenHash} postgres://admin:pw@db:5432/prod`
        );
      });

      const service = createPasswordRecoveryService({
        prisma,
        generateToken: () => rawToken,
        hashToken: deterministicSha256,
        now: () => new Date('2026-12-05T10:05:00.000Z'),
      });

      let caught;
      try {
        await service.validateAndConsumePasswordResetToken(rawToken);
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(PasswordRecoveryError);
      expect(caught.code).toBe(PASSWORD_RECOVERY_ERROR_CODES.DATABASE_ERROR);
      expect(caught.message).toBe('Database operation failed');
      expect(caught.message).not.toContain(rawToken);
      expect(caught.message).not.toContain(tokenHash);
      expect(caught.message).not.toContain('postgres://');
    });
  });

  describe('4. Secret Logging Hygiene', () => {
    test('never logs raw tokens or digests during issuance or consumption', async () => {
      const rawToken = makeHexToken('8');
      const tokenHash = deterministicSha256(rawToken);
      const { prisma } = createPrismaDouble();

      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
      const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {});
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      const nowTime = new Date('2026-12-05T10:00:00.000Z');
      const service = createPasswordRecoveryService({
        prisma,
        generateToken: () => rawToken,
        hashToken: deterministicSha256,
        now: () => nowTime,
      });

      await service.issuePasswordResetToken(USER_ID);
      await service.validateAndConsumePasswordResetToken(rawToken);

      expect(logSpy).not.toHaveBeenCalled();
      expect(infoSpy).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
      expect(tokenHash).not.toBe(rawToken);
    });
  });

  describe('5. End-to-End Service Flows (requestPasswordReset & resetPassword)', () => {
    test('requestPasswordReset returns uniform non-enumerating acknowledgment for unknown emails without writing tokens or sending mail', async () => {
      const { prisma, state } = createPrismaDouble({ users: [] });
      const sendPasswordResetEmail = jest.fn(async () => {});

      const service = createPasswordRecoveryService({
        prisma,
        generateToken: () => makeHexToken('7'),
        hashToken: deterministicSha256,
        sendPasswordResetEmail,
        now: () => new Date('2026-12-05T10:00:00.000Z'),
      });

      const resUnknown1 = await service.requestPasswordReset('nobody@example.com');
      const resUnknown2 = await service.requestPasswordReset('  OTHER.NOBODY@EXAMPLE.COM  ');

      expect(resUnknown1).toEqual(resUnknown2);
      expect(resUnknown1).toEqual({ accepted: true });
      expect(state.authTokens.size).toBe(0);
      expect(sendPasswordResetEmail).not.toHaveBeenCalled();
    });

    test('requestPasswordReset issues token in DB and delivers reset email OUTSIDE the transaction', async () => {
      const t0 = new Date('2026-12-05T10:00:00.000Z');
      const rawToken = makeHexToken('9');
      const { prisma, state } = createPrismaDouble();
      const events = [];

      const origTx = prisma.$transaction;
      prisma.$transaction = jest.fn(async (cb) => {
        events.push('tx:start');
        const out = await origTx(cb);
        events.push('tx:end');
        return out;
      });

      const sendPasswordResetEmail = jest.fn(async () => {
        events.push('email:send');
      });

      const service = createPasswordRecoveryService({
        prisma,
        generateToken: () => rawToken,
        hashToken: deterministicSha256,
        sendPasswordResetEmail,
        now: () => t0,
      });

      const result = await service.requestPasswordReset('  Alice@Example.com ');

      expect(result).toEqual({ accepted: true });
      expect(events).toEqual(['tx:start', 'tx:end', 'email:send']);
      expect(state.authTokens.size).toBe(1);
      expect(sendPasswordResetEmail).toHaveBeenCalledTimes(1);
      const emailPayload = sendPasswordResetEmail.mock.calls[0][0];
      expect(emailPayload).toMatchObject({
        to: 'alice@example.com',
        userName: 'Alice Developer',
      });
      expect(emailPayload.resetUrl).toContain(`token=${rawToken}`);
      expect(emailPayload.expiresAt).toEqual(new Date(t0.getTime() + PASSWORD_RESET_TOKEN_TTL_MS));
    });

    test('requestPasswordReset swallows email delivery errors without returning 500 or rolling back issued token', async () => {
      const { prisma, state } = createPrismaDouble();
      const sendPasswordResetEmail = jest.fn(async () => {
        throw new Error('SMTP connection timeout');
      });

      const service = createPasswordRecoveryService({
        prisma,
        generateToken: () => makeHexToken('b'),
        hashToken: deterministicSha256,
        sendPasswordResetEmail,
        now: () => new Date('2026-12-05T10:00:00.000Z'),
      });

      const result = await service.requestPasswordReset('alice@example.com');
      expect(result).toEqual({ accepted: true });
      expect(state.authTokens.size).toBe(1);
    });

    test('resetPassword rejects invalid tokens BEFORE calling password hashing (Argon2id)', async () => {
      const { prisma } = createPrismaDouble();
      const hashPassword = jest.fn(async () => '$argon2id$new-hash');
      const revokeAllUserSessions = jest.fn(async () => ({ count: 0 }));

      const service = createPasswordRecoveryService({
        prisma,
        generateToken: () => makeHexToken('c'),
        hashToken: deterministicSha256,
        hashPassword,
        revokeAllUserSessions,
        now: () => new Date('2026-12-05T10:00:00.000Z'),
      });

      await expect(
        service.resetPassword({ token: makeHexToken('d'), newPassword: 'valid-new-password' })
      ).rejects.toBeInstanceOf(InvalidResetTokenError);

      expect(hashPassword).not.toHaveBeenCalled();
      expect(revokeAllUserSessions).not.toHaveBeenCalled();
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    test('resetPassword hashes outside tx, locks user row, consumes token, updates password, revokes sessions + other PASSWORD_RESET tokens, preserves EMAIL_VERIFICATION', async () => {
      const rawToken = makeHexToken('e');
      const tokenHash = deterministicSha256(rawToken);
      const tIssue = new Date('2026-12-05T10:00:00.000Z');
      const tReset = new Date('2026-12-05T10:05:00.000Z');
      const events = [];

      const activeResetId = TOKEN_ID;
      const otherResetId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
      const emailVerifyId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
      const activeSessionId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

      const { prisma, state } = createPrismaDouble({
        authTokens: [
          [
            activeResetId,
            {
              id: activeResetId,
              userId: USER_ID,
              tokenHash,
              type: PASSWORD_RESET_TOKEN_TYPE,
              expiresAt: new Date(tIssue.getTime() + PASSWORD_RESET_TOKEN_TTL_MS),
              usedAt: null,
              revokedAt: null,
              createdAt: tIssue,
            },
          ],
          [
            otherResetId,
            {
              id: otherResetId,
              userId: USER_ID,
              tokenHash: makeHexToken('1'),
              type: PASSWORD_RESET_TOKEN_TYPE,
              expiresAt: new Date(tIssue.getTime() + PASSWORD_RESET_TOKEN_TTL_MS),
              usedAt: null,
              revokedAt: null,
              createdAt: tIssue,
            },
          ],
          [
            emailVerifyId,
            {
              id: emailVerifyId,
              userId: USER_ID,
              tokenHash: makeHexToken('2'),
              type: 'EMAIL_VERIFICATION',
              expiresAt: new Date(tIssue.getTime() + 3_600_000),
              usedAt: null,
              revokedAt: null,
              createdAt: tIssue,
            },
          ],
        ],
        sessions: [
          [
            activeSessionId,
            {
              id: activeSessionId,
              userId: USER_ID,
              expiresAt: new Date(tIssue.getTime() + 3_600_000),
              revokedAt: null,
            },
          ],
        ],
      });

      const origTx = prisma.$transaction;
      prisma.$transaction = jest.fn(async (cb) => {
        events.push('tx:enter');
        const out = await origTx(cb);
        events.push('tx:exit');
        return out;
      });

      const hashPassword = jest.fn(async (pwd) => {
        events.push(`hash:${pwd}`);
        return '$argon2id$brand-new-hash';
      });
      const revokeAllUserSessions = jest.fn(async (uid, opts) => {
        events.push('revokeAllUserSessions');
        return opts.tx.session.updateMany({
          where: { userId: uid, revokedAt: null },
          data: { revokedAt: opts.revokedAt },
        });
      });

      const service = createPasswordRecoveryService({
        prisma,
        generateToken: () => makeHexToken('f'),
        hashToken: deterministicSha256,
        hashPassword,
        revokeAllUserSessions,
        now: () => tReset,
      });

      const result = await service.resetPassword({
        token: rawToken,
        newPassword: 'Correct Horse Staple 99',
      });

      expect(result).toEqual({
        reset: true,
        revokedSessionsCount: 1,
      });
      expect(events[0]).toBe('hash:Correct Horse Staple 99');
      expect(events[1]).toBe('tx:enter');
      expect(events).toContain('revokeAllUserSessions');
      expect(state.users.get(USER_ID).passwordHash).toBe('$argon2id$brand-new-hash');
      expect(state.authTokens.get(activeResetId).usedAt).toEqual(tReset);
      expect(state.authTokens.get(otherResetId).revokedAt).toEqual(tReset);
      expect(state.authTokens.get(emailVerifyId).revokedAt).toBeNull();
      expect(state.sessions.get(activeSessionId).revokedAt).toEqual(tReset);
    });

    test('supports Google-only accounts (passwordHash null) safely without auto-verifying email and revokes active Google sessions on reset', async () => {
      const t0 = new Date('2026-12-18T10:00:00.000Z');
      const tReset = new Date('2026-12-18T10:05:00.000Z');
      const rawToken = makeHexToken('e');
      const unverifiedToken = makeHexToken('d');
      const activeSessionId = '33333333-3333-4333-8333-333333333333';
      const unverifiedUserId = '99999999-9999-4999-8999-999999999999';

      const { prisma, state } = createPrismaDouble({
        users: [
          [
            USER_ID,
            {
              id: USER_ID,
              email: 'google.verified@gmail.com',
              fullName: 'Google Verified',
              passwordHash: null,
              emailVerifiedAt: t0,
            },
          ],
          [
            unverifiedUserId,
            {
              id: unverifiedUserId,
              email: 'google.external@outlook.com',
              fullName: 'Google External',
              passwordHash: null,
              emailVerifiedAt: null,
            },
          ],
        ],
        sessions: [
          [
            activeSessionId,
            {
              id: activeSessionId,
              userId: USER_ID,
              expiresAt: new Date(t0.getTime() + 3_600_000),
              revokedAt: null,
            },
          ],
        ],
      });

      const revokeAllUserSessions = jest.fn(async (uid, opts) =>
        opts.tx.session.updateMany({
          where: { userId: uid, revokedAt: null },
          data: { revokedAt: opts.revokedAt },
        })
      );
      const sendPasswordResetEmail = jest.fn(async () => ({ delivered: true }));
      let tokCounter = 0;
      const service = createPasswordRecoveryService({
        prisma,
        generateToken: () => (tokCounter++ === 0 ? rawToken : unverifiedToken),
        hashToken: deterministicSha256,
        hashPassword: async () => '$argon2id$set-via-recovery',
        sendPasswordResetEmail,
        revokeAllUserSessions,
        now: () => tReset,
      });

      // Forgot password for Google-only verified account returns uniform { accepted: true }
      await expect(service.requestPasswordReset('google.verified@gmail.com')).resolves.toEqual({
        accepted: true,
      });
      // Forgot password for Google-only unverified external account also works uniformly
      await expect(service.requestPasswordReset('google.external@outlook.com')).resolves.toEqual({
        accepted: true,
      });

      // Resetting unverified Google-only account sets passwordHash but NEVER auto-verifies emailVerifiedAt
      await expect(
        service.resetPassword({ token: unverifiedToken, newPassword: 'RecoveryPassword123!' })
      ).resolves.toEqual({ reset: true, revokedSessionsCount: 0 });
      expect(state.users.get(unverifiedUserId).passwordHash).toBe('$argon2id$set-via-recovery');
      expect(state.users.get(unverifiedUserId).emailVerifiedAt).toBeNull();

      // Resetting verified Google-only account sets passwordHash and revokes active Google session
      await expect(
        service.resetPassword({ token: rawToken, newPassword: 'RecoveryPassword123!' })
      ).resolves.toEqual({ reset: true, revokedSessionsCount: 1 });
      expect(state.users.get(USER_ID).passwordHash).toBe('$argon2id$set-via-recovery');
      expect(state.sessions.get(activeSessionId).revokedAt).toEqual(tReset);
    });
  });
});
