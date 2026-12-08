import { jest } from '@jest/globals';
import {
  acquireExclusiveTestLock,
  releaseExclusiveTestLock,
  verifyPrismaClientIdentity,
  verifyRawClientIdentity,
  setupTestDatabase,
  INTEGRATION_TEST_ADVISORY_LOCK_ID,
  isLockAcquired,
} from './integration/helpers/testDatabase.js';

describe('Exclusive Advisory Lock & Client Identity Safety Tests (Milestone B3.8.6)', () => {
  const originalEnv = { ...process.env };

  afterEach(async () => {
    process.env = { ...originalEnv };
    await releaseExclusiveTestLock();
    jest.clearAllMocks();
  });

  describe('1. Dedicated Connection & Session Advisory Lock Lifecycle', () => {
    test('verifies connection identity and acquires session advisory lock on dedicated connection', async () => {
      const mockConnect = jest.fn().mockResolvedValue();
      const mockEnd = jest.fn().mockResolvedValue();
      const mockQuery = jest.fn().mockImplementation((sql) => {
        if (sql.includes('current_database()')) {
          return Promise.resolve({ rows: [{ db: 'opsflow_test', usr: 'opsflow_test_app' }] });
        }
        if (sql.includes('pg_try_advisory_lock')) {
          return Promise.resolve({ rows: [{ acquired: true }] });
        }
        if (sql.includes('pg_advisory_unlock')) {
          return Promise.resolve({ rows: [{ unlocked: true }] });
        }
        return Promise.resolve({ rows: [] });
      });

      class MockClient {
        constructor() {
          this.connect = mockConnect;
          this.end = mockEnd;
          this.query = mockQuery;
        }
      }

      const result = await acquireExclusiveTestLock('dummy_url', MockClient);
      expect(result).toBe(true);
      expect(isLockAcquired()).toBe(true);
      expect(mockConnect).toHaveBeenCalledTimes(1);
      expect(mockQuery).toHaveBeenCalledWith('SELECT current_database() as db, current_user as usr;');
      expect(mockQuery).toHaveBeenCalledWith('SELECT pg_try_advisory_lock($1) as acquired;', [
        INTEGRATION_TEST_ADVISORY_LOCK_ID,
      ]);
    });

    test('aborts safely when another process holds the exclusive lock without modifying records', async () => {
      const mockConnect = jest.fn().mockResolvedValue();
      const mockEnd = jest.fn().mockResolvedValue();
      const mockQuery = jest.fn().mockImplementation((sql) => {
        if (sql.includes('current_database()')) {
          return Promise.resolve({ rows: [{ db: 'opsflow_test', usr: 'opsflow_test_app' }] });
        }
        if (sql.includes('pg_try_advisory_lock')) {
          return Promise.resolve({ rows: [{ acquired: false }] }); // Another process holds the lock
        }
        return Promise.resolve({ rows: [] });
      });

      class MockClient {
        constructor() {
          this.connect = mockConnect;
          this.end = mockEnd;
          this.query = mockQuery;
        }
      }

      await expect(acquireExclusiveTestLock('dummy_url', MockClient)).rejects.toThrow(
        /CRITICAL SAFETY ABORT: Another integration test process is currently holding the exclusive PostgreSQL advisory lock/
      );
      expect(isLockAcquired()).toBe(false);
      expect(mockEnd).toHaveBeenCalledTimes(1);
    });

    test('aborts and closes connection if dedicated lock connection targets unexpected database or user', async () => {
      const mockConnect = jest.fn().mockResolvedValue();
      const mockEnd = jest.fn().mockResolvedValue();
      const mockQuery = jest.fn().mockImplementation((sql) => {
        if (sql.includes('current_database()')) {
          return Promise.resolve({ rows: [{ db: 'opsflow_dev', usr: 'opsflow_app' }] });
        }
        return Promise.resolve({ rows: [] });
      });

      class MockClient {
        constructor() {
          this.connect = mockConnect;
          this.end = mockEnd;
          this.query = mockQuery;
        }
      }

      await expect(acquireExclusiveTestLock('dummy_url', MockClient)).rejects.toThrow(
        /CRITICAL SAFETY ABORT: Raw client connected to unexpected database "opsflow_dev"/
      );
      expect(isLockAcquired()).toBe(false);
      expect(mockEnd).toHaveBeenCalledTimes(1);
    });

    test('releaseExclusiveTestLock unlocks and ends the dedicated connection', async () => {
      const mockConnect = jest.fn().mockResolvedValue();
      const mockEnd = jest.fn().mockResolvedValue();
      const mockQuery = jest.fn().mockImplementation((sql) => {
        if (sql.includes('current_database()')) {
          return Promise.resolve({ rows: [{ db: 'opsflow_test', usr: 'opsflow_test_app' }] });
        }
        if (sql.includes('pg_try_advisory_lock')) {
          return Promise.resolve({ rows: [{ acquired: true }] });
        }
        if (sql.includes('pg_advisory_unlock')) {
          return Promise.resolve({ rows: [{ unlocked: true }] });
        }
        return Promise.resolve({ rows: [] });
      });

      class MockClient {
        constructor() {
          this.connect = mockConnect;
          this.end = mockEnd;
          this.query = mockQuery;
        }
      }

      await acquireExclusiveTestLock('dummy_url', MockClient);
      expect(isLockAcquired()).toBe(true);

      await releaseExclusiveTestLock();
      expect(isLockAcquired()).toBe(false);
      expect(mockQuery).toHaveBeenCalledWith('SELECT pg_advisory_unlock($1) as unlocked;', [
        INTEGRATION_TEST_ADVISORY_LOCK_ID,
      ]);
      expect(mockEnd).toHaveBeenCalledTimes(1);
    });

    test('releaseExclusiveTestLock throws if PostgreSQL unlock query returns false', async () => {
      const mockConnect = jest.fn().mockResolvedValue();
      const mockEnd = jest.fn().mockResolvedValue();
      const mockQuery = jest.fn().mockImplementation((sql) => {
        if (sql.includes('current_database()')) {
          return Promise.resolve({ rows: [{ db: 'opsflow_test', usr: 'opsflow_test_app' }] });
        }
        if (sql.includes('pg_try_advisory_lock')) {
          return Promise.resolve({ rows: [{ acquired: true }] });
        }
        if (sql.includes('pg_advisory_unlock')) {
          return Promise.resolve({ rows: [{ unlocked: false }] }); // Unlock returned false
        }
        return Promise.resolve({ rows: [] });
      });

      class MockClient {
        constructor() {
          this.connect = mockConnect;
          this.end = mockEnd;
          this.query = mockQuery;
        }
      }

      await acquireExclusiveTestLock('dummy_url', MockClient);
      await expect(releaseExclusiveTestLock()).rejects.toThrow(
        /Failed to release exclusive advisory lock/
      );
      expect(isLockAcquired()).toBe(false);
      expect(mockEnd).toHaveBeenCalledTimes(1);
    });

    test('setupTestDatabase aborts if executed directly without dedicated runner active', async () => {
      delete process.env.OPSFLOW_INTEGRATION_LOCK_ACTIVE;
      delete process.env.ALLOW_STANDALONE_LOCK;

      await expect(setupTestDatabase()).rejects.toThrow(
        /CRITICAL SAFETY ABORT: Integration tests must be executed via the dedicated integration test runner/
      );
    });
  });

  describe('2. Raw Client Identity Verification (verifyRawClientIdentity)', () => {
    test('succeeds when raw client returns opsflow_test and opsflow_test_app', async () => {
      const mockClient = {
        query: jest.fn().mockResolvedValue({
          rows: [{ db: 'opsflow_test', usr: 'opsflow_test_app' }],
        }),
      };

      const result = await verifyRawClientIdentity(mockClient);
      expect(result).toEqual({ db: 'opsflow_test', usr: 'opsflow_test_app' });
    });

    test('CRITICAL SAFETY ABORT: rejects if raw client targets opsflow_dev', async () => {
      const mockClient = {
        query: jest.fn().mockResolvedValue({
          rows: [{ db: 'opsflow_dev', usr: 'opsflow_test_app' }],
        }),
      };

      await expect(verifyRawClientIdentity(mockClient)).rejects.toThrow(
        /CRITICAL SAFETY ABORT: Raw client connected to unexpected database "opsflow_dev"/
      );
    });

    test('CRITICAL SAFETY ABORT: rejects if raw client targets opsflow_app user', async () => {
      const mockClient = {
        query: jest.fn().mockResolvedValue({
          rows: [{ db: 'opsflow_test', usr: 'opsflow_app' }],
        }),
      };

      await expect(verifyRawClientIdentity(mockClient)).rejects.toThrow(
        /CRITICAL SAFETY ABORT: Raw client connected as unexpected user "opsflow_app"/
      );
    });

    test('rejects if identity query returns no rows', async () => {
      const mockClient = {
        query: jest.fn().mockResolvedValue({ rows: [] }),
      };

      await expect(verifyRawClientIdentity(mockClient)).rejects.toThrow(
        /CRITICAL SAFETY ABORT: Raw client identity query returned no rows/
      );
    });

    test('rejects invalid or missing raw client', async () => {
      await expect(verifyRawClientIdentity(null)).rejects.toThrow(
        /Safety Violation: A valid PostgreSQL client is required for identity verification/
      );
    });
  });

  describe('3. Actual Prisma Client Identity Verification (verifyPrismaClientIdentity)', () => {
    test('succeeds when Prisma client queries return opsflow_test and opsflow_test_app', async () => {
      const mockPrisma = {
        $queryRaw: jest.fn().mockResolvedValue([{ db: 'opsflow_test', usr: 'opsflow_test_app' }]),
      };

      const result = await verifyPrismaClientIdentity(mockPrisma);
      expect(result).toEqual({ db: 'opsflow_test', usr: 'opsflow_test_app' });
    });

    test('CRITICAL SAFETY ABORT: rejects if Prisma client targets opsflow_dev', async () => {
      const mockPrisma = {
        $queryRaw: jest.fn().mockResolvedValue([{ db: 'opsflow_dev', usr: 'opsflow_test_app' }]),
      };

      await expect(verifyPrismaClientIdentity(mockPrisma)).rejects.toThrow(
        /CRITICAL SAFETY ABORT: Prisma Client connected to unexpected database "opsflow_dev" instead of "opsflow_test"!/
      );
    });

    test('CRITICAL SAFETY ABORT: rejects if Prisma client targets opsflow_app user', async () => {
      const mockPrisma = {
        $queryRaw: jest.fn().mockResolvedValue([{ db: 'opsflow_test', usr: 'opsflow_app' }]),
      };

      await expect(verifyPrismaClientIdentity(mockPrisma)).rejects.toThrow(
        /CRITICAL SAFETY ABORT: Prisma Client connected as unexpected user "opsflow_app" instead of "opsflow_test_app"!/
      );
    });

    test('rejects if identity query returns no rows', async () => {
      const mockPrisma = {
        $queryRaw: jest.fn().mockResolvedValue([]),
      };

      await expect(verifyPrismaClientIdentity(mockPrisma)).rejects.toThrow(
        /CRITICAL SAFETY ABORT: Prisma Client identity query returned no rows/
      );
    });

    test('rejects invalid or missing PrismaClient instance', async () => {
      await expect(verifyPrismaClientIdentity(null)).rejects.toThrow(
        /Safety Violation: A valid PrismaClient instance is required for identity verification/
      );
    });
  });
});
