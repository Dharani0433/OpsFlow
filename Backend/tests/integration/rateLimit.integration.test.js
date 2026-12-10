import request from 'supertest';
import { createApp } from '../../src/app.js';
import { setupTestDatabase, disconnectTestDatabase } from './helpers/testDatabase.js';
import {
  verifyNoUnexpectedPreExistingRecords,
  verifyAllTablesEmpty,
} from './helpers/cleanup.js';
import { PostgresRateLimitStore, hashRateLimitKey } from '../../src/middleware/pgRateLimitStore.js';
import { createRateLimiter } from '../../src/middleware/rateLimiter.js';
import { REGISTRATION_RATE_LIMIT, LOGIN_RATE_LIMIT } from '../../src/config/rateLimit.config.js';
import { getPool, disconnectDatabase } from '../../src/config/database.js';

describe('PostgreSQL Distributed Rate Limiter Integration Tests (D2.4)', () => {
  let prisma;
  let pool;

  beforeAll(async () => {
    prisma = await setupTestDatabase();
    pool = getPool();
    await verifyNoUnexpectedPreExistingRecords(prisma);
  });

  afterEach(async () => {
    await prisma.rateLimitEntry.deleteMany({});
  });

  afterAll(async () => {
    await verifyAllTablesEmpty(prisma);
    await disconnectDatabase();
    await disconnectTestDatabase();
  });

  test('enforces shared fixed-window limits atomically across multiple independent limiter instances and stores only hashed IP keys', async () => {
    const storeA = new PostgresRateLimitStore({
      policyName: REGISTRATION_RATE_LIMIT.name,
      windowMs: 60000,
      poolProvider: () => pool,
      hashSecret: 'test-integration-hmac-secret',
    });
    const storeB = new PostgresRateLimitStore({
      policyName: REGISTRATION_RATE_LIMIT.name,
      windowMs: 60000,
      poolProvider: () => pool,
      hashSecret: 'test-integration-hmac-secret',
    });

    const limiterA = createRateLimiter(
      { ...REGISTRATION_RATE_LIMIT, windowMs: 60000, limit: 5 },
      { store: storeA }
    );
    const limiterB = createRateLimiter(
      { ...REGISTRATION_RATE_LIMIT, windowMs: 60000, limit: 5 },
      { store: storeB }
    );

    const appA = createApp({ trustProxy: 1, registrationRateLimiter: limiterA });
    const appB = createApp({ trustProxy: 1, registrationRateLimiter: limiterB });

    const clientIp = '203.0.113.77';

    // Concurrent burst across two independent Express instances sharing PostgreSQL
    const burst = [];
    for (let i = 0; i < 10; i += 1) {
      const targetApp = i % 2 === 0 ? appA : appB;
      burst.push(
        request(targetApp)
          .post('/api/auth/register')
          .set('X-Forwarded-For', clientIp)
          .set('Content-Type', 'application/json')
          .send({})
      );
    }

    const responses = await Promise.all(burst);
    const allowedCount = responses.filter((r) => r.status === 400).length;
    const rateLimitedCount = responses.filter((r) => r.status === 429).length;

    expect(allowedCount).toBe(5);
    expect(rateLimitedCount).toBe(5);

    // Privacy check: raw client IP must never appear anywhere in rate_limit_entries
    const rows = await prisma.rateLimitEntry.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].keyHash).toHaveLength(64);
    expect(rows[0].keyHash).not.toContain(clientIp);
    expect(rows[0].policy).toBe(REGISTRATION_RATE_LIMIT.name);
    expect(rows[0].hits).toBe(10);

    appA.locals.shutdownRateLimiters();
    appB.locals.shutdownRateLimiters();
  });

  test('isolates independent policy namespaces and supports bounded expired-record cleanup', async () => {
    const regStore = new PostgresRateLimitStore({
      policyName: REGISTRATION_RATE_LIMIT.name,
      windowMs: 60000,
      poolProvider: () => pool,
      hashSecret: 'ns-secret',
    });
    const loginStore = new PostgresRateLimitStore({
      policyName: LOGIN_RATE_LIMIT.name,
      windowMs: 60000,
      poolProvider: () => pool,
      hashSecret: 'ns-secret',
    });

    await regStore.increment('auth-registration:203.0.113.10');
    const loginHit = await loginStore.increment('auth-login:203.0.113.10');
    expect(loginHit.totalHits).toBe(1);

    // Verify expired bucket resets atomically to hits=1 on next increment
    const resetCheck = new PostgresRateLimitStore({
      policyName: 'reset-check',
      windowMs: 60000,
      poolProvider: () => pool,
      hashSecret: 'ns-secret',
    });
    const expiredAt = new Date(Date.now() - 5000);
    const expiredBucketHash = hashRateLimitKey('reset-check:key-expired', 'ns-secret');
    await prisma.rateLimitEntry.create({
      data: {
        keyHash: expiredBucketHash,
        policy: 'reset-check',
        hits: 99,
        resetTime: expiredAt,
      },
    });
    const afterReset = await resetCheck.increment('key-expired');
    expect(afterReset.totalHits).toBe(1);

    // Seed two expired buckets and verify bounded cleanupExpired(1) deletes 1 per batch while leaving active buckets untouched
    await prisma.rateLimitEntry.createMany({
      data: [
        {
          keyHash: hashRateLimitKey('expired-1', 'ns-secret'),
          policy: 'expired-policy',
          hits: 3,
          resetTime: expiredAt,
        },
        {
          keyHash: hashRateLimitKey('expired-2', 'ns-secret'),
          policy: 'expired-policy',
          hits: 4,
          resetTime: expiredAt,
        },
      ],
    });

    const deletedFirstPass = await regStore.cleanupExpired(1);
    expect(deletedFirstPass).toBe(1);
    const deletedSecondPass = await regStore.cleanupExpired(10);
    expect(deletedSecondPass).toBe(1);

    const remainingActive = await prisma.rateLimitEntry.count();
    expect(remainingActive).toBe(3);

    regStore.shutdown();
    loginStore.shutdown();
    resetCheck.shutdown();
  });

  test('fails closed with HTTP 500 and never falls back to MemoryStore when PostgreSQL store fails', async () => {
    const failingStore = new PostgresRateLimitStore({
      policyName: 'failing-pg-policy',
      windowMs: 60000,
      poolProvider: () => ({
        query: async () => {
          throw new Error('PostgreSQL connection dropped');
        },
      }),
    });

    const failingLimiter = createRateLimiter(
      { ...REGISTRATION_RATE_LIMIT, limit: 5 },
      { store: failingStore, logger: { error: () => {}, warn: () => {} } }
    );
    const app = createApp({ registrationRateLimiter: failingLimiter });

    const res = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send({});

    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
    app.locals.shutdownRateLimiters();
  });
});
