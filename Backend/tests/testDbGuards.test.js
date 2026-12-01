import { jest } from '@jest/globals';
import {
  loadTestEnv,
  validateTestDatabaseUrl,
  verifyLiveTestDatabase,
  runAllTestDbGuards,
} from '../src/config/testDbGuards.js';

describe('OpsFlow Test Database Safety Guards Test Suite (Milestone B3.8.3)', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.clearAllMocks();
  });

  describe('1. loadTestEnv()', () => {
    test('enforces NODE_ENV="test"', () => {
      process.env.NODE_ENV = 'development';
      loadTestEnv();
      expect(process.env.NODE_ENV).toBe('test');
    });

    test('deletes SHADOW_DATABASE_URL to prevent shadow DB use during test migrations', () => {
      process.env.SHADOW_DATABASE_URL = 'postgresql://opsflow_app:secret@localhost:5432/opsflow_shadow';
      loadTestEnv();
      expect(process.env.SHADOW_DATABASE_URL).toBeUndefined();
    });

    test('throws if a non-existent custom path is provided', () => {
      expect(() => {
        loadTestEnv('/non/existent/path/.env.test');
      }).toThrow(/file not found/);
    });

    test('rejects if custom test env file lacks DATABASE_URL even when inherited', () => {
      const fs = jest.requireActual('fs');
      const os = jest.requireActual('os');
      const path = jest.requireActual('path');
      const tmpDir = os.tmpdir();
      const tmpEnvFile = path.join(tmpDir, `test_env_${Date.now()}.env`);
      fs.writeFileSync(tmpEnvFile, 'NODE_ENV=test\nPORT=5001\n');

      process.env.DATABASE_URL = 'postgresql://opsflow_app:inherited@localhost:5432/opsflow_dev';
      try {
        expect(() => {
          loadTestEnv(tmpEnvFile);
        }).toThrow(/must explicitly define a non-empty DATABASE_URL/);
      } finally {
        if (fs.existsSync(tmpEnvFile)) {
          fs.unlinkSync(tmpEnvFile);
        }
      }
    });
  });

  describe('2. validateTestDatabaseUrl()', () => {
    const validTestUrl = 'postgresql://opsflow_test_app:strongpassword123@localhost:5432/opsflow_test';

    test('accepts valid postgresql URL with localhost, port 5432, opsflow_test, opsflow_test_app', () => {
      const result = validateTestDatabaseUrl(validTestUrl, 'test');
      expect(result.valid).toBe(true);
      expect(result.host).toBe('localhost');
      expect(result.port).toBe(5432);
      expect(result.database).toBe('opsflow_test');
      expect(result.user).toBe('opsflow_test_app');
    });

    test('accepts valid 127.0.0.1 IP host', () => {
      const url = 'postgresql://opsflow_test_app:pwd@127.0.0.1:5432/opsflow_test';
      const result = validateTestDatabaseUrl(url, 'test');
      expect(result.valid).toBe(true);
      expect(result.host).toBe('127.0.0.1');
    });

    test('accepts "postgres:" scheme protocol', () => {
      const url = 'postgres://opsflow_test_app:pwd@localhost:5432/opsflow_test';
      const result = validateTestDatabaseUrl(url, 'test');
      expect(result.valid).toBe(true);
    });

    test('rejects if NODE_ENV is not "test"', () => {
      expect(() => {
        validateTestDatabaseUrl(validTestUrl, 'development');
      }).toThrow(/Safety Violation: NODE_ENV must be "test"/);

      expect(() => {
        validateTestDatabaseUrl(validTestUrl, 'production');
      }).toThrow(/Safety Violation: NODE_ENV must be "test"/);
    });

    test('rejects missing, empty, or non-string DATABASE_URL', () => {
      expect(() => validateTestDatabaseUrl(null, 'test')).toThrow(/DATABASE_URL is missing or empty/);
      expect(() => validateTestDatabaseUrl('', 'test')).toThrow(/DATABASE_URL is missing or empty/);
      expect(() => validateTestDatabaseUrl(12345, 'test')).toThrow(/DATABASE_URL is missing or empty/);
    });

    test('rejects malformed URL', () => {
      expect(() => validateTestDatabaseUrl('not_a_valid_url', 'test')).toThrow(/DATABASE_URL is not a valid URL/);
    });

    test('rejects unsupported protocol (e.g. mysql: or http:)', () => {
      const mysqlUrl = 'mysql://opsflow_test_app:pwd@localhost:5432/opsflow_test';
      expect(() => validateTestDatabaseUrl(mysqlUrl, 'test')).toThrow(/Invalid protocol "mysql:"/);
    });

    test('rejects remote or non-localhost hostnames', () => {
      const remoteUrl = 'postgresql://opsflow_test_app:pwd@remote-postgres.opsflow.internal:5432/opsflow_test';
      expect(() => validateTestDatabaseUrl(remoteUrl, 'test')).toThrow(/Test database must target localhost or 127\.0\.0\.1/);

      const ipUrl = 'postgresql://opsflow_test_app:pwd@192.168.1.100:5432/opsflow_test';
      expect(() => validateTestDatabaseUrl(ipUrl, 'test')).toThrow(/Test database must target localhost or 127\.0\.0\.1/);
    });

    test('rejects non-standard ports (must be 5432)', () => {
      const nonStdPortUrl = 'postgresql://opsflow_test_app:pwd@localhost:5433/opsflow_test';
      expect(() => validateTestDatabaseUrl(nonStdPortUrl, 'test')).toThrow(/Test database must target port 5432/);
    });

    test('CRITICAL SAFETY ABORT: rejects target development database "opsflow_dev"', () => {
      const devDbUrl = 'postgresql://opsflow_test_app:pwd@localhost:5432/opsflow_dev';
      expect(() => validateTestDatabaseUrl(devDbUrl, 'test')).toThrow(
        /CRITICAL SAFETY ABORT: Attempted to run test operation against development database "opsflow_dev"!/
      );
    });

    test('CRITICAL SAFETY ABORT: rejects target shadow database "opsflow_shadow"', () => {
      const shadowDbUrl = 'postgresql://opsflow_test_app:pwd@localhost:5432/opsflow_shadow';
      expect(() => validateTestDatabaseUrl(shadowDbUrl, 'test')).toThrow(
        /CRITICAL SAFETY ABORT: Attempted to run test operation against shadow database "opsflow_shadow"!/
      );
    });

    test('rejects arbitrary non-test database names', () => {
      const otherDbUrl = 'postgresql://opsflow_test_app:pwd@localhost:5432/opsflow_production';
      expect(() => validateTestDatabaseUrl(otherDbUrl, 'test')).toThrow(
        /Expected target database "opsflow_test"\. Received: "opsflow_production"/
      );
    });

    test('CRITICAL SAFETY ABORT: rejects development user role "opsflow_app"', () => {
      const devRoleUrl = 'postgresql://opsflow_app:pwd@localhost:5432/opsflow_test';
      expect(() => validateTestDatabaseUrl(devRoleUrl, 'test')).toThrow(
        /CRITICAL SAFETY ABORT: Attempted to connect using development role "opsflow_app" instead of test role!/
      );
    });

    test('rejects arbitrary non-test database user roles', () => {
      const postgresRoleUrl = 'postgresql://postgres:pwd@localhost:5432/opsflow_test';
      expect(() => validateTestDatabaseUrl(postgresRoleUrl, 'test')).toThrow(
        /Expected database user "opsflow_test_app"\. Received: "postgres"/
      );
    });

    test('accepts valid ?schema=public parameter', () => {
      const urlWithSchema = 'postgresql://opsflow_test_app:pwd@localhost:5432/opsflow_test?schema=public';
      const result = validateTestDatabaseUrl(urlWithSchema, 'test');
      expect(result.valid).toBe(true);
      expect(result.schema).toBe('public');
    });

    test('rejects unexpected non-public schema parameter', () => {
      const urlWithInvalidSchema = 'postgresql://opsflow_test_app:pwd@localhost:5432/opsflow_test?schema=custom_schema';
      expect(() => validateTestDatabaseUrl(urlWithInvalidSchema, 'test')).toThrow(
        /Expected schema "public"\. Received: "custom_schema"/
      );
    });

    test('rejects unexpected connection URL query parameters', () => {
      const urlWithExtraParam = 'postgresql://opsflow_test_app:pwd@localhost:5432/opsflow_test?schema=public&sslmode=disable';
      expect(() => validateTestDatabaseUrl(urlWithExtraParam, 'test')).toThrow(
        /Unexpected connection URL parameter "sslmode"/
      );
    });
  });

  describe('3. verifyLiveTestDatabase()', () => {
    test('succeeds when live query confirms database="opsflow_test" and user="opsflow_test_app"', async () => {
      const mockConnect = jest.fn().mockResolvedValue();
      const mockEnd = jest.fn().mockResolvedValue();
      const mockQuery = jest.fn().mockResolvedValue({
        rows: [{ db: 'opsflow_test', usr: 'opsflow_test_app' }],
      });

      class MockPgClient {
        constructor() {
          this.connect = mockConnect;
          this.end = mockEnd;
          this.query = mockQuery;
        }
      }

      const result = await verifyLiveTestDatabase('dummy_url', MockPgClient);
      expect(result.connected).toBe(true);
      expect(result.currentDatabase).toBe('opsflow_test');
      expect(result.currentUser).toBe('opsflow_test_app');
      expect(mockConnect).toHaveBeenCalledTimes(1);
      expect(mockQuery).toHaveBeenCalledWith('SELECT current_database() as db, current_user as usr;');
      expect(mockEnd).toHaveBeenCalledTimes(1);
    });

    test('CRITICAL SAFETY ABORT: rejects if live database returns "opsflow_dev"', async () => {
      const mockConnect = jest.fn().mockResolvedValue();
      const mockEnd = jest.fn().mockResolvedValue();
      const mockQuery = jest.fn().mockResolvedValue({
        rows: [{ db: 'opsflow_dev', usr: 'opsflow_test_app' }],
      });

      class MockPgClient {
        constructor() {
          this.connect = mockConnect;
          this.end = mockEnd;
          this.query = mockQuery;
        }
      }

      await expect(verifyLiveTestDatabase('dummy_url', MockPgClient)).rejects.toThrow(
        /CRITICAL SAFETY ABORT: Live database identity check returned database "opsflow_dev" instead of "opsflow_test"!/
      );
      expect(mockEnd).toHaveBeenCalledTimes(1);
    });

    test('CRITICAL SAFETY ABORT: rejects if live user returns "opsflow_app"', async () => {
      const mockConnect = jest.fn().mockResolvedValue();
      const mockEnd = jest.fn().mockResolvedValue();
      const mockQuery = jest.fn().mockResolvedValue({
        rows: [{ db: 'opsflow_test', usr: 'opsflow_app' }],
      });

      class MockPgClient {
        constructor() {
          this.connect = mockConnect;
          this.end = mockEnd;
          this.query = mockQuery;
        }
      }

      await expect(verifyLiveTestDatabase('dummy_url', MockPgClient)).rejects.toThrow(
        /CRITICAL SAFETY ABORT: Live database identity check returned user "opsflow_app" instead of "opsflow_test_app"!/
      );
      expect(mockEnd).toHaveBeenCalledTimes(1);
    });

    test('handles connection failure and ensures client.end() is called', async () => {
      const mockConnect = jest.fn().mockRejectedValue(new Error('Connection refused'));
      const mockEnd = jest.fn().mockResolvedValue();

      class MockPgClient {
        constructor() {
          this.connect = mockConnect;
          this.end = mockEnd;
          this.query = jest.fn();
        }
      }

      await expect(verifyLiveTestDatabase('dummy_url', MockPgClient)).rejects.toThrow('Connection refused');
      expect(mockEnd).toHaveBeenCalledTimes(1);
    });
  });

  describe('4. runAllTestDbGuards() Orchestration', () => {
    test('executes full guard suite successfully with mock client', async () => {
      const mockConnect = jest.fn().mockResolvedValue();
      const mockEnd = jest.fn().mockResolvedValue();
      const mockQuery = jest.fn().mockResolvedValue({
        rows: [{ db: 'opsflow_test', usr: 'opsflow_test_app' }],
      });

      class MockPgClient {
        constructor() {
          this.connect = mockConnect;
          this.end = mockEnd;
          this.query = mockQuery;
        }
      }

      // Ensure DATABASE_URL is set for test
      process.env.DATABASE_URL = 'postgresql://opsflow_test_app:secret@localhost:5432/opsflow_test';
      process.env.NODE_ENV = 'test';

      const result = await runAllTestDbGuards(null, MockPgClient);
      expect(result.urlValidation.valid).toBe(true);
      expect(result.liveVerification.currentDatabase).toBe('opsflow_test');
      expect(result.liveVerification.currentUser).toBe('opsflow_test_app');
    });
  });
});
