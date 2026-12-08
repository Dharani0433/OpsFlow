import { jest } from '@jest/globals';
import {
  trackRecord,
  untrackRecord,
  resetTrackedRecords,
  getTrackedRecords,
  verifyNoUnexpectedPreExistingRecords,
  cleanTrackedRecords,
  verifyAllTablesEmpty,
  setSafetyAssertionHook,
  resetSafetyAssertionHook,
} from './integration/helpers/cleanup.js';

describe('Safe Cleanup & Pre-Test Guard Regression Tests', () => {
  const originalEnv = { ...process.env };

  beforeAll(() => {
    setSafetyAssertionHook(async () => {});
  });

  beforeEach(() => {
    resetTrackedRecords();
  });

  afterEach(() => {
    resetTrackedRecords();
    jest.clearAllMocks();
  });

  afterAll(() => {
    resetSafetyAssertionHook();
    process.env = { ...originalEnv };
  });

  describe('1. Pre-Test Unexpected Record Detection & Abort', () => {
    test('resolves successfully when all six tables contain zero records', async () => {
      const mockPrisma = {
        invitation: { count: jest.fn().mockResolvedValue(0) },
        authToken: { count: jest.fn().mockResolvedValue(0) },
        session: { count: jest.fn().mockResolvedValue(0) },
        membership: { count: jest.fn().mockResolvedValue(0) },
        organization: { count: jest.fn().mockResolvedValue(0) },
        user: { count: jest.fn().mockResolvedValue(0) },
      };

      await expect(verifyNoUnexpectedPreExistingRecords(mockPrisma)).resolves.toBe(true);
      expect(mockPrisma.invitation.count).toHaveBeenCalledTimes(1);
      expect(mockPrisma.user.count).toHaveBeenCalledTimes(1);
    });

    test('aborts without deleting when unexpected pre-existing records are detected', async () => {
      const mockDelete = jest.fn();
      const mockPrisma = {
        invitation: { count: jest.fn().mockResolvedValue(0), deleteMany: mockDelete },
        authToken: { count: jest.fn().mockResolvedValue(0), deleteMany: mockDelete },
        session: { count: jest.fn().mockResolvedValue(0), deleteMany: mockDelete },
        membership: { count: jest.fn().mockResolvedValue(2), deleteMany: mockDelete }, // 2 unexpected memberships
        organization: { count: jest.fn().mockResolvedValue(1), deleteMany: mockDelete }, // 1 unexpected org
        user: { count: jest.fn().mockResolvedValue(1), deleteMany: mockDelete }, // 1 unexpected user
      };

      await expect(verifyNoUnexpectedPreExistingRecords(mockPrisma)).rejects.toThrow(
        /Safety Abort: Unexpected pre-existing records detected in opsflow_test prior to integration test execution/
      );

      // CRITICAL: Verify NO deletion was attempted, preserving existing data completely
      expect(mockDelete).not.toHaveBeenCalled();
    });
  });

  describe('2. Targeted Deletion of Tracked Records Only', () => {
    test('deletes only tracked IDs in reverse foreign key order', async () => {
      const deleteCalls = [];

      const mockPrisma = {
        invitation: {
          deleteMany: jest.fn().mockImplementation((args) => {
            deleteCalls.push({ model: 'invitation', args });
            return Promise.resolve({ count: 1 });
          }),
        },
        authToken: {
          deleteMany: jest.fn().mockImplementation((args) => {
            deleteCalls.push({ model: 'authToken', args });
            return Promise.resolve({ count: 1 });
          }),
        },
        session: {
          deleteMany: jest.fn().mockImplementation((args) => {
            deleteCalls.push({ model: 'session', args });
            return Promise.resolve({ count: 1 });
          }),
        },
        membership: {
          deleteMany: jest.fn().mockImplementation((args) => {
            deleteCalls.push({ model: 'membership', args });
            return Promise.resolve({ count: 1 });
          }),
        },
        organization: {
          deleteMany: jest.fn().mockImplementation((args) => {
            deleteCalls.push({ model: 'organization', args });
            return Promise.resolve({ count: 1 });
          }),
        },
        user: {
          deleteMany: jest.fn().mockImplementation((args) => {
            deleteCalls.push({ model: 'user', args });
            return Promise.resolve({ count: 1 });
          }),
        },
      };

      trackRecord('users', 'user-uuid-1');
      trackRecord('organizations', 'org-uuid-1');
      trackRecord('memberships', 'membership-uuid-1');
      trackRecord('sessions', 'session-uuid-1');
      trackRecord('authTokens', 'token-uuid-1');
      trackRecord('invitations', 'invitation-uuid-1');

      await cleanTrackedRecords(mockPrisma);

      // Verify deletion occurred in strict reverse FK dependency order
      expect(deleteCalls[0]).toEqual({ model: 'invitation', args: { where: { id: { in: ['invitation-uuid-1'] } } } });
      expect(deleteCalls[1]).toEqual({ model: 'authToken', args: { where: { id: { in: ['token-uuid-1'] } } } });
      expect(deleteCalls[2]).toEqual({ model: 'session', args: { where: { id: { in: ['session-uuid-1'] } } } });
      expect(deleteCalls[3]).toEqual({ model: 'membership', args: { where: { id: { in: ['membership-uuid-1'] } } } });
      expect(deleteCalls[4]).toEqual({ model: 'organization', args: { where: { id: { in: ['org-uuid-1'] } } } });
      expect(deleteCalls[5]).toEqual({ model: 'user', args: { where: { id: { in: ['user-uuid-1'] } } } });

      // Verify tracked records were cleared after successful deletion
      const remaining = getTrackedRecords();
      expect(remaining.users).toHaveLength(0);
      expect(remaining.invitations).toHaveLength(0);
    });

    test('preserves tracked IDs when deletion encounters an error so failures remain diagnosable', async () => {
      const mockPrisma = {
        invitation: { deleteMany: jest.fn().mockRejectedValue(new Error('Foreign key violation simulated')) },
        authToken: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
        session: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
        membership: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
        organization: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
        user: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
      };

      trackRecord('invitations', 'failing-invitation-id');

      await expect(cleanTrackedRecords(mockPrisma)).rejects.toThrow(/Cleanup Failure: Could not clean all tracked records/);

      // Tracked ID must be preserved in registry for diagnosis
      const remaining = getTrackedRecords();
      expect(remaining.invitations).toContain('failing-invitation-id');
    });

    test('untrackRecord removes specific ID if already deleted by test assertion', () => {
      trackRecord('users', 'user-to-untrack');
      expect(getTrackedRecords().users).toContain('user-to-untrack');

      untrackRecord('users', 'user-to-untrack');
      expect(getTrackedRecords().users).not.toContain('user-to-untrack');
    });
  });

  describe('3. Post-Cleanup Table Verification (verifyAllTablesEmpty)', () => {
    test('resolves to true when all tables are verified empty', async () => {
      const mockPrisma = {
        invitation: { count: jest.fn().mockResolvedValue(0) },
        authToken: { count: jest.fn().mockResolvedValue(0) },
        session: { count: jest.fn().mockResolvedValue(0) },
        membership: { count: jest.fn().mockResolvedValue(0) },
        organization: { count: jest.fn().mockResolvedValue(0) },
        user: { count: jest.fn().mockResolvedValue(0) },
      };

      await expect(verifyAllTablesEmpty(mockPrisma)).resolves.toBe(true);
    });

    test('throws error if any table contains residual data after test suite', async () => {
      const mockPrisma = {
        invitation: { count: jest.fn().mockResolvedValue(0) },
        authToken: { count: jest.fn().mockResolvedValue(0) },
        session: { count: jest.fn().mockResolvedValue(0) },
        membership: { count: jest.fn().mockResolvedValue(0) },
        organization: { count: jest.fn().mockResolvedValue(0) },
        user: { count: jest.fn().mockResolvedValue(1) }, // 1 lingering user
      };

      await expect(verifyAllTablesEmpty(mockPrisma)).rejects.toThrow(
        /Residual Test Data Detected! Tables are not empty: users: 1/
      );
    });
  });
});
