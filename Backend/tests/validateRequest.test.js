import { jest } from '@jest/globals';
import { z } from 'zod';
import {
  validateRequest,
  createValidationPolicy,
  RequestValidationError,
  getPublicValidationErrorPayload,
} from '../src/middleware/validateRequest.js';
import {
  registrationSchema,
  REGISTRATION_VALIDATION_POLICY,
} from '../src/validators/registration.validator.js';

describe('OpsFlow Reusable validateRequest Middleware Tests (Milestone B4.7)', () => {
  test('populates req.validatedBody with normalized data and calls next() cleanly on valid request', () => {
    const middleware = validateRequest(registrationSchema, REGISTRATION_VALIDATION_POLICY);
    const req = {
      body: {
        companyName: '  TechNova Solutions  ',
        fullName: '  Alice Johnson  ',
        email: '  Alice@TechNova.EXAMPLE  ',
        password: '  Valid Pass 123  ',
        confirmPassword: '  Valid Pass 123  ',
        acceptTerms: true,
      },
    };
    const res = {};
    const next = jest.fn();

    middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith();
    expect(req.validatedBody).toEqual({
      companyName: 'TechNova Solutions',
      fullName: 'Alice Johnson',
      email: 'alice@technova.example',
      password: '  Valid Pass 123  ',
      confirmPassword: '  Valid Pass 123  ',
      acceptTerms: true,
    });
  });

  test('forwards controlled RequestValidationError with explicit allowlisted field messages and does not set req.validatedBody', () => {
    const middleware = validateRequest(registrationSchema, REGISTRATION_VALIDATION_POLICY);
    const req = {
      body: {
        companyName: 'A',
        fullName: 'Alice Johnson',
        email: 'not-an-email',
        password: 'ValidPass123!',
        confirmPassword: 'MismatchPassword!',
        acceptTerms: false,
      },
    };
    const res = {};
    const next = jest.fn();

    middleware(req, res, next);

    expect(req.validatedBody).toBeUndefined();
    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0][0];
    expect(err).toBeInstanceOf(RequestValidationError);
    expect(err.message).toBe('Please check your registration details.');
    expect(err.code).toBe('VALIDATION_ERROR');
    expect(err.statusCode).toBe(400);
    expect(Array.isArray(err.errors)).toBe(true);

    const fields = err.errors.map((e) => e.field);
    expect(fields).toEqual(
      expect.arrayContaining(['companyName', 'email', 'acceptTerms'])
    );
    const serialized = JSON.stringify(err.errors);
    expect(serialized).not.toContain('not-an-email');
    expect(serialized).not.toContain('ValidPass123!');
    expect(serialized).not.toContain('MismatchPassword!');

    // Verify confirmPassword mismatch issue is reported when individual field checks pass
    const mismatchReq = {
      body: {
        companyName: 'TechNova Solutions',
        fullName: 'Alice Johnson',
        email: 'alice@technova.example',
        password: 'ValidPass123!',
        confirmPassword: 'MismatchPassword!',
        acceptTerms: true,
      },
    };
    const mismatchNext = jest.fn();
    middleware(mismatchReq, {}, mismatchNext);
    const mismatchErr = mismatchNext.mock.calls[0][0];
    expect(mismatchErr).toBeInstanceOf(RequestValidationError);
    expect(mismatchErr.errors).toEqual([
      {
        field: 'confirmPassword',
        message: 'Password and confirmation password do not match.',
      },
    ]);
  });

  test('maps root-level non-object body errors safely to field "body"', () => {
    const middleware = validateRequest(registrationSchema, REGISTRATION_VALIDATION_POLICY);
    for (const badBody of [undefined, null, ['array'], 'raw-string', 42]) {
      const req = { body: badBody };
      const next = jest.fn();
      middleware(req, {}, next);

      const err = next.mock.calls[0][0];
      expect(err).toBeInstanceOf(RequestValidationError);
      expect(err.errors).toEqual([
        {
          field: 'body',
          message: expect.any(String),
        },
      ]);
    }
  });

  test('does NOT echo attacker-controlled unexpected property names including special keys', () => {
    const middleware = validateRequest(registrationSchema, REGISTRATION_VALIDATION_POLICY);
    const attackerKey = '<script>attackerControlledKey</script>';
    const rawPayload = JSON.parse(
      '{"companyName":"TechNova Solutions","fullName":"Alice Johnson","email":"alice@technova.example","password":"ValidPassword123","confirmPassword":"ValidPassword123","acceptTerms":true,"__proto__":{"x":1},"constructor":"evil","prototype":"evil"}'
    );
    rawPayload[attackerKey] = 'injectedValue';

    const next = jest.fn();
    middleware({ body: rawPayload }, {}, next);

    const err = next.mock.calls[0][0];
    expect(err).toBeInstanceOf(RequestValidationError);
    expect(err.errors).toEqual([
      {
        field: 'body',
        message: 'Unexpected fields are not allowed.',
      },
    ]);
    const serialized = JSON.stringify(err.errors);
    expect(serialized).not.toContain('attackerControlledKey');
    expect(serialized).not.toContain('injectedValue');
    expect(serialized).not.toContain('__proto__');
    expect(serialized).not.toContain('constructor');
    expect(serialized).not.toContain('prototype');
  });

  test('suppresses unsafe custom field-level and root-level Zod messages containing secrets', () => {
    const leakySchema = z
      .object({
        email: z.string().superRefine((_v, ctx) => {
          ctx.addIssue({
            code: 'custom',
            message: 'postgresql://opsflow_app:SecretDbPass@localhost/opsflow',
          });
        }),
      })
      .superRefine((_v, ctx) => {
        ctx.addIssue({
          code: 'custom',
          message: 'Root secret token leakage JWT_SECRET=topsecret',
        });
      });

    const policy = createValidationPolicy({
      summaryMessage: 'Please check your input.',
      allowedFields: ['email'],
      allowedFieldMessages: {
        email: ['Please provide a valid email address.'],
      },
    });

    const middleware = validateRequest(leakySchema, policy);
    const next = jest.fn();
    middleware({ body: { email: 'test@example.com' } }, {}, next);

    const err = next.mock.calls[0][0];
    expect(err).toBeInstanceOf(RequestValidationError);
    expect(err.message).toBe('Please check your input.');
    expect(err.errors).toEqual([
      { field: 'email', message: 'Invalid field value.' },
      { field: 'body', message: 'Invalid request payload.' },
    ]);
    const serialized = JSON.stringify(getPublicValidationErrorPayload(err));
    expect(serialized).not.toContain('SecretDbPass');
    expect(serialized).not.toContain('JWT_SECRET');
  });

  test('never uses regex matching to authorize alphanumeric unallowlisted paths or nested unknown paths', () => {
    const schemaWithUnapprovedPaths = {
      safeParse: () => ({
        success: false,
        error: {
          issues: [
            { path: ['internalAdminFlag'], code: 'custom', message: 'Secret internal message' },
            { path: ['user', 'email'], code: 'custom', message: 'Please provide a valid email address.' },
            { path: ['email'], code: 'custom', message: 'Please provide a valid email address.' },
          ],
        },
      }),
    };

    const policy = createValidationPolicy({
      summaryMessage: 'Please check your input.',
      allowedFields: ['email'],
      allowedFieldMessages: {
        email: ['Please provide a valid email address.'],
      },
    });

    const middleware = validateRequest(schemaWithUnapprovedPaths, policy);
    const next = jest.fn();
    middleware({ body: {} }, {}, next);

    const err = next.mock.calls[0][0];
    expect(err.errors).toEqual([
      { field: 'body', message: 'Invalid request payload.' },
      { field: 'email', message: 'Please provide a valid email address.' },
    ]);
    const serialized = JSON.stringify(err.errors);
    expect(serialized).not.toContain('internalAdminFlag');
    expect(serialized).not.toContain('Secret internal message');
  });

  test('applies safe default policy when no feature-specific policy is provided', () => {
    const middleware = validateRequest(registrationSchema);
    const next = jest.fn();
    middleware({ body: { companyName: 'A', email: 'bad' } }, {}, next);

    const err = next.mock.calls[0][0];
    expect(err).toBeInstanceOf(RequestValidationError);
    expect(err.message).toBe('Please check your submitted details.');
    expect(err.errors).toEqual([
      { field: 'body', message: 'Invalid request payload.' },
    ]);
  });

  test('handles missing/invalid schema configuration and unexpected validator throws safely', () => {
    const badConfigMiddleware = validateRequest(null);
    const badConfigNext = jest.fn();
    badConfigMiddleware({ body: {} }, {}, badConfigNext);
    expect(badConfigNext.mock.calls[0][0]).toBeInstanceOf(Error);
    expect(badConfigNext.mock.calls[0][0]).not.toBeInstanceOf(RequestValidationError);

    const brokenSchema = {
      safeParse: jest.fn(() => {
        throw new Error('Unexpected internal validator crash with secret details');
      }),
    };
    const middleware = validateRequest(brokenSchema);
    const next = jest.fn();

    middleware({ body: { any: 'data' } }, {}, next);

    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0][0];
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(RequestValidationError);
    expect(err.message).not.toContain('secret details');
  });

  test('works cleanly with an unrelated second synthetic Zod schema using explicit policy (proving reusability)', () => {
    const syntheticSchema = z.strictObject({
      workspaceCode: z.string().trim().min(3, 'Code must be at least 3 chars.').max(10),
      seatLimit: z.number().int().min(1, 'Seat limit must be at least 1.').max(500),
    });

    const syntheticPolicy = createValidationPolicy({
      summaryMessage: 'Please verify workspace settings.',
      allowedFields: ['workspaceCode', 'seatLimit'],
      allowedFieldMessages: {
        workspaceCode: ['Code must be at least 3 chars.'],
        seatLimit: ['Seat limit must be at least 1.'],
      },
    });

    const middleware = validateRequest(syntheticSchema, syntheticPolicy);

    // Valid synthetic payload
    const validReq = { body: { workspaceCode: '  OPS01  ', seatLimit: 25 } };
    const validNext = jest.fn();
    middleware(validReq, {}, validNext);
    expect(validNext).toHaveBeenCalledWith();
    expect(validReq.validatedBody).toEqual({ workspaceCode: 'OPS01', seatLimit: 25 });

    // Invalid synthetic payload
    const invalidReq = { body: { workspaceCode: 'A', seatLimit: 0, extra: true } };
    const invalidNext = jest.fn();
    middleware(invalidReq, {}, invalidNext);
    const err = invalidNext.mock.calls[0][0];
    expect(err).toBeInstanceOf(RequestValidationError);
    expect(err.message).toBe('Please verify workspace settings.');
    expect(err.errors).toEqual([
      { field: 'workspaceCode', message: 'Code must be at least 3 chars.' },
      { field: 'seatLimit', message: 'Seat limit must be at least 1.' },
      { field: 'body', message: 'Unexpected fields are not allowed.' },
    ]);
  });
});