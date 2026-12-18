import { jest } from '@jest/globals';
import {
  createAuthService,
  AUTH_ERROR_CODES,
  SESSION_DURATION_MS,
} from '../src/services/auth.service.js';
import { hashToken } from '../src/utils/token.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const SESSION_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const STORED_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

describe('OpsFlow Auth & Session Service Unit Tests (B6)', () => {
  test('loginUser authenticates verified user, acquires FOR UPDATE user lock, and issues 24h or 30d hashed session', async () => {
    const fixedNow = new Date('2026-12-06T12:00:00.000Z');
    const tokens = ['1'.repeat(64), '2'.repeat(64), '3'.repeat(64), '4'.repeat(64)];
    let tokenIdx = 0;

    const userRow = {
      id: USER_ID,
      fullName: 'Alice Johnson',
      email: 'alice@technova.example',
      passwordHash: STORED_HASH,
      emailVerifiedAt: new Date('2026-12-05T00:00:00.000Z'),
    };

    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: USER_ID }]),
      user: {
        findUnique: jest.fn().mockResolvedValue(userRow),
      },
      session: {
        create: jest.fn(async (args) => ({
          id: SESSION_ID,
          expiresAt: args.data.expiresAt,
        })),
        updateMany: jest.fn(),
      },
    };

    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue(userRow),
      },
      $transaction: jest.fn(async (cb) => cb(tx)),
    };

    const verifyPasswordFn = jest.fn().mockResolvedValue(true);
    const service = createAuthService({
      prisma,
      verifyPasswordFn,
      generateTokenFn: () => tokens[tokenIdx++],
      nowFn: () => fixedNow,
    });

    // Standard 24h login
    const std = await service.loginUser({
      email: '  ALICE@TECHNOVA.EXAMPLE  ',
      password: '  Exact Password 123  ',
      rememberMe: false,
    });

    expect(verifyPasswordFn).toHaveBeenCalledWith(STORED_HASH, '  Exact Password 123  ');
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(std.sessionToken).toBe('1'.repeat(64));
    expect(std.csrfToken).toBe('2'.repeat(64));
    expect(std.user).toEqual({
      id: USER_ID,
      fullName: 'Alice Johnson',
      email: 'alice@technova.example',
      emailVerified: true,
    });
    expect(std.session.expiresAt).toEqual(
      new Date(fixedNow.getTime() + SESSION_DURATION_MS.standard)
    );
    expect(tx.session.create).toHaveBeenCalledWith({
      data: {
        userId: USER_ID,
        tokenHash: hashToken('1'.repeat(64)),
        createdAt: fixedNow,
        expiresAt: new Date(fixedNow.getTime() + SESSION_DURATION_MS.standard),
        lastUsedAt: fixedNow,
        reauthenticatedAt: fixedNow,
      },
      select: { id: true, expiresAt: true },
    });

    // Remember-me 30d login
    const rem = await service.loginUser({
      email: 'alice@technova.example',
      password: '  Exact Password 123  ',
      rememberMe: true,
    });
    expect(rem.session.rememberMe).toBe(true);
    expect(rem.session.expiresAt).toEqual(
      new Date(fixedNow.getTime() + SESSION_DURATION_MS.rememberMe)
    );
  });

  test('loginUser invokes dummy Argon2 verification on unknown email and rejects unverified user ONLY after password proof', async () => {
    const verifyPasswordFn = jest.fn().mockResolvedValue(false);

    const unknownPrisma = {
      user: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const unknownSvc = createAuthService({ prisma: unknownPrisma, verifyPasswordFn });

    await expect(
      unknownSvc.loginUser({ email: 'nobody@technova.example', password: 'Password123!' })
    ).rejects.toMatchObject({
      code: AUTH_ERROR_CODES.INVALID_CREDENTIALS,
      statusCode: 401,
    });
    expect(verifyPasswordFn).toHaveBeenCalledTimes(1);
    expect(verifyPasswordFn.mock.calls[0][0]).toMatch(/^\$argon2id\$/);

    // Unverified account + WRONG password => 401 INVALID_CREDENTIALS (not 403)
    const unverifiedUser = {
      id: USER_ID,
      fullName: 'Alice Johnson',
      email: 'alice@technova.example',
      passwordHash: STORED_HASH,
      emailVerifiedAt: null,
    };
    const unverifiedPrisma = {
      user: { findUnique: jest.fn().mockResolvedValue(unverifiedUser) },
    };
    const verifyCheck = jest.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const unverifiedSvc = createAuthService({
      prisma: unverifiedPrisma,
      verifyPasswordFn: verifyCheck,
    });

    await expect(
      unverifiedSvc.loginUser({ email: 'alice@technova.example', password: 'wrong' })
    ).rejects.toMatchObject({ code: AUTH_ERROR_CODES.INVALID_CREDENTIALS, statusCode: 401 });

    // Unverified account + RIGHT password => 403 EMAIL_NOT_VERIFIED
    await expect(
      unverifiedSvc.loginUser({ email: 'alice@technova.example', password: 'right' })
    ).rejects.toMatchObject({ code: AUTH_ERROR_CODES.EMAIL_NOT_VERIFIED, statusCode: 403 });
  });

  test('loginUser aborts session creation if password changed concurrently before user lock acquired', async () => {
    const staleUser = {
      id: USER_ID,
      fullName: 'Alice Johnson',
      email: 'alice@technova.example',
      passwordHash: STORED_HASH,
      emailVerifiedAt: new Date('2026-12-05T00:00:00.000Z'),
    };
    const resetUser = {
      ...staleUser,
      passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$DIFFERENT$DIFFERENTHASHVALUE',
    };

    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: USER_ID }]),
      user: { findUnique: jest.fn().mockResolvedValue(resetUser) },
      session: { create: jest.fn(), updateMany: jest.fn() },
    };
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(staleUser) },
      $transaction: jest.fn(async (cb) => cb(tx)),
    };

    const service = createAuthService({
      prisma,
      verifyPasswordFn: jest.fn().mockResolvedValue(true),
    });

    await expect(
      service.loginUser({ email: 'alice@technova.example', password: 'old-password' })
    ).rejects.toMatchObject({
      code: AUTH_ERROR_CODES.INVALID_CREDENTIALS,
      statusCode: 401,
    });
    expect(tx.session.create).not.toHaveBeenCalled();
  });

  test('getAuthenticatedSession validates active sessions and rejects malformed, revoked, or expired sessions', async () => {
    const fixedNow = new Date('2026-12-06T12:00:00.000Z');
    const rawToken = 'e'.repeat(64);
    const activeRecord = {
      id: SESSION_ID,
      userId: USER_ID,
      expiresAt: new Date(fixedNow.getTime() + 60000),
      revokedAt: null,
      lastUsedAt: new Date(fixedNow.getTime() - 120000),
      user: {
        id: USER_ID,
        fullName: 'Alice Johnson',
        email: 'alice@technova.example',
        emailVerifiedAt: new Date('2026-12-05T00:00:00.000Z'),
      },
    };

    const prisma = {
      session: {
        findUnique: jest.fn().mockResolvedValue(activeRecord),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const service = createAuthService({ prisma, nowFn: () => fixedNow });

    const auth = await service.getAuthenticatedSession(rawToken);
    expect(auth).toEqual({
      user: {
        id: USER_ID,
        fullName: 'Alice Johnson',
        email: 'alice@technova.example',
        emailVerified: true,
      },
      session: {
        id: SESSION_ID,
        expiresAt: activeRecord.expiresAt,
      },
    });
    expect(prisma.session.updateMany).toHaveBeenCalledTimes(1);

    // Malformed token never hits DB
    await expect(service.getAuthenticatedSession('bad')).rejects.toMatchObject({
      code: AUTH_ERROR_CODES.UNAUTHENTICATED,
      statusCode: 401,
    });

    // Exact expiration boundary now === expiresAt rejected
    prisma.session.findUnique.mockResolvedValueOnce({
      ...activeRecord,
      expiresAt: fixedNow,
    });
    await expect(service.getAuthenticatedSession(rawToken)).rejects.toMatchObject({
      code: AUTH_ERROR_CODES.UNAUTHENTICATED,
      statusCode: 401,
    });

    // Revoked session rejected
    prisma.session.findUnique.mockResolvedValueOnce({
      ...activeRecord,
      revokedAt: new Date('2026-12-06T11:59:00.000Z'),
    });
    await expect(service.getAuthenticatedSession(rawToken)).rejects.toMatchObject({
      code: AUTH_ERROR_CODES.UNAUTHENTICATED,
      statusCode: 401,
    });
  });

  test('logoutSession revokes session and rejects invalid session UUID', async () => {
    const fixedNow = new Date('2026-12-06T12:00:00.000Z');
    const prisma = {
      session: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const service = createAuthService({ prisma, nowFn: () => fixedNow });

    await expect(service.logoutSession(SESSION_ID)).resolves.toEqual({ revoked: true });
    expect(prisma.session.updateMany).toHaveBeenCalledWith({
      where: { id: SESSION_ID, revokedAt: null },
      data: { revokedAt: fixedNow },
    });

    await expect(service.logoutSession('not-a-uuid')).rejects.toMatchObject({
      code: AUTH_ERROR_CODES.UNAUTHENTICATED,
      statusCode: 401,
    });
  });
});
