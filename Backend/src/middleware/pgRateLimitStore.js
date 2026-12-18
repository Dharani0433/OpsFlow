import crypto from 'crypto';
import { getPool } from '../config/database.js';
import { env } from '../config/env.js';

const DEFAULT_CLEANUP_INTERVAL_MS = 60 * 1000;
const DEFAULT_CLEANUP_BATCH_LIMIT = 200;

/**
 * Computes a deterministic, privacy-preserving 64-char hex digest for a rate-limit bucket key
 * so raw client IP addresses are never persisted in PostgreSQL.
 *
 * @param {string} rawKey
 * @param {string} [hashSecret]
 * @returns {string}
 */
export function hashRateLimitKey(rawKey, hashSecret = env.RATE_LIMIT_HASH_SECRET, { requireSecret = false } = {}) {
  if (typeof rawKey !== 'string' || rawKey.length === 0) {
    throw new TypeError('Rate limit key must be a non-empty string');
  }
  const hasValidSecret = typeof hashSecret === 'string' && hashSecret.length >= 32;
  if (requireSecret && !hasValidSecret) {
    throw new Error('RATE_LIMIT_HASH_SECRET (>= 32 chars) is required for production PostgreSQL rate limiting');
  }
  if (typeof hashSecret === 'string' && hashSecret.length > 0) {
    return crypto.createHmac('sha256', hashSecret).update(rawKey).digest('hex');
  }
  return crypto.createHash('sha256').update(`opsflow-rate-limit:v1:${rawKey}`).digest('hex');
}

/**
 * Atomic PostgreSQL fixed-window store compatible with `express-rate-limit@8.x`.
 *
 * Concurrency & serverless guarantees:
 * - Marks `localKeys = false` for multi-instance coordination across Vercel Functions.
 * - Uses PostgreSQL authoritative clock (`NOW()`) and `INSERT ... ON CONFLICT DO UPDATE`
 *   to eliminate read-modify-write race conditions and cross-instance clock skew.
 * - Stores only SHA-256/HMAC-SHA256 digests (`key_hash`) in `rate_limit_entries`.
 * - Performs throttled, bounded (`LIMIT 200`) expired-row pruning without background timers.
 * - Propagates storage errors cleanly so `passOnStoreError: false` fails closed.
 */
export class PostgresRateLimitStore {
  /**
   * @param {Object} options
   * @param {string} options.policyName
   * @param {number} options.windowMs
   * @param {() => import('pg').Pool} [options.poolProvider]
   * @param {string} [options.hashSecret]
   * @param {number} [options.cleanupIntervalMs=60000]
   * @param {number} [options.cleanupBatchLimit=200]
   * @param {{ warn?: Function }} [options.logger]
   */
  constructor(options = {}) {
    if (!options || typeof options.policyName !== 'string' || options.policyName.trim() === '') {
      throw new TypeError('PostgresRateLimitStore requires a non-empty policyName');
    }
    if (!Number.isSafeInteger(options.windowMs) || options.windowMs < 1) {
      throw new TypeError('PostgresRateLimitStore requires a positive integer windowMs');
    }

    this.localKeys = false;
    this.prefix = `${options.policyName.trim()}:`;
    this.policyName = options.policyName.trim();
    this.windowMs = options.windowMs;
    this.poolProvider = typeof options.poolProvider === 'function' ? options.poolProvider : getPool;
    this.hashSecret = options.hashSecret;
    this.requireHashSecret = Boolean(options.requireHashSecret);
    if (this.requireHashSecret && (typeof this.hashSecret !== 'string' || this.hashSecret.length < 32)) {
      throw new Error('PostgresRateLimitStore requires a >= 32-char hashSecret in production');
    }
    this.cleanupIntervalMs =
      Number.isSafeInteger(options.cleanupIntervalMs) && options.cleanupIntervalMs >= 0
        ? options.cleanupIntervalMs
        : DEFAULT_CLEANUP_INTERVAL_MS;
    this.cleanupBatchLimit =
      Number.isSafeInteger(options.cleanupBatchLimit) && options.cleanupBatchLimit >= 1
        ? Math.min(options.cleanupBatchLimit, 1000)
        : DEFAULT_CLEANUP_BATCH_LIMIT;
    this.logger = options.logger || console;
    this.lastCleanupAt = 0;
    this.closed = false;
  }

  /**
   * Called by `express-rate-limit` during middleware setup.
   *
   * @param {{ windowMs?: number }} options
   */
  init(options) {
    if (options && Number.isSafeInteger(options.windowMs) && options.windowMs >= 1) {
      this.windowMs = options.windowMs;
    }
  }

  _hashKey(key) {
    return hashRateLimitKey(`${this.prefix}${key}`, this.hashSecret, {
      requireSecret: this.requireHashSecret,
    });
  }

  /**
   * Reads current active hit count for a key without mutating state.
   *
   * @param {string} key
   * @returns {Promise<{ totalHits: number, resetTime: Date } | undefined>}
   */
  async get(key) {
    if (this.closed) {
      throw new Error('PostgreSQL rate limit store is closed');
    }
    const keyHash = this._hashKey(key);
    const pool = this.poolProvider();
    const res = await pool.query(
      `SELECT "hits", "reset_time"
       FROM "rate_limit_entries"
       WHERE "key_hash" = $1 AND "reset_time" > NOW()
       LIMIT 1;`,
      [keyHash]
    );

    if (!res?.rows || res.rows.length === 0) {
      return undefined;
    }

    const row = res.rows[0];
    return {
      totalHits: Number(row.hits),
      resetTime: new Date(row.reset_time),
    };
  }

  /**
   * Atomically increments (or initializes/resets if expired) a rate-limit bucket in PostgreSQL.
   *
   * @param {string} key
   * @returns {Promise<{ totalHits: number, resetTime: Date }>}
   */
  async increment(key) {
    if (this.closed) {
      throw new Error('PostgreSQL rate limit store is closed');
    }
    const keyHash = this._hashKey(key);
    const pool = this.poolProvider();

    const res = await pool.query(
      `INSERT INTO "rate_limit_entries" ("key_hash", "policy", "hits", "reset_time", "updated_at")
       VALUES ($1, $2, 1, NOW() + ($3::double precision * interval '1 millisecond'), NOW())
       ON CONFLICT ("key_hash") DO UPDATE
       SET
         "hits" = CASE
           WHEN "rate_limit_entries"."reset_time" <= NOW() THEN 1
           ELSE "rate_limit_entries"."hits" + 1
         END,
         "reset_time" = CASE
           WHEN "rate_limit_entries"."reset_time" <= NOW()
             THEN NOW() + ($3::double precision * interval '1 millisecond')
           ELSE "rate_limit_entries"."reset_time"
         END,
         "updated_at" = NOW()
       RETURNING "hits", "reset_time";`,
      [keyHash, this.policyName, this.windowMs]
    );

    const row = res?.rows?.[0];
    if (!row) {
      throw new Error('PostgreSQL rate limit increment returned no row');
    }

    const nowMs = Date.now();
    if (nowMs - this.lastCleanupAt >= this.cleanupIntervalMs) {
      this.lastCleanupAt = nowMs;
      await this.cleanupExpired().catch(() => {
        // Best-effort pruning; expired entries never bypass active window reset logic.
      });
    }

    return {
      totalHits: Number(row.hits),
      resetTime: new Date(row.reset_time),
    };
  }

  /**
   * Decrements an active bucket when requested by callers.
   *
   * @param {string} key
   */
  async decrement(key) {
    if (this.closed) {
      throw new Error('PostgreSQL rate limit store is closed');
    }
    const keyHash = this._hashKey(key);
    const pool = this.poolProvider();
    await pool.query(
      `UPDATE "rate_limit_entries"
       SET "hits" = GREATEST("hits" - 1, 0), "updated_at" = NOW()
       WHERE "key_hash" = $1 AND "reset_time" > NOW();`,
      [keyHash]
    );
  }

  /**
   * Deletes an individual rate-limit bucket.
   *
   * @param {string} key
   */
  async resetKey(key) {
    if (this.closed) {
      throw new Error('PostgreSQL rate limit store is closed');
    }
    const keyHash = this._hashKey(key);
    const pool = this.poolProvider();
    await pool.query(`DELETE FROM "rate_limit_entries" WHERE "key_hash" = $1;`, [keyHash]);
  }

  /**
   * Prunes up to `batchLimit` expired rate-limit buckets to bound table growth cleanly.
   *
   * @param {number} [batchLimit]
   * @returns {Promise<number>}
   */
  async cleanupExpired(batchLimit = this.cleanupBatchLimit) {
    const safeLimit =
      Number.isSafeInteger(batchLimit) && batchLimit >= 1 ? Math.min(batchLimit, 1000) : DEFAULT_CLEANUP_BATCH_LIMIT;
    const pool = this.poolProvider();
    const res = await pool.query(
      `WITH expired AS (
         SELECT "key_hash"
         FROM "rate_limit_entries"
         WHERE "reset_time" <= NOW()
         LIMIT $1
         FOR UPDATE SKIP LOCKED
       )
       DELETE FROM "rate_limit_entries"
       USING expired
       WHERE "rate_limit_entries"."key_hash" = expired."key_hash";`,
      [safeLimit]
    );
    return Number(res?.rowCount || 0);
  }

  /**
   * Marks the store closed cleanly without tearing down the shared application pool.
   */
  shutdown() {
    this.closed = true;
  }
}
