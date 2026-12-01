import { jest } from '@jest/globals';
import EventEmitter from 'events';
import {
  createIntegrationTestRunner,
  INTEGRATION_TEST_ADVISORY_LOCK_ID,
} from '../src/run-integration-tests.js';
import {
  verifyRunnerAdvisoryLockOwnership,
  setupTestDatabase,
} from './integration/helpers/testDatabase.js';

describe('Integration Test Runner Safety & Lifecycle Tests (Milestone B3.8.7 & B3.9.4)', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = 'postgresql://opsflow_test_app:test_password@localhost:5432/opsflow_test';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.clearAllMocks();
  });

  function createMockClient({
    db = 'opsflow_test',
    usr = 'opsflow_test_app',
    backendPid = 12345,
    lockAcquired = true,
    preFlightUsers = 0,
    postFlightUsers = 0,
    unlockSuccess = true,
    endError = null,
    onPreFlight = null,
    onPostFlight = null,
  } = {}) {
    const emitter = new EventEmitter();

    let preFlightCalled = false;
    const queryMock = jest.fn().mockImplementation((sql) => {
      // Identity query
      if (sql.includes('current_database()')) {
        return Promise.resolve({ rows: [{ db, usr, pid: backendPid }] });
      }
      // Advisory lock query
      if (sql.includes('pg_try_advisory_lock')) {
        return Promise.resolve({ rows: [{ acquired: lockAcquired }] });
      }
      // Advisory unlock query
      if (sql.includes('pg_advisory_unlock')) {
        return Promise.resolve({ rows: [{ unlocked: unlockSuccess }] });
      }
      // Pre-flight or post-flight table counts
      if (sql.includes('SELECT count(*) FROM "users"')) {
        if (!preFlightCalled) {
          preFlightCalled = true;
          if (onPreFlight) onPreFlight(emitter);
          return Promise.resolve({
            rows: [{
              users: String(preFlightUsers),
              organizations: '0',
              memberships: '0',
              sessions: '0',
              auth_tokens: '0',
              invitations: '0',
            }],
          });
        } else {
          if (onPostFlight) onPostFlight(emitter);
          return Promise.resolve({
            rows: [{
              users: String(postFlightUsers),
              organizations: '0',
              memberships: '0',
              sessions: '0',
              auth_tokens: '0',
              invitations: '0',
            }],
          });
        }
      }
      return Promise.resolve({ rows: [] });
    });

    const connectMock = jest.fn().mockResolvedValue();
    const endMock = endError ? jest.fn().mockRejectedValue(endError) : jest.fn().mockResolvedValue();

    class MockClient extends EventEmitter {
      constructor() {
        super();
        this.connect = connectMock;
        this.query = queryMock;
        this.end = endMock;
        // Forward emitter triggers
        emitter.on('error', (err) => this.emit('error', err));
        emitter.on('end', () => this.emit('end'));
      }
    }

    return { MockClient, connectMock, queryMock, endMock, emitter };
  }

  function createMockChildProcess({ exitCode = 0, emitError = null, delayMs = 0 } = {}) {
    const child = new EventEmitter();
    child.pid = 99999;
    child.killed = false;
    child.exitCode = null;
    child.signalCode = null;
    child.kill = jest.fn().mockImplementation((_sig) => {
      child.killed = true;
      child.exitCode = 1;
      child.emit('exit', 1, null);
      child.emit('close', 1, null);
    });

    const spawnFn = jest.fn().mockImplementation(() => {
      if (delayMs > 0) {
        setTimeout(() => {
          if (emitError) {
            child.emit('error', emitError);
          } else {
            child.exitCode = exitCode;
            child.emit('exit', exitCode, null);
            child.emit('close', exitCode, null);
          }
        }, delayMs);
      } else {
        process.nextTick(() => {
          if (emitError) {
            child.emit('error', emitError);
          } else {
            child.exitCode = exitCode;
            child.emit('exit', exitCode, null);
            child.emit('close', exitCode, null);
          }
        });
      }
      return child;
    });

    return { child, spawnFn };
  }

  describe('1. Runner Startup, Lifecycle & Successful Execution', () => {
    test('successful runner execution acquires lock, spawns child, verifies clean DB, unlocks and closes connection', async () => {
      const { MockClient, connectMock, queryMock, endMock } = createMockClient();
      const { spawnFn } = createMockChildProcess({ exitCode: 0 });
      const mockLogger = { log: jest.fn(), error: jest.fn() };

      const runner = createIntegrationTestRunner({
        ClientClass: MockClient,
        spawnFn,
        logger: mockLogger,
      });

      const exitCode = await runner.run(['test-suite-arg']);

      expect(exitCode).toBe(0);
      expect(connectMock).toHaveBeenCalledTimes(1);
      expect(queryMock).toHaveBeenCalledWith(
        'SELECT current_database() as db, current_user as usr, pg_backend_pid() as pid;'
      );
      expect(queryMock).toHaveBeenCalledWith('SELECT pg_try_advisory_lock($1) as acquired;', [
        INTEGRATION_TEST_ADVISORY_LOCK_ID,
      ]);
      expect(queryMock).toHaveBeenCalledWith('SELECT pg_advisory_unlock($1) as unlocked;', [
        INTEGRATION_TEST_ADVISORY_LOCK_ID,
      ]);
      expect(endMock).toHaveBeenCalledTimes(1);
      expect(spawnFn).toHaveBeenCalledTimes(1);
    });

    test('aborts with error if another process holds the advisory lock', async () => {
      const { MockClient, endMock } = createMockClient({ lockAcquired: false });
      const { spawnFn } = createMockChildProcess();
      const mockLogger = { log: jest.fn(), error: jest.fn() };

      const runner = createIntegrationTestRunner({
        ClientClass: MockClient,
        spawnFn,
        logger: mockLogger,
      });

      await expect(runner.run()).rejects.toThrow(
        /CRITICAL SAFETY ABORT: Another integration test process is currently holding the exclusive PostgreSQL advisory lock/
      );

      expect(spawnFn).not.toHaveBeenCalled();
      expect(endMock).toHaveBeenCalledTimes(1);
    });

    test('aborts with error if lock connection connects to unexpected database or role', async () => {
      const { MockClient, endMock } = createMockClient({ db: 'opsflow_dev', usr: 'opsflow_app' });
      const { spawnFn } = createMockChildProcess();
      const mockLogger = { log: jest.fn(), error: jest.fn() };

      const runner = createIntegrationTestRunner({
        ClientClass: MockClient,
        spawnFn,
        logger: mockLogger,
      });

      await expect(runner.run()).rejects.toThrow(
        /CRITICAL SAFETY ABORT: Dedicated lock connection connected to unexpected database "opsflow_dev"/
      );

      expect(spawnFn).not.toHaveBeenCalled();
      expect(endMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('2. Child Process Lifecycle, Spawn vs Runtime Errors & Exit Code Preservation', () => {
    test('handles child process spawn failure cleanly without hanging (spawn never succeeded)', async () => {
      const { MockClient } = createMockClient();
      const spawnFn = jest.fn().mockImplementation(() => {
        throw new Error('EACCES: Permission denied while spawning jest');
      });
      const mockLogger = { log: jest.fn(), error: jest.fn() };

      const runner = createIntegrationTestRunner({
        ClientClass: MockClient,
        spawnFn,
        logger: mockLogger,
      });

      await expect(runner.run()).rejects.toThrow(
        /Failed to spawn child integration test process: EACCES/
      );
    });

    test('child process non-zero exit code is preserved and returned', async () => {
      const { MockClient } = createMockClient();
      const { spawnFn } = createMockChildProcess({ exitCode: 2 });
      const mockLogger = { log: jest.fn(), error: jest.fn() };

      const runner = createIntegrationTestRunner({
        ClientClass: MockClient,
        spawnFn,
        logger: mockLogger,
      });

      const exitCode = await runner.run();
      expect(exitCode).toBe(2);
    });

    test('handles child process error event after startup: does not assume termination, initiates safe shutdown', async () => {
      const { MockClient } = createMockClient();
      const child = new EventEmitter();
      child.pid = 99999;
      child.killed = false;
      child.exitCode = null;
      child.kill = jest.fn().mockImplementation((_sig) => {
        child.killed = true;
        child.exitCode = 1;
        process.nextTick(() => {
          child.emit('exit', 1, null);
          child.emit('close', 1, null);
        });
      });

      const spawnFn = jest.fn().mockImplementation(() => {
        process.nextTick(() => {
          child.emit('spawn');
          process.nextTick(() => {
            child.emit('error', new Error('IPC stream error'));
          });
        });
        return child;
      });

      const mockLogger = { log: jest.fn(), error: jest.fn() };

      const runner = createIntegrationTestRunner({
        ClientClass: MockClient,
        spawnFn,
        logger: mockLogger,
      });

      await expect(runner.run()).rejects.toThrow('IPC stream error');
      expect(child.kill).toHaveBeenCalledWith('SIGTERM');
    });

    test('interrupted test execution overrides exit code 0 to non-zero exit code (1)', async () => {
      const { MockClient } = createMockClient();
      const child = new EventEmitter();
      child.pid = 99999;
      child.killed = false;
      child.exitCode = null;
      child.kill = jest.fn().mockImplementation(() => {
        child.killed = true;
        child.exitCode = 0; // Exits with 0 despite signal
        process.nextTick(() => {
          child.emit('exit', 0, null);
          child.emit('close', 0, null);
        });
      });

      const spawnFn = jest.fn().mockReturnValue(child);
      const mockLogger = { log: jest.fn(), error: jest.fn() };

      const runner = createIntegrationTestRunner({
        ClientClass: MockClient,
        spawnFn,
        logger: mockLogger,
        gracefulTimeoutMs: 100,
      });

      const runPromise = runner.run();
      await new Promise((r) => setTimeout(r, 10));

      // Emit interruption signal
      process.emit('SIGINT', 'SIGINT');

      const code = await runPromise;
      expect(code).toBe(1); // Must be non-zero (1) because it was interrupted!
    });
  });

  describe('3. Database State Integrity, Pre/Post Flight Checks & Lock Loss', () => {
    test('unexpected pre-existing records cause immediate non-destructive abort', async () => {
      const { MockClient } = createMockClient({ preFlightUsers: 3 });
      const { spawnFn } = createMockChildProcess();
      const mockLogger = { log: jest.fn(), error: jest.fn() };

      const runner = createIntegrationTestRunner({
        ClientClass: MockClient,
        spawnFn,
        logger: mockLogger,
      });

      await expect(runner.run()).rejects.toThrow(
        /Safety Abort: Unexpected pre-existing records detected in opsflow_test prior to integration test execution: users: 3/
      );

      expect(spawnFn).not.toHaveBeenCalled();
    });

    test('residual records detected after Jest exit cause runner failure (cannot exit with 0)', async () => {
      const { MockClient } = createMockClient({ preFlightUsers: 0, postFlightUsers: 1 });
      const { spawnFn } = createMockChildProcess({ exitCode: 0 });
      const mockLogger = { log: jest.fn(), error: jest.fn() };

      const runner = createIntegrationTestRunner({
        ClientClass: MockClient,
        spawnFn,
        logger: mockLogger,
      });

      await expect(runner.run()).rejects.toThrow(
        /CRITICAL SAFETY VIOLATION: Residual test records detected after test execution: users: 1/
      );
    });

    test('lock loss before spawning prevents test execution', async () => {
      const { MockClient } = createMockClient({
        onPreFlight: (emitter) => {
          emitter.emit('error', new Error('Connection severed abruptly'));
        },
      });
      const { spawnFn } = createMockChildProcess();
      const mockLogger = { log: jest.fn(), error: jest.fn() };

      const runner = createIntegrationTestRunner({
        ClientClass: MockClient,
        spawnFn,
        logger: mockLogger,
      });

      await expect(runner.run()).rejects.toThrow(
        /CRITICAL SAFETY FAILURE: Dedicated lock connection was lost before spawning test process!/
      );
      expect(spawnFn).not.toHaveBeenCalled();
    });

    test('lock loss after post-flight verification causes runner failure', async () => {
      const { MockClient } = createMockClient({
        onPostFlight: (emitter) => {
          emitter.emit('end');
        },
      });
      const { spawnFn } = createMockChildProcess({ exitCode: 0 });
      const mockLogger = { log: jest.fn(), error: jest.fn() };

      const runner = createIntegrationTestRunner({
        ClientClass: MockClient,
        spawnFn,
        logger: mockLogger,
      });

      await expect(runner.run()).rejects.toThrow(
        /CRITICAL SAFETY FAILURE: Dedicated lock connection was lost during post-flight verification!/
      );
    });
  });

  describe('4. Confirmed Termination, Idempotent Shutdown & Advisory Unlock Safety (B3.9.4 Core)', () => {
    test('child.killed is true but the child is still running: forced termination fallback still executes', async () => {
      const { MockClient } = createMockClient();
      const child = new EventEmitter();
      child.pid = 99999;
      child.killed = false;
      child.exitCode = null;

      // When SIGTERM is sent, child.killed becomes true, but child is STILL RUNNING (no exit/close)
      child.kill = jest.fn().mockImplementation((sig) => {
        if (sig === 'SIGTERM') {
          child.killed = true;
          // Note: child does NOT emit exit/close here! It remains running.
        }
      });

      const spawnFn = jest.fn().mockReturnValue(child);
      const mockForceKillFn = jest.fn().mockImplementation(() => {
        // Forced kill arrives; now child exits
        child.exitCode = 1;
        process.nextTick(() => {
          child.emit('exit', 1, 'SIGKILL');
          child.emit('close', 1, 'SIGKILL');
        });
        return Promise.resolve();
      });

      const mockLogger = { log: jest.fn(), error: jest.fn() };

      const runner = createIntegrationTestRunner({
        ClientClass: MockClient,
        spawnFn,
        forceKillFn: mockForceKillFn,
        logger: mockLogger,
        gracefulTimeoutMs: 30, // 30ms timeout
      });

      const runPromise = runner.run();
      await new Promise((r) => setTimeout(r, 10));

      // Trigger SIGTERM
      process.emit('SIGTERM', 'SIGTERM');

      const code = await runPromise;
      expect(code).toBe(1);
      expect(child.kill).toHaveBeenCalledWith('SIGTERM');
      // Proves: even though child.killed was true, forced termination still executed!
      expect(mockForceKillFn).toHaveBeenCalledTimes(1);
    });

    test('advisory unlock strictly waits for confirmed child termination (does not unlock while child is running)', async () => {
      const { MockClient, queryMock } = createMockClient();
      const child = new EventEmitter();
      child.pid = 99999;
      child.killed = false;
      child.exitCode = null;

      let unlockCalledWhileChildAlive = false;

      // Track if advisory unlock is attempted before child terminates
      queryMock.mockImplementation((sql) => {
        if (sql.includes('current_database()')) {
          return Promise.resolve({ rows: [{ db: 'opsflow_test', usr: 'opsflow_test_app', pid: 12345 }] });
        }
        if (sql.includes('pg_try_advisory_lock')) {
          return Promise.resolve({ rows: [{ acquired: true }] });
        }
        if (sql.includes('SELECT count(*) FROM "users"')) {
          return Promise.resolve({
            rows: [{ users: '0', organizations: '0', memberships: '0', sessions: '0', auth_tokens: '0', invitations: '0' }],
          });
        }
        if (sql.includes('pg_advisory_unlock')) {
          if (child.exitCode === null) {
            unlockCalledWhileChildAlive = true;
          }
          return Promise.resolve({ rows: [{ unlocked: true }] });
        }
        return Promise.resolve({ rows: [] });
      });

      child.kill = jest.fn().mockImplementation((_sig) => {
        child.killed = true;
        // Delay child exit by 40ms to simulate slow shutdown
        setTimeout(() => {
          child.exitCode = 0;
          child.emit('exit', 0, null);
          child.emit('close', 0, null);
        }, 40);
      });

      const spawnFn = jest.fn().mockReturnValue(child);
      const mockLogger = { log: jest.fn(), error: jest.fn() };

      const runner = createIntegrationTestRunner({
        ClientClass: MockClient,
        spawnFn,
        logger: mockLogger,
        gracefulTimeoutMs: 150,
      });

      const runPromise = runner.run();
      await new Promise((r) => setTimeout(r, 10));

      // Trigger SIGINT to initiate shutdown
      process.emit('SIGINT', 'SIGINT');

      await runPromise;

      // Crucial assertion: Advisory unlock was NEVER called while child was still alive!
      expect(unlockCalledWhileChildAlive).toBe(false);
      expect(queryMock).toHaveBeenCalledWith('SELECT pg_advisory_unlock($1) as unlocked;', [
        INTEGRATION_TEST_ADVISORY_LOCK_ID,
      ]);
    });

    test('repeated shutdown requests (SIGINT, SIGTERM, lock errors) do not create duplicate termination operations', async () => {
      const { MockClient, emitter } = createMockClient();
      const child = new EventEmitter();
      child.pid = 99999;
      child.killed = false;
      child.exitCode = null;

      child.kill = jest.fn().mockImplementation((_sig) => {
        child.killed = true;
        // Delayed exit
        setTimeout(() => {
          child.exitCode = 1;
          child.emit('exit', 1, null);
          child.emit('close', 1, null);
        }, 30);
      });

      const spawnFn = jest.fn().mockReturnValue(child);
      const mockLogger = { log: jest.fn(), error: jest.fn() };

      const runner = createIntegrationTestRunner({
        ClientClass: MockClient,
        spawnFn,
        logger: mockLogger,
        gracefulTimeoutMs: 200,
      });

      const runPromise = runner.run();
      await new Promise((r) => setTimeout(r, 10));

      // Trigger multiple concurrent / rapid shutdown requests
      process.emit('SIGINT', 'SIGINT');
      process.emit('SIGTERM', 'SIGTERM');
      emitter.emit('error', new Error('Simultaneous lock socket drop'));
      emitter.emit('end');

      await expect(runPromise).rejects.toThrow(
        /CRITICAL SAFETY FAILURE: The dedicated lock connection was lost during test execution!/
      );

      // Verify that SIGTERM was only sent once (idempotent termination operation)
      expect(child.kill).toHaveBeenCalledTimes(1);
      expect(child.kill).toHaveBeenCalledWith('SIGTERM');

      // Verify logger initiated termination only once
      const initiationLogs = mockLogger.error.mock.calls.filter((c) =>
        c[0].includes('Initiating child process termination')
      );
      expect(initiationLogs.length).toBe(1);
    });

    test('forced termination failure is reported and not silently ignored', async () => {
      const { MockClient } = createMockClient();
      const child = new EventEmitter();
      child.pid = 99999;
      child.killed = false;
      child.exitCode = null;

      child.kill = jest.fn().mockImplementation(() => {
        child.killed = true;
        // Does not exit
      });

      const spawnFn = jest.fn().mockReturnValue(child);
      const mockForceKillFn = jest.fn().mockImplementation(() => {
        // Simulate forced kill error (e.g., EPERM)
        throw new Error('EPERM: Operation not permitted during forced kill');
      });

      const mockLogger = { log: jest.fn(), error: jest.fn() };

      const runner = createIntegrationTestRunner({
        ClientClass: MockClient,
        spawnFn,
        forceKillFn: mockForceKillFn,
        logger: mockLogger,
        gracefulTimeoutMs: 20,
      });

      const runPromise = runner.run();
      await new Promise((r) => setTimeout(r, 10));

      process.emit('SIGTERM', 'SIGTERM');

      // Wait a moment for graceful timeout to trigger force kill, then emit child exit so runner settles
      setTimeout(() => {
        child.exitCode = 1;
        child.emit('exit', 1, null);
        child.emit('close', 1, null);
      }, 50);

      // Must reject with the forced kill failure!
      await expect(runPromise).rejects.toThrow('EPERM: Operation not permitted during forced kill');
    });

    test('Windows taskkill process startup error is handled and reported', async () => {
      const { MockClient } = createMockClient();
      const child = new EventEmitter();
      child.pid = 99999;
      child.killed = false;
      child.exitCode = null;

      child.kill = jest.fn().mockImplementation(() => {
        child.killed = true;
      });

      const spawnFn = jest.fn().mockReturnValue(child);

      // Inject taskkillSpawnFn that fails to start
      const taskkillSpawnFn = jest.fn().mockImplementation(() => {
        throw new Error('taskkill.exe not found on PATH');
      });

      const mockLogger = { log: jest.fn(), error: jest.fn() };

      // Ensure platform is win32 for this test
      const originalPlatform = process.platform;
      Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });

      try {
        const runner = createIntegrationTestRunner({
          ClientClass: MockClient,
          spawnFn,
          taskkillSpawnFn,
          logger: mockLogger,
          gracefulTimeoutMs: 20,
        });

        const runPromise = runner.run();
        await new Promise((r) => setTimeout(r, 10));

        process.emit('SIGTERM', 'SIGTERM');

        setTimeout(() => {
          child.exitCode = 1;
          child.emit('exit', 1, null);
          child.emit('close', 1, null);
        }, 50);

        await expect(runPromise).rejects.toThrow(/Failed to start taskkill process: taskkill\.exe not found on PATH/);
      } finally {
        Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
      }
    });

    test('Windows taskkill non-zero exit code is handled and reported', async () => {
      const { MockClient } = createMockClient();
      const child = new EventEmitter();
      child.pid = 99999;
      child.killed = false;
      child.exitCode = null;

      child.kill = jest.fn().mockImplementation(() => {
        child.killed = true;
      });

      const spawnFn = jest.fn().mockReturnValue(child);

      // Inject taskkill process that exits with code 1 and error output
      const taskkillSpawnFn = jest.fn().mockImplementation(() => {
        const tk = new EventEmitter();
        tk.stderr = new EventEmitter();
        process.nextTick(() => {
          tk.stderr.emit('data', Buffer.from('ERROR: Access is denied.'));
          process.nextTick(() => {
            tk.emit('close', 1);
          });
        });
        return tk;
      });

      const mockLogger = { log: jest.fn(), error: jest.fn() };

      const originalPlatform = process.platform;
      Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });

      try {
        const runner = createIntegrationTestRunner({
          ClientClass: MockClient,
          spawnFn,
          taskkillSpawnFn,
          logger: mockLogger,
          gracefulTimeoutMs: 20,
        });

        const runPromise = runner.run();
        await new Promise((r) => setTimeout(r, 10));

        process.emit('SIGTERM', 'SIGTERM');

        setTimeout(() => {
          child.exitCode = 1;
          child.emit('exit', 1, null);
          child.emit('close', 1, null);
        }, 60);

        await expect(runPromise).rejects.toThrow(
          /taskkill failed with non-zero exit code 1: ERROR: Access is denied\./
        );
      } finally {
        Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
      }
    });

    test('unsuccessful advisory unlock produces a runner error', async () => {
      const { MockClient } = createMockClient({ unlockSuccess: false });
      const { spawnFn } = createMockChildProcess({ exitCode: 0 });
      const mockLogger = { log: jest.fn(), error: jest.fn() };

      const runner = createIntegrationTestRunner({
        ClientClass: MockClient,
        spawnFn,
        logger: mockLogger,
      });

      await expect(runner.run()).rejects.toThrow(
        /CRITICAL: PostgreSQL reported advisory lock was not held or could not be unlocked/
      );
    });

    test('connection cleanup failure is not silently ignored', async () => {
      const { MockClient } = createMockClient({ endError: new Error('Socket teardown error') });
      const { spawnFn } = createMockChildProcess({ exitCode: 0 });
      const mockLogger = { log: jest.fn(), error: jest.fn() };

      const runner = createIntegrationTestRunner({
        ClientClass: MockClient,
        spawnFn,
        logger: mockLogger,
      });

      await expect(runner.run()).rejects.toThrow('Socket teardown error');
    });
  });

  describe('5. Entry-Point Protection & Live PostgreSQL Lock Ownership Verification', () => {
    test('direct integration test invocation without runner coordination is rejected by setupTestDatabase', async () => {
      delete process.env.OPSFLOW_INTEGRATION_LOCK_ACTIVE;
      delete process.env.OPSFLOW_RUNNER_LOCK_BACKEND_PID;

      await expect(setupTestDatabase()).rejects.toThrow(
        /CRITICAL SAFETY ABORT: Integration tests must be executed via the dedicated integration test runner/
      );
    });

    test('runner advisory lock ownership fails if backend PID is missing or invalid', async () => {
      const mockPrisma = {
        $queryRaw: jest.fn().mockResolvedValue([]),
      };

      await expect(verifyRunnerAdvisoryLockOwnership(mockPrisma, null)).rejects.toThrow(
        /CRITICAL SAFETY ABORT: Integration tests cannot be executed directly without an active runner lock backend PID/
      );
    });

    test('runner advisory lock ownership succeeds when pg_locks confirms granted lock on backend PID', async () => {
      const mockPrisma = {
        $queryRaw: jest.fn().mockResolvedValue([
          { pid: 12345, granted: true },
        ]),
      };

      const result = await verifyRunnerAdvisoryLockOwnership(mockPrisma, '12345');
      expect(result).toBe(true);
      expect(mockPrisma.$queryRaw).toHaveBeenCalled();
    });

    test('runner advisory lock ownership rejects spoofed PID when pg_locks has no matching granted lock', async () => {
      const mockPrisma = {
        $queryRaw: jest.fn().mockResolvedValue([
          { pid: 99999, granted: true }, // Different PID holds the lock
        ]),
      };

      await expect(verifyRunnerAdvisoryLockOwnership(mockPrisma, '12345')).rejects.toThrow(
        /CRITICAL SAFETY ABORT: Runner advisory lock ownership could not be verified in PostgreSQL! Expected lock ID 84729104 on backend PID 12345/
      );
    });
  });
});
