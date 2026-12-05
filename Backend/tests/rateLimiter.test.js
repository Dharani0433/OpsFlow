import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import { Prisma } from '@prisma/client';
import {
  createRateLimiter,
  createSafeRateLimitLogger,
  RateLimitStoreError,
} from '../src/middleware/rateLimiter.js';
import {
  REGISTRATION_RATE_LIMIT,
  RATE_LIMIT_ERROR_RESPONSE,
} from '../src/config/rateLimit.config.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { RequestValidationError } from '../src/middleware/validateRequest.js';
import {
  RegistrationError,
  REGISTRATION_ERROR_CODES,
} from '../src/services/registration.service.js';

function createTestAppWithLimiter(limiter, { trustProxy = false, status = 200 } = {}) {
  const app = express();
  app.set('trust proxy', trustProxy);
  app.post('/limited', limiter, (_req, res) => {
    res.status(status).json({ ok: true });
  });
  app.use(errorHandler);
  return app;
}

describe('OpsFlow Shared Rate Limiter Infrastructure Tests (Milestone B4.8)', () => {
  const activeLimiters = [];

  function trackLimiter(limiter) {
    activeLimiters.push(limiter);
    return limiter;
  }

  afterEach(() => {
    while (activeLimiters.length > 0) {
      const limiter = activeLimiters.pop();
      limiter?.shutdown?.();
    }
    jest.useRealTimers();
  });

  test('exports frozen REGISTRATION_RATE_LIMIT with exact 900000 ms / 5 requests policy', () => {
    expect(Object.isFrozen(REGISTRATION_RATE_LIMIT)).toBe(true);
    expect(Object.isFrozen(RATE_LIMIT_ERROR_RESPONSE)).toBe(true);
    expect(REGISTRATION_RATE_LIMIT).toEqual({
      name: 'auth-registration',
      windowMs: 900000,
      limit: 5,
      ipv6Subnet: 56,
      standardHeaders: 'draft-7',
      message: {
        success: false,
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests. Please try again later.',
      },
    });
  });

  test('validates policy configuration strictly and fails fast on invalid policies', () => {
    expect(() => createRateLimiter(null)).toThrow(TypeError);
    expect(() => createRateLimiter({ windowMs: 60000, limit: 5 })).toThrow(TypeError);
    expect(() => createRateLimiter({ name: '  ', windowMs: 60000, limit: 5 })).toThrow(TypeError);
    expect(() => createRateLimiter({ name: 'p', windowMs: 0, limit: 5 })).toThrow(TypeError);
    expect(() => createRateLimiter({ name: 'p', windowMs: 1.5, limit: 5 })).toThrow(TypeError);
    expect(() => createRateLimiter({ name: 'p', windowMs: 2 ** 31, limit: 5 })).toThrow(TypeError);
    expect(() => createRateLimiter({ name: 'p', windowMs: 60000, limit: 0 })).toThrow(TypeError);
    expect(() => createRateLimiter({ name: 'p', windowMs: 60000, limit: -1 })).toThrow(TypeError);
    expect(() =>
      createRateLimiter({ name: 'p', windowMs: 60000, limit: 5, ipv6Subnet: 16 })
    ).toThrow(TypeError);
    expect(() =>
      createRateLimiter({ name: 'p', windowMs: 60000, limit: 5, standardHeaders: false })
    ).toThrow(TypeError);
    expect(() =>
      createRateLimiter({ name: 'p', windowMs: 60000, limit: 5, message: 'plain string' })
    ).toThrow(TypeError);
  });

  test('prevents options from silently overriding essential security settings', () => {
    const protectedOverrides = [
      'passOnStoreError',
      'legacyHeaders',
      'headers',
      'skip',
      'skipFailedRequests',
      'skipSuccessfulRequests',
      'windowMs',
      'limit',
      'max',
      'statusCode',
      'handler',
      'keyGenerator',
      'ipv6Subnet',
      'standardHeaders',
      'message',
      'validate',
      'identifier',
      'requestPropertyName',
      'retryAfter',
    ];

    for (const forbiddenKey of protectedOverrides) {
      expect(() =>
        createRateLimiter(
          { name: 'override-check', windowMs: 60000, limit: 5 },
          { [forbiddenKey]: true }
        )
      ).toThrow(/Cannot override protected rate limiter security option/);
    }

    expect(() =>
      createRateLimiter({ name: 'unknown-opt', windowMs: 60000, limit: 5 }, { unknownOpt: 1 })
    ).toThrow(TypeError);

    expect(() =>
      createRateLimiter({ name: 'bad-store', windowMs: 60000, limit: 5 }, { store: {} })
    ).toThrow(TypeError);
  });

  test('permits first 5 requests, blocks 6th with HTTP 429, Retry-After, standard headers, and no legacy headers', async () => {
    const limiter = trackLimiter(
      createRateLimiter({
        name: 'unit-five',
        windowMs: 60000,
        limit: 5,
      })
    );
    const app = createTestAppWithLimiter(limiter);

    for (let i = 1; i <= 5; i += 1) {
      const res = await request(app).post('/limited').expect(200);
      expect(res.headers['ratelimit']).toBeDefined();
      expect(res.headers['ratelimit-policy']).toBe('5;w=60');
      expect(res.headers['x-ratelimit-limit']).toBeUndefined();
      expect(res.headers['x-ratelimit-remaining']).toBeUndefined();
      expect(res.headers['x-ratelimit-reset']).toBeUndefined();
    }

    const blocked = await request(app).post('/limited').expect(429);
    expect(blocked.body).toEqual({
      success: false,
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many requests. Please try again later.',
    });
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(Number(blocked.headers['retry-after'])).toBeLessThanOrEqual(60);
    expect(blocked.headers['ratelimit']).toBeDefined();
    expect(blocked.headers['ratelimit-policy']).toBe('5;w=60');
    expect(blocked.headers['x-ratelimit-limit']).toBeUndefined();
  });

  test('counter resets cleanly after window expiration using deterministic fake clock', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    jest.setSystemTime(new Date('2026-12-05T10:00:00.000Z'));

    const limiter = trackLimiter(
      createRateLimiter({
        name: 'expiry-check',
        windowMs: 10000,
        limit: 2,
      })
    );
    const app = createTestAppWithLimiter(limiter);

    await request(app).post('/limited').expect(200);
    await request(app).post('/limited').expect(200);
    await request(app).post('/limited').expect(429);

    jest.advanceTimersByTime(10050);

    await request(app).post('/limited').expect(200);
  });

  test('maintains independent counters across distinct feature policies using separate store wrappers over a common backing map', async () => {
    const sharedBackingMap = new Map();
    const createNamespacedStore = () => ({
      localKeys: false,
      async increment(key) {
        const next = (sharedBackingMap.get(key) ?? 0) + 1;
        sharedBackingMap.set(key, next);
        return {
          totalHits: next,
          resetTime: new Date(Date.now() + 60000),
        };
      },
      async decrement(key) {
        const cur = sharedBackingMap.get(key) ?? 0;
        if (cur > 0) sharedBackingMap.set(key, cur - 1);
      },
      async resetKey(key) {
        sharedBackingMap.delete(key);
      },
    });

    const spyLogger = { error: jest.fn(), warn: jest.fn() };
    const limiterA = trackLimiter(
      createRateLimiter(
        { name: 'feature-alpha', windowMs: 60000, limit: 2 },
        { store: createNamespacedStore(), logger: spyLogger }
      )
    );
    const limiterB = trackLimiter(
      createRateLimiter(
        { name: 'feature-beta', windowMs: 60000, limit: 2 },
        { store: createNamespacedStore(), logger: spyLogger }
      )
    );

    const app = express();
    app.post('/a', limiterA, (_req, res) => res.status(200).json({ ok: 'a' }));
    app.post('/b', limiterB, (_req, res) => res.status(200).json({ ok: 'b' }));

    await request(app).post('/a').expect(200);
    await request(app).post('/a').expect(200);
    await request(app).post('/a').expect(429);

    // Exhausting feature-alpha must NOT consume feature-beta quota
    await request(app).post('/b').expect(200);
    await request(app).post('/b').expect(200);
    await request(app).post('/b').expect(429);

    expect(spyLogger.error).not.toHaveBeenCalled();
  });

  test('normalizes IPv6 addresses by /56 subnet and isolates independent client keys', async () => {
    const seenKeys = [];
    const trackingStore = {
      counters: new Map(),
      async increment(key) {
        seenKeys.push(key);
        const hits = (this.counters.get(key) ?? 0) + 1;
        this.counters.set(key, hits);
        return { totalHits: hits, resetTime: new Date(Date.now() + 60000) };
      },
      async decrement() {},
      async resetKey(key) {
        this.counters.delete(key);
      },
    };

    const limiter = trackLimiter(
      createRateLimiter(
        { name: 'ipv6-test', windowMs: 60000, limit: 2, ipv6Subnet: 56 },
        { store: trackingStore }
      )
    );

    const next = jest.fn();
    const makeRes = () => {
      const headers = {};
      return {
        statusCode: 200,
        writableEnded: false,
        headersSent: false,
        setHeader(k, v) {
          headers[k.toLowerCase()] = v;
        },
        getHeader(k) {
          return headers[k.toLowerCase()];
        },
        status(code) {
          this.statusCode = code;
          return this;
        },
        json(payload) {
          this.body = payload;
          this.writableEnded = true;
          return this;
        },
        once: jest.fn(),
      };
    };

    // Two distinct IPv6 hosts in the SAME /56 subnet must share one counter and block on 3rd
    await limiter({ ip: '2001:db8:abcd:0012::1' }, makeRes(), next);
    await limiter({ ip: '2001:db8:abcd:0012::99' }, makeRes(), next);
    const blockedSameSubnet = makeRes();
    await limiter({ ip: '2001:db8:abcd:0012::cafe' }, blockedSameSubnet, next);

    expect(next).toHaveBeenCalledTimes(2);
    expect(blockedSameSubnet.statusCode).toBe(429);

    // A client in a DIFFERENT /56 subnet gets an independent counter
    const otherSubnetNext = jest.fn();
    await limiter({ ip: '2001:db8:abcd:0100::1' }, makeRes(), otherSubnetNext);
    expect(otherSubnetNext).toHaveBeenCalledTimes(1);

    // IPv4-mapped IPv6 normalizes to canonical IPv4
    const mappedNext = jest.fn();
    await limiter({ ip: '::ffff:198.51.100.7' }, makeRes(), mappedNext);
    await limiter({ ip: '198.51.100.7' }, makeRes(), mappedNext);
    const mappedBlocked = makeRes();
    await limiter({ ip: '198.51.100.7' }, mappedBlocked, mappedNext);
    expect(mappedNext).toHaveBeenCalledTimes(2);
    expect(mappedBlocked.statusCode).toBe(429);
    expect(seenKeys[0]).toMatch(/^ipv6-test:/);
  });

  test('ignores spoofed X-Forwarded-For and Forwarded headers when trust proxy is disabled', async () => {
    const safeLogger = { error: jest.fn(), warn: jest.fn() };
    const limiter = trackLimiter(
      createRateLimiter(
        { name: 'no-spoof-fwd', windowMs: 60000, limit: 2 },
        { logger: safeLogger }
      )
    );
    const app = createTestAppWithLimiter(limiter, { trustProxy: false });

    await request(app)
      .post('/limited')
      .set('X-Forwarded-For', '203.0.113.10')
      .set('Forwarded', 'for=203.0.113.10')
      .expect(200);
    await request(app)
      .post('/limited')
      .set('X-Forwarded-For', '198.51.100.20')
      .set('Forwarded', 'for=198.51.100.20')
      .expect(200);

    // Third request from a different spoofed forwarded IP must still be blocked
    await request(app)
      .post('/limited')
      .set('X-Forwarded-For', '192.0.2.30')
      .expect(429);

    // Ensure safe logger never logs spoofed header values
    const logs = [...safeLogger.error.mock.calls, ...safeLogger.warn.mock.calls]
      .flat()
      .map(String)
      .join(' ');
    expect(logs).not.toContain('203.0.113.10');
    expect(logs).not.toContain('198.51.100.20');
  });

  test('fails closed on rate-limit store errors with sanitized HTTP 500 without leaking secrets', async () => {
    const failingStore = {
      async increment() {
        throw new Error('redis://:SuperSecretStorePass@internal-redis:6379 ECONNREFUSED');
      },
      async decrement() {},
      async resetKey() {},
    };

    const safeLogger = { error: jest.fn(), warn: jest.fn() };
    const limiter = trackLimiter(
      createRateLimiter(
        { name: 'store-fail-closed', windowMs: 60000, limit: 5 },
        { store: failingStore, logger: safeLogger }
      )
    );

    const routeReached = jest.fn();
    const app = express();
    app.post('/fail-closed', limiter, (_req, res) => {
      routeReached();
      res.status(200).json({ ok: true });
    });
    app.use(errorHandler);

    const res = await request(app).post('/fail-closed').expect(500);

    expect(routeReached).not.toHaveBeenCalled();
    expect(res.body).toEqual({
      success: false,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected internal error occurred',
    });
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain('SuperSecretStorePass');
    expect(serialized).not.toContain('internal-redis');
  });

  test('F01: createSafeRateLimitLogger suppresses sentinel codes, messages, stacks, tokens, and handles throwing target loggers', () => {
    const mockTarget = { error: jest.fn(), warn: jest.fn() };
    const safeLogger = createSafeRateLimitLogger(mockTarget);

    const sentinelErr = Object.assign(new Error('postgres://admin:SecretPass99@db/opsflow'), {
      code: 'SENTINEL_UNALLOWLISTED_CODE',
      stack: 'Error: SentinelStackSecret',
    });

    safeLogger.error(sentinelErr, 'Authorization: Bearer TopSecretJwt123');
    safeLogger.warn({ code: 'SENTINEL_WARN_CODE', message: '198.51.100.44' }, 'x-api-key=secret');

    const allowlistedErr = Object.assign(new Error('An invalid request.ip (203.0.113.77) was detected'), {
      code: 'ERR_ERL_INVALID_IP_ADDRESS',
    });
    safeLogger.error(allowlistedErr);

    const combinedLogs = [...mockTarget.error.mock.calls, ...mockTarget.warn.mock.calls]
      .flat()
      .join(' ');

    expect(combinedLogs).toContain('[RateLimiter] RATE_LIMIT_ERROR: Rate limiter store or internal error');
    expect(combinedLogs).toContain('[RateLimiter] RATE_LIMIT_WARN: Rate limiter diagnostic warning');
    expect(combinedLogs).toContain('[RateLimiter] ERR_ERL_INVALID_IP_ADDRESS: Rate limiter received invalid client IP');

    expect(combinedLogs).not.toContain('SENTINEL_UNALLOWLISTED_CODE');
    expect(combinedLogs).not.toContain('SENTINEL_WARN_CODE');
    expect(combinedLogs).not.toContain('SecretPass99');
    expect(combinedLogs).not.toContain('SentinelStackSecret');
    expect(combinedLogs).not.toContain('TopSecretJwt123');
    expect(combinedLogs).not.toContain('198.51.100.44');
    expect(combinedLogs).not.toContain('203.0.113.77');
    expect(combinedLogs).not.toContain('x-api-key');

    const throwingLogger = {
      error: jest.fn(() => {
        throw new Error('Logger sink failed');
      }),
      warn: jest.fn(() => {
        throw new Error('Logger warn sink failed');
      }),
    };
    const resilientLogger = createSafeRateLimitLogger(throwingLogger);
    expect(() => resilientLogger.error(sentinelErr)).not.toThrow();
    expect(() => resilientLogger.warn(sentinelErr)).not.toThrow();
  });

  test('F02: store failures resembling domain or Prisma errors always fail closed as sanitized HTTP 500 without breaking downstream route classifications', async () => {
    const disguisedErrors = [
      new RegistrationError(
        REGISTRATION_ERROR_CODES.REGISTRATION_CONFLICT,
        'Should not return 409 from store',
        409
      ),
      new RequestValidationError('Should not return 400 from store', []),
      new Prisma.PrismaClientKnownRequestError('Should not return 409 P2002 from store', {
        code: 'P2002',
        clientVersion: '7.10.1',
      }),
      new Prisma.PrismaClientInitializationError(
        'Should not return 503 from store',
        '7.10.1',
        'P1001'
      ),
      new Error('Generic store outage'),
    ];

    for (const storeErr of disguisedErrors) {
      const badStore = {
        async increment() {
          throw storeErr;
        },
        async decrement() {},
        async resetKey() {},
      };
      const limiter = trackLimiter(
        createRateLimiter(
          { name: 'f02-disguised-store', windowMs: 60000, limit: 5 },
          { store: badStore, logger: { error: jest.fn(), warn: jest.fn() } }
        )
      );

      const app = express();
      app.post('/test', limiter, (_req, res) => res.status(200).json({ ok: true }));
      app.use(errorHandler);

      const res = await request(app).post('/test').expect(500);
      expect(res.body).toEqual({
        success: false,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected internal error occurred',
      });
    }

    // Genuine Prisma P2002 error downstream of rate-limiter must preserve HTTP 409 CONFLICT
    const healthyLimiter = trackLimiter(
      createRateLimiter({ name: 'f02-healthy', windowMs: 60000, limit: 5 })
    );
    const healthyApp = express();
    healthyApp.post('/downstream-prisma', healthyLimiter, (_req, _res, next) => {
      next(
        new Prisma.PrismaClientKnownRequestError('Constraint', {
          code: 'P2002',
          clientVersion: '7.10.1',
        })
      );
    });
    healthyApp.use(errorHandler);

    const prismaRes = await request(healthyApp).post('/downstream-prisma').expect(409);
    expect(prismaRes.body).toEqual({
      success: false,
      code: 'CONFLICT',
      message: 'A resource with this identifier already exists',
    });
    expect(RateLimitStoreError.prototype instanceof Error).toBe(true);
  });
});