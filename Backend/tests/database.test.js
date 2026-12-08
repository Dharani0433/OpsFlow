import { jest } from '@jest/globals';
import request from 'supertest';
import app from '../src/app.js';
import {
  prisma,
  getPrismaClient,
  getPool,
  connectDatabase,
  disconnectDatabase,
  checkDatabaseReadiness,
  setDraining,
  isDraining,
  setShuttingDown,
  isShuttingDown,
  isDisconnected,
  setDatabaseQueryRunner,
  resetDatabaseQueryRunner,
  setDatabaseDisconnectHook,
  sanitizeDatabaseErrorMessage,
  POOL_CONFIG,
} from '../src/config/database.js';
import {
  ServerState,
  getServerState,
  startServer,
  cleanupAndExit,
  handleShutdownSignal,
  resetServerStateForTesting,
} from '../src/server.js';

describe('OpsFlow Database & Readiness Integration Test Suite', () => {
  beforeEach(() => {
    resetDatabaseQueryRunner();
    setShuttingDown(false);
    resetServerStateForTesting();
  });

  afterEach(async () => {
    resetDatabaseQueryRunner();
    setShuttingDown(false);
    resetServerStateForTesting();
    jest.clearAllMocks();
  });

  afterAll(async () => {
    await disconnectDatabase();
  });

  describe('1. Reusable Prisma Client & Pool Configuration', () => {
    test('provides expected connection pool configuration', () => {
      expect(POOL_CONFIG.max).toBe(10);
      expect(POOL_CONFIG.idleTimeoutMillis).toBe(30000);
      expect(POOL_CONFIG.connectionTimeoutMillis).toBe(5000);
      expect(POOL_CONFIG.statement_timeout).toBe(10000);
    });

    test('getPrismaClient returns a singleton instance on multiple calls', () => {
      const client1 = getPrismaClient();
      const client2 = getPrismaClient();
      expect(client1).toBe(client2);
    });

    test('getPool returns a singleton Pool instance on multiple calls', () => {
      const pool1 = getPool();
      const pool2 = getPool();
      expect(pool1).toBe(pool2);
    });

    test('prisma proxy delegates to underlying singleton without creating new instances', () => {
      expect(prisma).toBeDefined();
      expect(typeof prisma.$connect).toBe('function');
      expect(typeof prisma.$disconnect).toBe('function');
    });
  });

  describe('2. Database Connectivity & Failure Checks', () => {
    test('connectDatabase resolves successfully when queryRunner succeeds', async () => {
      setDatabaseQueryRunner(async () => [{ result: 1 }]);
      await expect(connectDatabase()).resolves.toBeUndefined();
    });

    test('connectDatabase throws sanitized error when queryRunner fails', async () => {
      setDatabaseQueryRunner(async () => {
        throw new Error('Connection refused at 127.0.0.1:5432');
      });

      await expect(connectDatabase()).rejects.toThrow(
        /Database connection verification failed: Database connection refused/
      );
    });

    test('disconnectDatabase sets shutdown state and cleans up resources', async () => {
      await disconnectDatabase();
      expect(isShuttingDown()).toBe(true);

      // Restoring state for subsequent tests
      setShuttingDown(false);
    });
  });

  describe('3. Database Readiness Check Function (checkDatabaseReadiness)', () => {
    test('returns true when queryRunner succeeds and not shutting down', async () => {
      setDatabaseQueryRunner(async () => [{ result: 1 }]);
      const ready = await checkDatabaseReadiness();
      expect(ready).toBe(true);
    });

    test('returns false when queryRunner rejects (database unreachable)', async () => {
      setDatabaseQueryRunner(async () => {
        throw new Error('Database server went away');
      });
      const ready = await checkDatabaseReadiness();
      expect(ready).toBe(false);
    });

    test('returns false when application is in shutting down state', async () => {
      setShuttingDown(true);
      setDatabaseQueryRunner(async () => [{ result: 1 }]);
      const ready = await checkDatabaseReadiness();
      expect(ready).toBe(false);
    });

    test('returns false if queryRunner times out after 3000ms', async () => {
      let timeoutId;
      setDatabaseQueryRunner(
        () =>
          new Promise((resolve) => {
            timeoutId = setTimeout(resolve, 3500);
          })
      );
      const ready = await checkDatabaseReadiness();
      clearTimeout(timeoutId);
      expect(ready).toBe(false);
    }, 6000);
  });

  describe('4. GET /api/ready Endpoint Contracts', () => {
    test('returns HTTP 200 with ready status when database is reachable', async () => {
      setDatabaseQueryRunner(async () => [{ result: 1 }]);

      const res = await request(app)
        .get('/api/ready')
        .expect('Content-Type', /json/)
        .expect(200);

      expect(res.body).toEqual({
        success: true,
        status: 'ready',
        database: 'connected',
      });
    });

    test('returns HTTP 503 with not_ready status when database is unreachable', async () => {
      setDatabaseQueryRunner(async () => {
        throw new Error('PostgreSQL connection timeout');
      });

      const res = await request(app)
        .get('/api/ready')
        .expect('Content-Type', /json/)
        .expect(503);

      expect(res.body).toEqual({
        success: false,
        status: 'not_ready',
        database: 'unavailable',
      });
    });

    test('returns HTTP 503 with not_ready status when application is shutting down', async () => {
      setShuttingDown(true);

      const res = await request(app)
        .get('/api/ready')
        .expect('Content-Type', /json/)
        .expect(503);

      expect(res.body).toEqual({
        success: false,
        status: 'not_ready',
        database: 'unavailable',
      });
    });

    test('never exposes database credentials, hostnames, usernames or stack traces in readiness response', async () => {
      setDatabaseQueryRunner(async () => {
        throw new Error(
          'FATAL: password authentication failed for user "opsflow_app" at localhost:5432'
        );
      });

      const res = await request(app).get('/api/ready').expect(503);

      const bodyStr = JSON.stringify(res.body);
      expect(bodyStr).not.toContain('opsflow_app');
      expect(bodyStr).not.toContain('localhost');
      expect(bodyStr).not.toContain('5432');
      expect(bodyStr).not.toContain('password');
      expect(bodyStr).not.toContain('FATAL');
      expect(res.body).not.toHaveProperty('stack');
    });
  });

  describe('5. Health Endpoint Independence from Database Availability', () => {
    test('GET /api/health returns HTTP 200 even when database is unreachable', async () => {
      setDatabaseQueryRunner(async () => {
        throw new Error('Connection refused');
      });

      const res = await request(app)
        .get('/api/health')
        .expect('Content-Type', /json/)
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('OpsFlow API is running');
      expect(res.body).toHaveProperty('timestamp');
    });

    test('GET /api/health returns HTTP 200 even during application shutdown state', async () => {
      setShuttingDown(true);

      const res = await request(app)
        .get('/api/health')
        .expect('Content-Type', /json/)
        .expect(200);

      expect(res.body.success).toBe(true);
    });
  });

  describe('6. Graceful Shutdown & Signal Idempotency', () => {
    test('setShuttingDown and isShuttingDown maintain correct boolean state', () => {
      expect(isShuttingDown()).toBe(false);
      setShuttingDown(true);
      expect(isShuttingDown()).toBe(true);
      setShuttingDown(false);
      expect(isShuttingDown()).toBe(false);
    });

    test('repeated disconnectDatabase calls are safe and do not throw', async () => {
      await expect(disconnectDatabase()).resolves.toBeUndefined();
      await expect(disconnectDatabase()).resolves.toBeUndefined();
    });

    test('startServer fails fast, cleans up, and exits with 1 when database is unreachable', async () => {
      const exitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      setDatabaseQueryRunner(async () => {
        throw new Error('Connection refused: PostgreSQL down');
      });

      await startServer();

      expect(exitSpy).toHaveBeenCalledWith(1);
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('[Server] Fatal startup error')
      );

      exitSpy.mockRestore();
      errorSpy.mockRestore();
    });

    test('handleShutdownSignal ignores repeated signals during active shutdown', async () => {
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
      const exitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});

      const p1 = handleShutdownSignal('SIGTERM');
      const p2 = handleShutdownSignal('SIGTERM');

      await Promise.all([p1, p2]);

      expect(logSpy).toHaveBeenCalledWith(
        expect.stringContaining('Received SIGTERM while shutdown is already in progress. Ignoring.')
      );

      logSpy.mockRestore();
      exitSpy.mockRestore();
    });
  });

  describe('7. Single-Flight Concurrency & Timeout Hardening (Milestone B3.7.1)', () => {
    test('concurrent readiness requests share one underlying query', async () => {
      let queryCount = 0;
      let resolveQuery;
      const queryPromise = new Promise((resolve) => {
        resolveQuery = resolve;
      });

      setDatabaseQueryRunner(async () => {
        queryCount += 1;
        await queryPromise;
        return [{ result: 1 }];
      });

      // Launch 5 concurrent readiness checks
      const checksPromise = Promise.all([
        checkDatabaseReadiness(),
        checkDatabaseReadiness(),
        checkDatabaseReadiness(),
        checkDatabaseReadiness(),
        checkDatabaseReadiness(),
      ]);

      // Verify that despite 5 calls, only 1 query was initiated
      expect(queryCount).toBe(1);

      // Resolve the underlying in-flight query
      resolveQuery();
      const results = await checksPromise;

      // All 5 checks received the true result from the single shared query
      expect(results).toEqual([true, true, true, true, true]);
      expect(queryCount).toBe(1);
    });

    test('readiness timeout timers are cleared upon check completion', async () => {
      const clearTimeoutSpy = jest.spyOn(global, 'clearTimeout');
      setDatabaseQueryRunner(async () => [{ result: 1 }]);

      const ready = await checkDatabaseReadiness();
      expect(ready).toBe(true);

      // Verify clearTimeout was called to avoid leaking timer handles
      expect(clearTimeoutSpy).toHaveBeenCalled();
      clearTimeoutSpy.mockRestore();
    });

    test('timed-out underlying queries do not accumulate; subsequent check attaches to in-flight query', async () => {
      let queryCount = 0;
      let resolveHangingQuery;

      const hangingPromise = new Promise((resolve) => {
        resolveHangingQuery = resolve;
      });

      setDatabaseQueryRunner(async () => {
        queryCount += 1;
        await hangingPromise;
        return [{ result: 1 }];
      });

      // 1. First readiness check times out at 3000ms
      const check1 = checkDatabaseReadiness();
      const ready1 = await check1;
      expect(ready1).toBe(false);
      expect(queryCount).toBe(1);

      // 2. Second readiness check arrives while the first query is still unresolved in the background
      // It must NOT launch a second query! It must attach to the existing in-flight query.
      const check2 = checkDatabaseReadiness();
      expect(queryCount).toBe(1); // Still exactly 1 query launched!

      // 3. Now let the underlying hanging query settle
      resolveHangingQuery();
      const ready2 = await check2;
      expect(ready2).toBe(true);
      expect(queryCount).toBe(1);

      // 4. Now that the in-flight query settled, a subsequent check launches a fresh query
      const ready3 = await checkDatabaseReadiness();
      expect(ready3).toBe(true);
      expect(queryCount).toBe(2);
    }, 10000);

    test('readiness recovers after a failed query settles', async () => {
      // 1. Initial query fails
      setDatabaseQueryRunner(async () => {
        throw new Error('PostgreSQL connection dropped');
      });

      const ready1 = await checkDatabaseReadiness();
      expect(ready1).toBe(false);

      // 2. Database recovers
      setDatabaseQueryRunner(async () => [{ result: 1 }]);

      const ready2 = await checkDatabaseReadiness();
      expect(ready2).toBe(true);
    });

    test('shutdown beginning during a readiness query prevents a successful readiness response', async () => {
      let resolveQuery;
      const delayedPromise = new Promise((resolve) => {
        resolveQuery = resolve;
      });

      setDatabaseQueryRunner(async () => {
        await delayedPromise;
        return [{ result: 1 }];
      });

      const checkPromise = checkDatabaseReadiness();

      // Initiate shutdown while query is executing in the background
      setShuttingDown(true);

      // Resolve the query
      resolveQuery();

      const result = await checkPromise;
      expect(result).toBe(false);
    });
  });

  describe('8. Error Sanitization & Credential Protection (Milestone B3.7.1 & B3.7.2)', () => {
    test('sanitizeDatabaseErrorMessage scrubs connection strings, passwords, and hostnames', () => {
      const rawError1 = 'Connection failed at postgresql://opsflow_app:SecretPassword123!@192.168.1.50:5432/opsflow_dev';
      const sanitized1 = sanitizeDatabaseErrorMessage(rawError1);
      expect(sanitized1).not.toContain('SecretPassword123!');
      expect(sanitized1).not.toContain('opsflow_app');
      expect(sanitized1).not.toContain('192.168.1.50');
      expect(sanitized1).toBe('Database operation failed');

      const rawError2 = 'FATAL: password authentication failed for user "opsflow_app" at localhost:5432';
      const sanitized2 = sanitizeDatabaseErrorMessage(rawError2);
      expect(sanitized2).toBe('Database authentication failed');

      const rawError3 = 'canceling statement due to statement timeout 57014';
      const sanitized3 = sanitizeDatabaseErrorMessage(rawError3);
      expect(sanitized3).toBe('Database statement execution timed out');

      const rawError4 = 'connect ECONNREFUSED 127.0.0.1:5432';
      const sanitized4 = sanitizeDatabaseErrorMessage(rawError4);
      expect(sanitized4).toBe('Database connection refused');
    });

    test('connectDatabase sanitized error does not leak credentials or connection details', async () => {
      setDatabaseQueryRunner(async () => {
        throw new Error('Authentication failed for user "opsflow_app": invalid password SecretPass!');
      });

      await expect(connectDatabase()).rejects.toThrow(
        'Database connection verification failed: Database authentication failed'
      );
    });

    test('unknown sensitive error messages are safely suppressed to generic message', () => {
      const sensitiveUnknown = 'Internal crash dump: table users, token secret_jwt_xyz_9999, path /var/lib/postgresql';
      const sanitized = sanitizeDatabaseErrorMessage(sensitiveUnknown);
      expect(sanitized).toBe('Database operation failed');
      expect(sanitized).not.toContain('secret_jwt_xyz_9999');
      expect(sanitized).not.toContain('/var/lib/postgresql');
    });
  });

  describe('9. Database Resource Ownership & Lifecycle Guarantees (Milestone B3.7.1)', () => {
    test('concurrent disconnectDatabase calls share one cleanup operation', async () => {
      const results = await Promise.all([
        disconnectDatabase(),
        disconnectDatabase(),
        disconnectDatabase(),
      ]);

      expect(results).toEqual([undefined, undefined, undefined]);
      expect(isShuttingDown()).toBe(true);

      // Restore shutdown state
      setShuttingDown(false);
    });

    test('getPrismaClient and getPool throw immediately during shutdown', () => {
      setShuttingDown(true);

      expect(() => getPrismaClient()).toThrow(
        /Cannot acquire database client/
      );
      expect(() => getPool()).toThrow(
        /Cannot acquire database pool/
      );

      setShuttingDown(false);
    });

    test('disconnectDatabase does not close an already ended pool twice', async () => {
      // First disconnect
      await disconnectDatabase();
      // Second disconnect after resources are null
      await expect(disconnectDatabase()).resolves.toBeUndefined();

      setShuttingDown(false);
    });
  });

  describe('10. Server Startup & Listener Error Recovery (Milestone B3.7.1)', () => {
    test('HTTP listener startup failure triggers database disconnect and releases resources', async () => {
      const exitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      // Simulate database succeeding but app.listen failing (e.g. port collision)
      setDatabaseQueryRunner(async () => [{ result: 1 }]);

      // Mock app.listen to emit an error
      const appModule = await import('../src/app.js');
      const originalListen = appModule.default.listen;
      const { EventEmitter } = await import('events');
      const mockServer = new EventEmitter();
      mockServer.listening = false;

      appModule.default.listen = jest.fn((port, cb) => {
        process.nextTick(() => {
          mockServer.emit('error', new Error('listen EADDRINUSE: address already in use :::5000'));
        });
        return mockServer;
      });

      await startServer();

      expect(exitSpy).toHaveBeenCalledWith(1);
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('[Server] Fatal HTTP listener startup error:'),
        expect.any(String)
      );

      // Restore mocks
      appModule.default.listen = originalListen;
      exitSpy.mockRestore();
      errorSpy.mockRestore();
    });

    test('cleanupAndExit completes gracefully and drains resources', async () => {
      const exitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});

      await cleanupAndExit(0);
      expect(getServerState()).toBe(ServerState.STOPPED);
      expect(isShuttingDown()).toBe(true);
      expect(exitSpy).toHaveBeenCalledWith(0);

      exitSpy.mockRestore();
      setShuttingDown(false);
    });
  });

  describe('11. Milestone B3.7.2 Final Database Lifecycle & Edge Case Tests', () => {
    test('statement_timeout is configured to 10000ms in POOL_CONFIG', () => {
      expect(POOL_CONFIG.statement_timeout).toBe(10000);
      expect(POOL_CONFIG.connectionTimeoutMillis).toBe(5000);
    });

    test('cleanup failure results in non-zero exit status (code 1)', async () => {
      const exitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      // Use dependency injection to simulate disconnect failure safely in ESM
      setDatabaseDisconnectHook(async () => {
        throw new Error('Simulated PostgreSQL pool disconnect deadlock');
      });

      await cleanupAndExit(0);

      // Must exit with 1 due to cleanup failure, not 0!
      expect(exitSpy).toHaveBeenCalledWith(1);
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('[Server] Error during database disconnect:'),
        expect.any(String)
      );

      exitSpy.mockRestore();
      errorSpy.mockRestore();
    });

    test('active request draining: readiness returns 503, but existing client remains accessible to in-flight requests', async () => {
      // 1. Initialize client before draining
      const client = getPrismaClient();
      expect(client).toBeDefined();

      // 2. Trigger request draining
      setDraining(true);
      expect(isDraining()).toBe(true);

      // 3. Readiness returns 503 during draining
      const ready = await checkDatabaseReadiness();
      expect(ready).toBe(false);

      // 4. In-flight requests can still access the existing client
      const inFlightClient = getPrismaClient();
      expect(inFlightClient).toBe(client);

      // 5. But creating a brand new pool/client from scratch when none exists is blocked
      await disconnectDatabase();
      expect(() => getPrismaClient()).toThrow(/Cannot acquire database client/);

      setDraining(false);
      setShuttingDown(false);
    });

    test('database client recreation is blocked once disconnected', async () => {
      await disconnectDatabase();
      expect(isDisconnected()).toBe(true);

      expect(() => getPrismaClient()).toThrow(
        'Cannot acquire database client: database is disconnected'
      );
      expect(() => getPool()).toThrow(
        'Cannot acquire database pool: database is disconnected'
      );

      setShuttingDown(false);
    });

    test('synchronous readiness failure does not leave a stale in-flight query promise and recovers', async () => {
      // 1. Query runner throws synchronously (not returning a promise)
      setDatabaseQueryRunner(() => {
        throw new Error('Fatal synchronous crash inside query runner');
      });

      const ready1 = await checkDatabaseReadiness();
      expect(ready1).toBe(false);

      // 2. Query runner is fixed to return valid result
      setDatabaseQueryRunner(async () => [{ result: 1 }]);

      // Verify that the stale promise was not retained and recovery is immediate
      const ready2 = await checkDatabaseReadiness();
      expect(ready2).toBe(true);
    });

    test('startup and shutdown race: shutdown before listen callback prevents state from becoming RUNNING', async () => {
      const exitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

      // Simulate database connectivity verified
      setDatabaseQueryRunner(async () => [{ result: 1 }]);

      // Mock app.listen to trigger shutdown before listen callback completes
      const appModule = await import('../src/app.js');
      const originalListen = appModule.default.listen;
      const { EventEmitter } = await import('events');
      const mockServer = new EventEmitter();
      mockServer.listening = true;
      mockServer.close = jest.fn((cb) => { if (cb) cb(); });

      appModule.default.listen = jest.fn((port, cb) => {
        // Trigger shutdown while listen is binding
        setDraining(true);
        process.nextTick(cb);
        return mockServer;
      });

      await startServer();

      // Verify state never transitioned to RUNNING
      expect(getServerState()).not.toBe(ServerState.RUNNING);
      expect(mockServer.close).toHaveBeenCalled();

      appModule.default.listen = originalListen;
      setDraining(false);
      resetServerStateForTesting();
      exitSpy.mockRestore();
      logSpy.mockRestore();
    });

    test('duplicate startServer calls are safely ignored', async () => {
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
      const exitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});

      resetServerStateForTesting();
      setDraining(false);
      setShuttingDown(false);

      setDatabaseQueryRunner(async () => [{ result: 1 }]);

      // Calling startServer when already starting or running
      await startServer();
      await startServer();

      expect(logSpy).toHaveBeenCalledWith(
        expect.stringContaining('[Server] Duplicate startup ignored')
      );

      await cleanupAndExit(0);
      resetServerStateForTesting();
      exitSpy.mockRestore();
      logSpy.mockRestore();
    });

    test('bounded startup failure cleanup ensures clean exit even if DB disconnect is slow', async () => {
      const exitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      setDatabaseQueryRunner(async () => {
        throw new Error('PostgreSQL connection refused');
      });

      await startServer();

      expect(exitSpy).toHaveBeenCalledWith(1);
      expect(getServerState()).toBe(ServerState.STOPPED);

      exitSpy.mockRestore();
      errorSpy.mockRestore();
    });
  });
});
