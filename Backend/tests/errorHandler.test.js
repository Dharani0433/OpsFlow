import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import { Prisma } from '@prisma/client';
import {
  errorHandler,
  createErrorHandler,
  createScopedBodyParser,
} from '../src/middleware/errorHandler.js';
import { sanitizeDatabaseErrorMessage } from '../src/config/database.js';
import {
  RequestValidationError,
  getPublicValidationErrorPayload,
} from '../src/middleware/validateRequest.js';
import { REGISTRATION_VALIDATION_POLICY } from '../src/validators/registration.validator.js';
import {
  RegistrationError,
  REGISTRATION_ERROR_CODES,
} from '../src/services/registration.service.js';

function createMockRes() {
  const res = {
    statusCode: null,
    payload: null,
    status: jest.fn((code) => {
      res.statusCode = code;
      return res;
    }),
    json: jest.fn((data) => {
      res.payload = data;
      return res;
    }),
  };
  return res;
}

describe('OpsFlow Centralized Error Handler Security Regression Tests (Milestone B4.7)', () => {
  describe('1. Prisma Error Trust Boundary (B47-F03)', () => {
    test('returns sanitized HTTP 500 for spoofed plain Prisma objects (P2002, P2025, Initialization)', () => {
      const spoofedCases = [
        { name: 'PrismaClientKnownRequestError', code: 'P2002', message: 'Leak email@x' },
        { name: 'PrismaClientKnownRequestError', code: 'P2025', message: 'Leak record' },
        { name: 'PrismaClientInitializationError', message: 'postgres://user:pass@host/db' },
      ];

      for (const spoofed of spoofedCases) {
        const res = createMockRes();
        errorHandler(spoofed, { method: 'POST' }, res, jest.fn());
        expect(res.statusCode).toBe(500);
        expect(res.payload).toEqual({
          success: false,
          code: 'INTERNAL_SERVER_ERROR',
          message: 'An unexpected internal error occurred',
        });
      }
    });

    test('returns sanitized HTTP 500 for ordinary Error instances with manually assigned Prisma properties', () => {
      const forgedKnown2002 = new Error('Unique violation leak');
      forgedKnown2002.name = 'PrismaClientKnownRequestError';
      forgedKnown2002.code = 'P2002';

      const forgedKnown2025 = new Error('Not found leak');
      forgedKnown2025.name = 'PrismaClientKnownRequestError';
      forgedKnown2025.code = 'P2025';

      const forgedInit = new Error('Init leak');
      forgedInit.name = 'PrismaClientInitializationError';

      for (const err of [forgedKnown2002, forgedKnown2025, forgedInit]) {
        const res = createMockRes();
        errorHandler(err, { method: 'GET' }, res, jest.fn());
        expect(res.statusCode).toBe(500);
        expect(res.payload).toEqual({
          success: false,
          code: 'INTERNAL_SERVER_ERROR',
          message: 'An unexpected internal error occurred',
        });
      }
    });

    test('maps genuine supported Prisma 7.10.1 error instances and returns 500 for unhandled genuine Prisma errors', () => {
      const genuineP2002 = new Prisma.PrismaClientKnownRequestError('Secret constraint info', {
        code: 'P2002',
        clientVersion: '7.10.1',
        meta: { target: ['email'] },
      });
      const res2002 = createMockRes();
      errorHandler(genuineP2002, { method: 'POST' }, res2002, jest.fn());
      expect(res2002.statusCode).toBe(409);
      expect(res2002.payload).toEqual({
        success: false,
        code: 'CONFLICT',
        message: 'A resource with this identifier already exists',
      });

      const genuineP2025 = new Prisma.PrismaClientKnownRequestError('Secret missing row info', {
        code: 'P2025',
        clientVersion: '7.10.1',
      });
      const res2025 = createMockRes();
      errorHandler(genuineP2025, { method: 'GET' }, res2025, jest.fn());
      expect(res2025.statusCode).toBe(404);
      expect(res2025.payload).toEqual({
        success: false,
        code: 'NOT_FOUND',
        message: 'Requested resource not found',
      });

      const genuineInit = new Prisma.PrismaClientInitializationError(
        'postgres://secret@db:5432/opsflow_dev',
        '7.10.1',
        'P1001'
      );
      const resInit = createMockRes();
      errorHandler(genuineInit, { method: 'GET' }, resInit, jest.fn());
      expect(resInit.statusCode).toBe(503);
      expect(resInit.payload).toEqual({
        success: false,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database service unavailable',
      });

      // Unhandled genuine Prisma errors must return sanitized HTTP 500 without message/meta leakage
      const genuineOtherCode = new Prisma.PrismaClientKnownRequestError('FK fail secret table', {
        code: 'P2003',
        clientVersion: '7.10.1',
      });
      const genuineValidation = new Prisma.PrismaClientValidationError('Raw schema leak', {
        clientVersion: '7.10.1',
      });
      const genuineUnknown = new Prisma.PrismaClientUnknownRequestError('Unknown SQL panic', {
        clientVersion: '7.10.1',
      });
      const genuinePanic = new Prisma.PrismaClientRustPanicError('Rust panic secret', '7.10.1');

      for (const unhandledPrisma of [
        genuineOtherCode,
        genuineValidation,
        genuineUnknown,
        genuinePanic,
      ]) {
        const res = createMockRes();
        errorHandler(unhandledPrisma, { method: 'POST' }, res, jest.fn());
        expect(res.statusCode).toBe(500);
        expect(res.payload).toEqual({
          success: false,
          code: 'INTERNAL_SERVER_ERROR',
          message: 'An unexpected internal error occurred',
        });
      }
    });
  });

  describe('2. Trusted Error Payload Sanitization & Immutability (B47-F04)', () => {
    test('never exposes sensitive messages or spoofed statusCode from manually constructed RegistrationError', () => {
      const sensitiveValidation = new RegistrationError(
        REGISTRATION_ERROR_CODES.VALIDATION_ERROR,
        'postgres://opsflow_app:Secret123@db/opsflow',
        200
      );
      const resVal = createMockRes();
      errorHandler(sensitiveValidation, { method: 'POST' }, resVal, jest.fn());
      expect(resVal.statusCode).toBe(400);
      expect(resVal.payload).toEqual({
        success: false,
        code: 'VALIDATION_ERROR',
        message: 'Please check your registration details.',
      });
      expect(JSON.stringify(resVal.payload)).not.toContain('Secret123');

      const sensitiveConflict = new RegistrationError(
        REGISTRATION_ERROR_CODES.REGISTRATION_CONFLICT,
        'uq_users_email duplicate alice@secret.com',
        200
      );
      const resConf = createMockRes();
      errorHandler(sensitiveConflict, { method: 'POST' }, resConf, jest.fn());
      expect(resConf.statusCode).toBe(409);
      expect(resConf.payload).toEqual({
        success: false,
        code: 'REGISTRATION_CONFLICT',
        message: 'Unable to complete registration.',
      });

      const forgedCode = new RegistrationError('FORGED_ADMIN_ERROR', 'Internal secret', 403);
      const resForged = createMockRes();
      errorHandler(forgedCode, { method: 'POST' }, resForged, jest.fn());
      expect(resForged.statusCode).toBe(500);
      expect(resForged.payload).toEqual({
        success: false,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Unable to complete registration due to an internal error.',
      });
    });

    test('strips unsafe fields, messages, and extra properties from manually constructed RequestValidationError', () => {
      const unsafeErr = new RequestValidationError(
        'Leaked postgres://admin:pass@localhost/opsflow',
        [
          {
            field: 'secretTokenField',
            message: 'Secret token mismatch abc-123',
            extraProperty: 'should-not-appear',
            stack: 'fake',
          },
          {
            field: 'email',
            message: 'Leaked DB constraint detail',
            nestedExtra: { secret: true },
          },
        ],
        REGISTRATION_VALIDATION_POLICY
      );

      const res = createMockRes();
      errorHandler(unsafeErr, { method: 'POST' }, res, jest.fn());

      expect(res.statusCode).toBe(400);
      expect(res.payload).toEqual({
        success: false,
        code: 'VALIDATION_ERROR',
        message: 'Please check your registration details.',
        errors: [
          { field: 'body', message: 'Invalid request payload.' },
          { field: 'email', message: 'Invalid field value.' },
        ],
      });
      const serialized = JSON.stringify(res.payload);
      expect(serialized).not.toContain('secretTokenField');
      expect(serialized).not.toContain('should-not-appear');
      expect(serialized).not.toContain('nestedExtra');
      expect(serialized).not.toContain('postgres://');
    });

    test('blocks post-construction mutation attempts against controlled RequestValidationError public data', () => {
      const err = new RequestValidationError(
        'Please check your registration details.',
        [{ field: 'email', message: 'Please provide a valid email address.' }],
        REGISTRATION_VALIDATION_POLICY
      );

      expect(() => {
        err.errors.push({ field: 'hack', message: 'pwn' });
      }).toThrow(TypeError);
      expect(() => {
        err.errors[0].message = 'tampered';
      }).toThrow(TypeError);
      expect(() => {
        err.statusCode = 200;
      }).toThrow(TypeError);
      expect(() => {
        err.message = 'tampered secret message';
      }).toThrow(TypeError);

      const publicSnap = getPublicValidationErrorPayload(err);
      expect(() => {
        publicSnap.message = 'tampered';
      }).toThrow(TypeError);

      const res = createMockRes();
      errorHandler(err, { method: 'POST' }, res, jest.fn());
      expect(res.statusCode).toBe(400);
      expect(res.payload).toEqual({
        success: false,
        code: 'VALIDATION_ERROR',
        message: 'Please check your registration details.',
        errors: [{ field: 'email', message: 'Please provide a valid email address.' }],
      });
    });
  });

  describe('3. Safe Server Logging (B47-F05)', () => {
    test('never logs query strings, raw token URL segments, cookies, bodies, or raw dependency errors', () => {
      const mockLogger = { error: jest.fn() };
      const loggingHandler = createErrorHandler({ logger: mockLogger, logErrors: true });

      const reqWithMatchedRoute = {
        method: 'POST',
        originalUrl: '/api/auth/reset-password/super-secret-token-999?token=query-secret&email=victim@opsflow.dev',
        url: '/api/auth/reset-password/super-secret-token-999?token=query-secret',
        baseUrl: '/api/auth',
        route: { path: '/reset-password/:token' },
        headers: {
          authorization: 'Bearer ultra-secret-jwt',
          cookie: 'opsflow_session=secret-cookie',
        },
        body: { password: 'PlaintextUserPassword!' },
      };

      const rawDepErr = new Error(
        'postgresql://opsflow_app:DbSecret99@localhost:5432/opsflow SELECT * FROM users'
      );

      const res1 = createMockRes();
      loggingHandler(rawDepErr, reqWithMatchedRoute, res1, jest.fn());

      // Unmatched route error (no req.route)
      const reqUnmatched = {
        method: 'GET',
        originalUrl: '/api/auth/verify/secret-raw-url-token?secretParam=123',
        url: '/api/auth/verify/secret-raw-url-token?secretParam=123',
      };
      const res2 = createMockRes();
      loggingHandler(rawDepErr, reqUnmatched, res2, jest.fn());

      expect(mockLogger.error).toHaveBeenCalledTimes(2);
      const allLoggedOutput = mockLogger.error.mock.calls.flat().join(' ');
      expect(allLoggedOutput).toContain('POST /api/auth/reset-password/:token');
      expect(allLoggedOutput).toContain('GET unmatched-route');
      expect(allLoggedOutput).toContain('Database operation failed');

      expect(allLoggedOutput).not.toContain('super-secret-token-999');
      expect(allLoggedOutput).not.toContain('secret-raw-url-token');
      expect(allLoggedOutput).not.toContain('query-secret');
      expect(allLoggedOutput).not.toContain('secretParam');
      expect(allLoggedOutput).not.toContain('victim@opsflow.dev');
      expect(allLoggedOutput).not.toContain('DbSecret99');
      expect(allLoggedOutput).not.toContain('ultra-secret-jwt');
      expect(allLoggedOutput).not.toContain('secret-cookie');
      expect(allLoggedOutput).not.toContain('PlaintextUserPassword!');
    });

    test('handles Object.create(null) and error/request objects with throwing getters without breaking errorHandler', () => {
      const nullProtoErr = Object.create(null);
      expect(sanitizeDatabaseErrorMessage(nullProtoErr)).toBe('Database operation failed');

      const throwingErr = {
        get message() {
          throw new Error('throwing message getter secret');
        },
        get code() {
          throw new Error('throwing code getter secret');
        },
        get type() {
          throw new Error('throwing type getter');
        },
        get status() {
          throw new Error('throwing status getter');
        },
        toString() {
          throw new Error('throwing toString secret');
        },
      };

      expect(sanitizeDatabaseErrorMessage(throwingErr)).toBe('Database operation failed');

      const throwingReq = {
        get method() {
          throw new Error('throwing method getter');
        },
        get route() {
          throw new Error('throwing route getter');
        },
      };

      const mockLogger = { error: jest.fn() };
      const loggingHandler = createErrorHandler({ logger: mockLogger, logErrors: true });

      const res1 = createMockRes();
      loggingHandler(nullProtoErr, throwingReq, res1, jest.fn());
      expect(res1.statusCode).toBe(500);
      expect(res1.payload).toEqual({
        success: false,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected internal error occurred',
      });

      const res2 = createMockRes();
      loggingHandler(throwingErr, throwingReq, res2, jest.fn());
      expect(res2.statusCode).toBe(500);
      expect(res2.payload).toEqual({
        success: false,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected internal error occurred',
      });

      const loggedText = mockLogger.error.mock.calls.flat().join(' ');
      expect(loggedText).not.toContain('secret');
    });

    test('F04: delegates to next(err) when res.headersSent is true and survives hostile Proxy error traps', () => {
      const next = jest.fn();
      const startedRes = {
        headersSent: true,
        status: jest.fn(),
        json: jest.fn(),
      };
      const upstreamErr = new Error('Stream failure after headers sent');

      errorHandler(upstreamErr, { method: 'POST' }, startedRes, next);

      expect(next).toHaveBeenCalledTimes(1);
      expect(next).toHaveBeenCalledWith(upstreamErr);
      expect(startedRes.status).not.toHaveBeenCalled();
      expect(startedRes.json).not.toHaveBeenCalled();

      // Hostile Proxy throwing on getPrototypeOf, get, has, and ownKeys traps
      const hostileProxyErr = new Proxy(
        {},
        {
          getPrototypeOf() {
            throw new Error('hostile getPrototypeOf');
          },
          get() {
            throw new Error('hostile get secret');
          },
          has() {
            throw new Error('hostile has');
          },
          ownKeys() {
            throw new Error('hostile ownKeys');
          },
        }
      );

      const mockLogger = { error: jest.fn() };
      const loggingHandler = createErrorHandler({ logger: mockLogger, logErrors: true });
      const res = createMockRes();
      const proxyNext = jest.fn();

      expect(() =>
        loggingHandler(hostileProxyErr, { method: 'POST' }, res, proxyNext)
      ).not.toThrow();

      expect(proxyNext).not.toHaveBeenCalled();
      expect(res.statusCode).toBe(500);
      expect(res.payload).toEqual({
        success: false,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected internal error occurred',
      });
      expect(mockLogger.error.mock.calls.flat().join(' ')).not.toContain('hostile');
    });
  });

  describe('4. Body-Parser Error Scope Boundary (B47-F06)', () => {
    test('rejects spoofed body-parser errors thrown outside configured parsers with sanitized HTTP 500', async () => {
      const app = express();
      app.use(createScopedBodyParser(express.json({ limit: '100kb' }), 'json'));
      app.use(
        createScopedBodyParser(express.urlencoded({ extended: true, limit: '100kb' }), 'urlencoded')
      );
      app.post('/spoof-size', (_req, _res, next) => {
        next({ type: 'entity.too.large', status: 413, statusCode: 413 });
      });
      app.post('/spoof-syntax', (_req, _res, next) => {
        const fakeSyntax = new SyntaxError('Spoofed syntax error');
        fakeSyntax.status = 400;
        fakeSyntax.body = '{invalid}';
        next(fakeSyntax);
      });
      app.use(errorHandler);

      const spoofSizeRes = await request(app).post('/spoof-size').send({}).expect(500);
      expect(spoofSizeRes.body).toEqual({
        success: false,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected internal error occurred',
      });

      const spoofSyntaxRes = await request(app).post('/spoof-syntax').send({}).expect(500);
      expect(spoofSyntaxRes.body).toEqual({
        success: false,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected internal error occurred',
      });

      const appCharsetSpoof = express();
      appCharsetSpoof.post('/spoof-415', (_req, _res, next) => {
        next({ type: 'charset.unsupported', status: 415 });
      });
      appCharsetSpoof.use(errorHandler);
      const spoof415Res = await request(appCharsetSpoof).post('/spoof-415').expect(500);
      expect(spoof415Res.body).toEqual({
        success: false,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected internal error occurred',
      });
    });

    test('recognizes genuine malformed JSON (400), >100kb json & urlencoded errors (413), and unsupported charset/encoding (415)', async () => {
      const app = express();
      app.use(createScopedBodyParser(express.json({ limit: '100kb' }), 'json'));
      app.use(
        createScopedBodyParser(express.urlencoded({ extended: true, limit: '100kb' }), 'urlencoded')
      );
      app.post('/echo', (_req, res) => res.status(200).json({ ok: true }));
      app.use(errorHandler);

      const badJsonRes = await request(app)
        .post('/echo')
        .set('Content-Type', 'application/json')
        .send('{"broken": ')
        .expect(400);
      expect(badJsonRes.body).toEqual({
        success: false,
        message: 'Malformed JSON payload in request body',
      });

      const largeJsonRes = await request(app)
        .post('/echo')
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ payload: 'A'.repeat(120 * 1024) }))
        .expect(413);
      expect(largeJsonRes.body).toEqual({
        success: false,
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload exceeds size limit',
      });

      const largeUrlEncodedRes = await request(app)
        .post('/echo')
        .set('Content-Type', 'application/x-www-form-urlencoded')
        .send(`companyName=${'B'.repeat(120 * 1024)}`)
        .expect(413);
      expect(largeUrlEncodedRes.body).toEqual({
        success: false,
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request payload exceeds size limit',
      });

      const unsupportedCharsetRes = await request(app)
        .post('/echo')
        .set('Content-Type', 'application/json; charset=iso-8859-1')
        .send('{"ok":true}')
        .expect(415);
      expect(unsupportedCharsetRes.body).toEqual({
        success: false,
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'Unsupported request content encoding or charset',
      });

      const unsupportedEncodingRes = await request(app)
        .post('/echo')
        .set('Content-Type', 'application/json')
        .set('Content-Encoding', 'unsupported-encoding')
        .send('{"ok":true}')
        .expect(415);
      expect(unsupportedEncodingRes.body).toEqual({
        success: false,
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'Unsupported request content encoding or charset',
      });
    });
  });
});