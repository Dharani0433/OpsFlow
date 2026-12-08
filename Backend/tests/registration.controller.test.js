import { jest } from '@jest/globals';
import { createRegistrationController } from '../src/controllers/registration.controller.js';
import {
  RegistrationError,
  REGISTRATION_ERROR_CODES,
} from '../src/services/registration.service.js';

function createMockResponse() {
  const res = {
    statusCode: null,
    jsonPayload: null,
    status: jest.fn((code) => {
      res.statusCode = code;
      return res;
    }),
    json: jest.fn((payload) => {
      res.jsonPayload = payload;
      return res;
    }),
  };
  return res;
}

describe('OpsFlow Registration Controller Unit Tests (Milestone B4.7)', () => {
  test('reads req.validatedBody, invokes service, and returns HTTP 201 envelope without credentials', async () => {
    const serviceResult = {
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        fullName: 'Alice Johnson',
        email: 'alice@technova.example',
        emailVerified: false,
      },
      organization: {
        id: '22222222-2222-4222-8222-222222222222',
        name: 'TechNova Solutions',
        slug: 'technova-solutions',
      },
      membership: {
        role: 'OWNER',
        status: 'ACTIVE',
      },
      nextAction: 'VERIFY_EMAIL',
    };

    const mockRegisterOrganization = jest.fn().mockResolvedValue(serviceResult);
    const controller = createRegistrationController({
      registerOrganizationFn: mockRegisterOrganization,
    });

    const validatedPayload = {
      companyName: 'TechNova Solutions',
      fullName: 'Alice Johnson',
      email: 'alice@technova.example',
      password: 'ValidPassword123',
      confirmPassword: 'ValidPassword123',
      acceptTerms: true,
    };

    const req = {
      body: { companyName: '  TechNova Solutions  ' },
      validatedBody: validatedPayload,
    };
    const res = createMockResponse();
    const next = jest.fn();

    await controller(req, res, next);

    expect(mockRegisterOrganization).toHaveBeenCalledTimes(1);
    expect(mockRegisterOrganization).toHaveBeenCalledWith(validatedPayload);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({
      success: true,
      message: 'Registration successful.',
      data: serviceResult,
    });
    expect(JSON.stringify(res.jsonPayload)).not.toContain('ValidPassword123');
    expect(JSON.stringify(res.jsonPayload)).not.toContain('passwordHash');
  });

  test('forwards RegistrationError to Express error handler via next(err)', async () => {
    const conflictErr = new RegistrationError(
      REGISTRATION_ERROR_CODES.REGISTRATION_CONFLICT,
      'Conflict occurred',
      409
    );
    const mockRegisterOrganization = jest.fn().mockRejectedValue(conflictErr);
    const controller = createRegistrationController({
      registerOrganizationFn: mockRegisterOrganization,
    });

    const req = { validatedBody: { companyName: 'Acme' } };
    const res = createMockResponse();
    const next = jest.fn();

    await controller(req, res, next);

    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith(conflictErr);
  });

  test('forwards unexpected service exceptions via next(err)', async () => {
    const unexpected = new Error('Simulated failure');
    const mockRegisterOrganization = jest.fn().mockRejectedValue(unexpected);
    const controller = createRegistrationController({
      registerOrganizationFn: mockRegisterOrganization,
    });

    const req = { validatedBody: { companyName: 'Acme' } };
    const res = createMockResponse();
    const next = jest.fn();

    await controller(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith(unexpected);
  });

  test('never falls back to unvalidated req.body when req.validatedBody is absent', async () => {
    const mockRegisterOrganization = jest.fn();
    const controller = createRegistrationController({
      registerOrganizationFn: mockRegisterOrganization,
    });

    const req = {
      body: {
        companyName: 'Bypass Attempt',
        email: 'bypass@example.test',
      },
    };
    const res = createMockResponse();
    const next = jest.fn();

    await controller(req, res, next);

    expect(mockRegisterOrganization).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0]).toBeInstanceOf(RegistrationError);
    expect(next.mock.calls[0][0].code).toBe(REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR);
  });

  test('explicitly projects ONLY approved 10 fields and strips unexpected top-level or nested properties (hashes, tokens, metadata)', async () => {
    const noisyResult = {
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        fullName: 'Alice Johnson',
        email: 'alice@technova.example',
        emailVerified: false,
        passwordHash: '$argon2id$leaked-hash',
        rawToken: 'raw-verification-secret',
        emailVerifiedAt: null,
      },
      organization: {
        id: '22222222-2222-4222-8222-222222222222',
        name: 'TechNova Solutions',
        slug: 'technova-solutions',
        internalNotes: 'internal-org-secret',
      },
      membership: {
        role: 'OWNER',
        status: 'ACTIVE',
        id: 'membership-internal-id',
        secretFlag: true,
      },
      nextAction: 'VERIFY_EMAIL',
      sessionToken: 'top-level-session-secret',
      internalMetadata: { traceId: 'abc' },
    };

    const controller = createRegistrationController({
      registerOrganizationFn: jest.fn().mockResolvedValue(noisyResult),
    });

    const req = { validatedBody: { companyName: 'TechNova Solutions' } };
    const res = createMockResponse();
    const next = jest.fn();

    await controller(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(201);
    expect(res.jsonPayload).toEqual({
      success: true,
      message: 'Registration successful.',
      data: {
        user: {
          id: '11111111-1111-4111-8111-111111111111',
          fullName: 'Alice Johnson',
          email: 'alice@technova.example',
          emailVerified: false,
        },
        organization: {
          id: '22222222-2222-4222-8222-222222222222',
          name: 'TechNova Solutions',
          slug: 'technova-solutions',
        },
        membership: {
          role: 'OWNER',
          status: 'ACTIVE',
        },
        nextAction: 'VERIFY_EMAIL',
      },
    });

    const serialized = JSON.stringify(res.jsonPayload);
    expect(serialized).not.toContain('passwordHash');
    expect(serialized).not.toContain('leaked-hash');
    expect(serialized).not.toContain('rawToken');
    expect(serialized).not.toContain('internalNotes');
    expect(serialized).not.toContain('secretFlag');
    expect(serialized).not.toContain('sessionToken');
    expect(serialized).not.toContain('internalMetadata');
  });

  test.each([
    null,
    undefined,
    'invalid',
    {},
    { user: null, organization: {}, membership: {}, nextAction: 'VERIFY_EMAIL' },
    {
      user: { id: 'u1', fullName: 'Alice', email: 'a@b.com', emailVerified: 'false' },
      organization: { id: 'o1', name: 'Org', slug: 'org' },
      membership: { role: 'OWNER', status: 'ACTIVE' },
      nextAction: 'VERIFY_EMAIL',
    },
    {
      user: { id: 'u1', fullName: 'Alice', email: 'a@b.com', emailVerified: false },
      organization: { id: 'o1', name: 'Org' },
      membership: { role: 'OWNER', status: 'ACTIVE' },
      nextAction: 'VERIFY_EMAIL',
    },
    {
      user: { id: 'u1', fullName: 'Alice', email: 'a@b.com', emailVerified: false },
      organization: { id: 'o1', name: 'Org', slug: 'org' },
      membership: { role: 'OWNER', status: 'ACTIVE' },
    },
    {
      user: { id: 'u1', fullName: 'Alice', email: 'a@b.com', emailVerified: true },
      organization: { id: 'o1', name: 'Org', slug: 'org' },
      membership: { role: 'OWNER', status: 'ACTIVE' },
      nextAction: 'VERIFY_EMAIL',
    },
    {
      user: { id: 'u1', fullName: 'Alice', email: 'a@b.com', emailVerified: false },
      organization: { id: 'o1', name: 'Org', slug: 'org' },
      membership: { role: 'ADMIN', status: 'ACTIVE' },
      nextAction: 'VERIFY_EMAIL',
    },
    {
      user: { id: 'u1', fullName: 'Alice', email: 'a@b.com', emailVerified: false },
      organization: { id: 'o1', name: 'Org', slug: 'org' },
      membership: { role: 'OWNER', status: 'PENDING' },
      nextAction: 'VERIFY_EMAIL',
    },
    {
      user: { id: 'u1', fullName: 'Alice', email: 'a@b.com', emailVerified: false },
      organization: { id: 'o1', name: 'Org', slug: 'org' },
      membership: { role: 'OWNER', status: 'ACTIVE' },
      nextAction: 'AUTO_LOGIN',
    },
  ])(
    'fails safely via next(RegistrationError) when service returns malformed shape %p',
    async (malformedResult) => {
      const controller = createRegistrationController({
        registerOrganizationFn: jest.fn().mockResolvedValue(malformedResult),
      });

      const req = { validatedBody: { companyName: 'TechNova Solutions' } };
      const res = createMockResponse();
      const next = jest.fn();

      await controller(req, res, next);

      expect(res.status).not.toHaveBeenCalled();
      expect(res.json).not.toHaveBeenCalled();
      expect(next).toHaveBeenCalledTimes(1);
      expect(next.mock.calls[0][0]).toBeInstanceOf(RegistrationError);
      expect(next.mock.calls[0][0].code).toBe(REGISTRATION_ERROR_CODES.INTERNAL_SERVER_ERROR);
    }
  );
});
