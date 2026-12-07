import { jest } from '@jest/globals';
import {
  revokeAllUserSessions,
  lockUserRowForAuth,
  SessionServiceError,
  SESSION_ERROR_CODES,
} from '../src/services/session.service.js';

const USER_UUID = '11111111-1111-4111-8111-111111111111';

describe('OpsFlow Shared Session Revocation Service Unit Tests (AUTH-SESSION-001)', () => {
  test('revokes all unrevoked sessions for userId using supplied tx and returns { count }', async () => {
    const fixedNow = new Date('2026-12-06T10:00:00.000Z');
    const tx = {
      session: {
        updateMany: jest.fn().mockResolvedValue({ count: 3 }),
      },
    };

    const result = await revokeAllUserSessions(USER_UUID, { revokedAt: fixedNow, tx });

    expect(result).toEqual({ count: 3 });
    expect(tx.session.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.session.updateMany).toHaveBeenCalledWith({
      where: {
        userId: USER_UUID,
        revokedAt: null,
      },
      data: {
        revokedAt: fixedNow,
      },
    });
  });

  test('defaults revokedAt cleanly when omitted and returns { count: 0 } cleanly', async () => {
    const tx = {
      session: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    };

    const result = await revokeAllUserSessions(USER_UUID, { tx });

    expect(result).toEqual({ count: 0 });
    const callArgs = tx.session.updateMany.mock.calls[0][0];
    expect(callArgs.data.revokedAt).toBeInstanceOf(Date);
  });

  test('rejects invalid userId, missing/top-level tx (preventing nested transactions), or invalid revokedAt', async () => {
    const validTx = { session: { updateMany: jest.fn() } };
    const topLevelPrisma = {
      $connect: jest.fn(),
      $disconnect: jest.fn(),
      $transaction: jest.fn(),
      session: { updateMany: jest.fn() },
    };

    await expect(revokeAllUserSessions('', { tx: validTx })).rejects.toMatchObject({
      name: 'SessionServiceError',
      code: SESSION_ERROR_CODES.INVALID_ARGUMENT,
    });
    await expect(revokeAllUserSessions('not-a-uuid', { tx: validTx })).rejects.toThrow(
      SessionServiceError
    );
    await expect(revokeAllUserSessions(USER_UUID, {})).rejects.toThrow(SessionServiceError);
    await expect(revokeAllUserSessions(USER_UUID, { tx: topLevelPrisma })).rejects.toThrow(
      SessionServiceError
    );
    await expect(
      revokeAllUserSessions(USER_UUID, { revokedAt: new Date('invalid'), tx: validTx })
    ).rejects.toThrow(SessionServiceError);
    await expect(
      revokeAllUserSessions(USER_UUID, { revokedAt: '2026-01-01', tx: validTx })
    ).rejects.toThrow(SessionServiceError);
  });

  test('propagates database failures to enclosing transaction without swallowing errors', async () => {
    const dbFailure = new Error('Deadlock or connection failure');
    const tx = {
      session: {
        updateMany: jest.fn().mockRejectedValue(dbFailure),
      },
    };

    await expect(revokeAllUserSessions(USER_UUID, { tx })).rejects.toBe(dbFailure);
  });

  test('lockUserRowForAuth enforces transaction client and valid UUID', async () => {
    const tx = {
      session: { updateMany: jest.fn() },
      $queryRaw: jest.fn().mockResolvedValue([{ id: USER_UUID }]),
    };

    await lockUserRowForAuth(tx, USER_UUID);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);

    await expect(lockUserRowForAuth(tx, 'bad-uuid')).rejects.toThrow(SessionServiceError);
    await expect(lockUserRowForAuth({}, USER_UUID)).rejects.toThrow(SessionServiceError);
  });
});
