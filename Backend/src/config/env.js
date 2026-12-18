import dotenv from 'dotenv';
import { z } from 'zod';

// Load environment variables from .env file
dotenv.config();

const isTest = process.env.NODE_ENV === 'test';

const optionalTrimmedString = z.preprocess(
  (val) => (typeof val === 'string' && val.trim() === '' ? undefined : typeof val === 'string' ? val.trim() : val),
  z.string().optional()
);

const optionalBooleanString = z.preprocess((val) => {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const normalized = val.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
  }
  return val;
}, z.boolean().optional());

const VALID_TRUST_PROXY_VALUES = new Set(['false', '0', '1', '2', '3', '4', '5', 'vercel']);

function extractEmailAddress(headerValue) {
  if (typeof headerValue !== 'string') return '';
  const match = headerValue.match(/<([^<>]+)>/);
  const rawAddr = match ? match[1] : headerValue;
  return rawAddr.trim().toLowerCase();
}

function isValidPostgresUrl(val) {
  try {
    const u = new URL(val);
    return u.protocol === 'postgresql:' || u.protocol === 'postgres:';
  } catch {
    return false;
  }
}

/**
 * Maps validated `TRUST_PROXY` configuration into Express `app.set('trust proxy', ...)` values.
 * Never permits permissive `true`.
 *
 * @param {{ TRUST_PROXY?: string }} [envConfig]
 * @returns {false | number}
 */
export function getExpressTrustProxySetting(envConfig = env) {
  const raw = typeof envConfig?.TRUST_PROXY === 'string' ? envConfig.TRUST_PROXY.trim().toLowerCase() : 'false';
  if (raw === 'false' || raw === '0' || raw === '') return false;
  if (raw === 'vercel') return 1;
  const parsed = Number.parseInt(raw, 10);
  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 5) {
    return parsed;
  }
  return false;
}

/**
 * Zod schema for validating backend runtime environment variables.
 * Enforces fail-fast configuration validation during startup.
 * Prevents credentials or sensitive connection strings from appearing in validation errors.
 */
const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().int().min(1024).max(65535).default(5000),
    FRONTEND_URL: z.string().url().optional(),
    DATABASE_URL: z
      .string({
        required_error: 'DATABASE_URL is required for backend startup',
      })
      .min(1, 'DATABASE_URL cannot be empty')
      .refine(isValidPostgresUrl, 'DATABASE_URL must be a valid PostgreSQL connection URL'),
    DIRECT_DATABASE_URL: z
      .string()
      .optional()
      .refine((val) => !val || isValidPostgresUrl(val), 'DIRECT_DATABASE_URL must be a valid PostgreSQL connection URL if provided'),
    SHADOW_DATABASE_URL: z
      .string()
      .optional()
      .refine((val) => !val || isValidPostgresUrl(val), 'SHADOW_DATABASE_URL must be a valid PostgreSQL connection URL if provided'),
    DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
    DB_POOL_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(30000),
    DB_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(5000),
    DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(10000),
    RATE_LIMIT_STORE: z.preprocess(
      (val) => (typeof val === 'string' && val.trim() === '' ? undefined : typeof val === 'string' ? val.trim().toLowerCase() : val),
      z.enum(['memory', 'postgres']).optional()
    ),
    RATE_LIMIT_HASH_SECRET: optionalTrimmedString,
    TRUST_PROXY: z.preprocess(
      (val) => {
        if (val === undefined || val === null || String(val).trim() === '') return undefined;
        return String(val).trim().toLowerCase();
      },
      z
        .string()
        .refine(
          (val) => VALID_TRUST_PROXY_VALUES.has(val),
          'TRUST_PROXY must be "false", "vercel", or an integer hop count between 1 and 5 (never "true")'
        )
        .optional()
    ),
    PUBLIC_REGISTRATION_ENABLED: optionalBooleanString,
    SMTP_HOST: optionalTrimmedString,
    SMTP_PORT: z.preprocess(
      (val) => (val === undefined || val === null || String(val).trim() === '' ? undefined : val),
      z.coerce.number().int().min(1).max(65535).optional()
    ),
    SMTP_SECURE: optionalBooleanString.default(false),
    SMTP_USER: optionalTrimmedString,
    SMTP_PASS: optionalTrimmedString,
    EMAIL_FROM: optionalTrimmedString,
    EMAIL_REPLY_TO: optionalTrimmedString,
    GOOGLE_CLIENT_ID: optionalTrimmedString,
    GOOGLE_CLIENT_SECRET: optionalTrimmedString,
    GOOGLE_REDIRECT_URI: optionalTrimmedString,
    VERCEL: optionalTrimmedString,
  })
  .superRefine((data, ctx) => {
    const isVercel = data.VERCEL === '1' || data.VERCEL === 'true';

    if (data.NODE_ENV === 'production') {
      if (!data.FRONTEND_URL) {
        ctx.addIssue({
          code: 'custom',
          path: ['FRONTEND_URL'],
          message: 'FRONTEND_URL is required in production',
        });
      } else {
        try {
          const parsedFrontend = new URL(data.FRONTEND_URL);
          const isLocal = parsedFrontend.hostname === 'localhost' || parsedFrontend.hostname === '127.0.0.1';
          if (!isLocal && parsedFrontend.protocol !== 'https:') {
            ctx.addIssue({
              code: 'custom',
              path: ['FRONTEND_URL'],
              message: 'FRONTEND_URL must use HTTPS in production',
            });
          }
        } catch {
          ctx.addIssue({
            code: 'custom',
            path: ['FRONTEND_URL'],
            message: 'FRONTEND_URL must be a valid URL',
          });
        }
      }

      if (isVercel && data.RATE_LIMIT_STORE === 'memory') {
        ctx.addIssue({
          code: 'custom',
          path: ['RATE_LIMIT_STORE'],
          message: 'RATE_LIMIT_STORE cannot be "memory" in Vercel serverless production',
        });
      }

      const resolvedStore = data.RATE_LIMIT_STORE || 'postgres';
      if (resolvedStore === 'postgres') {
        if (!data.RATE_LIMIT_HASH_SECRET || data.RATE_LIMIT_HASH_SECRET.length < 32) {
          ctx.addIssue({
            code: 'custom',
            path: ['RATE_LIMIT_HASH_SECRET'],
            message:
              'RATE_LIMIT_HASH_SECRET (>= 32 chars) is required in production for privacy-preserving rate limiting',
          });
        }
      }

      if (!data.SMTP_HOST) {
        ctx.addIssue({
          code: 'custom',
          path: ['SMTP_HOST'],
          message: 'SMTP_HOST is required in production',
        });
      }
      if (!data.SMTP_PORT) {
        ctx.addIssue({
          code: 'custom',
          path: ['SMTP_PORT'],
          message: 'SMTP_PORT is required in production',
        });
      }
      if (!data.SMTP_USER) {
        ctx.addIssue({
          code: 'custom',
          path: ['SMTP_USER'],
          message: 'SMTP_USER is required in production',
        });
      }
      if (!data.SMTP_PASS) {
        ctx.addIssue({
          code: 'custom',
          path: ['SMTP_PASS'],
          message: 'SMTP_PASS is required in production',
        });
      }
      if (!data.EMAIL_FROM) {
        ctx.addIssue({
          code: 'custom',
          path: ['EMAIL_FROM'],
          message: 'EMAIL_FROM is required in production',
        });
      } else {
        const senderAddr = extractEmailAddress(data.EMAIL_FROM);
        if (!senderAddr || senderAddr.endsWith('.local')) {
          ctx.addIssue({
            code: 'custom',
            path: ['EMAIL_FROM'],
            message: 'EMAIL_FROM must specify a real production sender address (not .local)',
          });
        } else if (
          data.SMTP_HOST &&
          data.SMTP_HOST.trim().toLowerCase() === 'smtp.gmail.com' &&
          data.SMTP_USER &&
          senderAddr !== data.SMTP_USER.trim().toLowerCase()
        ) {
          ctx.addIssue({
            code: 'custom',
            path: ['EMAIL_FROM'],
            message: 'EMAIL_FROM address must match authorized SMTP_USER when using smtp.gmail.com',
          });
        }
      }

      if (data.EMAIL_REPLY_TO) {
        const replyAddr = extractEmailAddress(data.EMAIL_REPLY_TO);
        if (!replyAddr || replyAddr.endsWith('.local')) {
          ctx.addIssue({
            code: 'custom',
            path: ['EMAIL_REPLY_TO'],
            message: 'EMAIL_REPLY_TO must specify a real email address in production',
          });
        }
      }
    }

    const hasGoogleId = Boolean(data.GOOGLE_CLIENT_ID);
    const hasGoogleSecret = Boolean(data.GOOGLE_CLIENT_SECRET);
    if (hasGoogleId !== hasGoogleSecret) {
      ctx.addIssue({
        code: 'custom',
        path: [hasGoogleId ? 'GOOGLE_CLIENT_SECRET' : 'GOOGLE_CLIENT_ID'],
        message: 'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must both be set when enabling Google Sign-In',
      });
    }

    if (data.GOOGLE_REDIRECT_URI) {
      try {
        const parsedRedirect = new URL(data.GOOGLE_REDIRECT_URI);
        if (parsedRedirect.protocol !== 'http:' && parsedRedirect.protocol !== 'https:') {
          ctx.addIssue({
            code: 'custom',
            path: ['GOOGLE_REDIRECT_URI'],
            message: 'GOOGLE_REDIRECT_URI must use HTTP or HTTPS',
          });
        } else if (
          data.NODE_ENV === 'production' &&
          parsedRedirect.hostname !== 'localhost' &&
          parsedRedirect.hostname !== '127.0.0.1' &&
          parsedRedirect.protocol !== 'https:'
        ) {
          ctx.addIssue({
            code: 'custom',
            path: ['GOOGLE_REDIRECT_URI'],
            message: 'GOOGLE_REDIRECT_URI must use HTTPS in production',
          });
        } else if (parsedRedirect.pathname !== '/api/auth/google/callback') {
          ctx.addIssue({
            code: 'custom',
            path: ['GOOGLE_REDIRECT_URI'],
            message: 'GOOGLE_REDIRECT_URI path must be /api/auth/google/callback',
          });
        } else if (data.FRONTEND_URL) {
          const frontendOrigin = new URL(data.FRONTEND_URL).origin;
          if (parsedRedirect.origin !== frontendOrigin) {
            ctx.addIssue({
              code: 'custom',
              path: ['GOOGLE_REDIRECT_URI'],
              message: 'GOOGLE_REDIRECT_URI origin must match FRONTEND_URL',
            });
          }
        }
      } catch {
        ctx.addIssue({
          code: 'custom',
          path: ['GOOGLE_REDIRECT_URI'],
          message: 'GOOGLE_REDIRECT_URI must be a valid URL',
        });
      }
    }
  });

/**
 * Validates and normalizes an explicit environment object without leaking raw values or secrets.
 *
 * @param {Record<string, unknown>} [sourceEnv]
 * @returns {Readonly<Record<string, unknown>>}
 */
export function parseEnvConfig(sourceEnv = process.env) {
  const nodeEnv = sourceEnv.NODE_ENV;
  const isTestEnv = nodeEnv === 'test';
  const isVercelEnv = sourceEnv.VERCEL === '1' || sourceEnv.VERCEL === 'true';

  const rawEnv = {
    NODE_ENV: nodeEnv,
    PORT: sourceEnv.PORT,
    FRONTEND_URL:
      typeof sourceEnv.FRONTEND_URL === 'string' && sourceEnv.FRONTEND_URL.trim() !== ''
        ? sourceEnv.FRONTEND_URL.trim()
        : nodeEnv === 'production'
          ? undefined
          : 'http://localhost:3000',
    DATABASE_URL:
      sourceEnv.DATABASE_URL ||
      (isTestEnv ? 'postgresql://test_user:test_pass@localhost:5432/opsflow_test?schema=public' : undefined),
    DIRECT_DATABASE_URL:
      typeof sourceEnv.DIRECT_DATABASE_URL === 'string' && sourceEnv.DIRECT_DATABASE_URL.trim() !== ''
        ? sourceEnv.DIRECT_DATABASE_URL.trim()
        : undefined,
    SHADOW_DATABASE_URL:
      typeof sourceEnv.SHADOW_DATABASE_URL === 'string' && sourceEnv.SHADOW_DATABASE_URL.trim() !== ''
        ? sourceEnv.SHADOW_DATABASE_URL.trim()
        : undefined,
    DB_POOL_MAX: sourceEnv.DB_POOL_MAX,
    DB_POOL_IDLE_TIMEOUT_MS: sourceEnv.DB_POOL_IDLE_TIMEOUT_MS,
    DB_CONNECT_TIMEOUT_MS: sourceEnv.DB_CONNECT_TIMEOUT_MS,
    DB_STATEMENT_TIMEOUT_MS: sourceEnv.DB_STATEMENT_TIMEOUT_MS,
    RATE_LIMIT_STORE: sourceEnv.RATE_LIMIT_STORE,
    RATE_LIMIT_HASH_SECRET: sourceEnv.RATE_LIMIT_HASH_SECRET,
    TRUST_PROXY: sourceEnv.TRUST_PROXY,
    PUBLIC_REGISTRATION_ENABLED: sourceEnv.PUBLIC_REGISTRATION_ENABLED,
    SMTP_HOST: sourceEnv.SMTP_HOST,
    SMTP_PORT: sourceEnv.SMTP_PORT,
    SMTP_SECURE: sourceEnv.SMTP_SECURE,
    SMTP_USER: sourceEnv.SMTP_USER,
    SMTP_PASS: sourceEnv.SMTP_PASS,
    EMAIL_FROM:
      typeof sourceEnv.EMAIL_FROM === 'string' && sourceEnv.EMAIL_FROM.trim() !== ''
        ? sourceEnv.EMAIL_FROM.trim()
        : nodeEnv === 'production'
          ? undefined
          : 'OpsFlow <no-reply@opsflow.local>',
    EMAIL_REPLY_TO: sourceEnv.EMAIL_REPLY_TO,
    GOOGLE_CLIENT_ID: sourceEnv.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: sourceEnv.GOOGLE_CLIENT_SECRET,
    GOOGLE_REDIRECT_URI: sourceEnv.GOOGLE_REDIRECT_URI,
    VERCEL: sourceEnv.VERCEL,
  };

  const parsed = envSchema.safeParse(rawEnv);

  if (!parsed.success) {
    // Sanitize errors so no credentials, raw input values, or partial passwords are ever exposed
    const fieldErrors = parsed.error.flatten().fieldErrors;
    console.error('[Configuration Error] Invalid backend environment configuration:');
    for (const [key, errors] of Object.entries(fieldErrors)) {
      console.error(`- ${key}: ${errors.join(', ')}`);
    }
    throw new Error('Environment configuration validation failed. Check server configuration.');
  }

  const resolved = {
    ...parsed.data,
    RATE_LIMIT_STORE:
      parsed.data.RATE_LIMIT_STORE ||
      (parsed.data.NODE_ENV === 'production' ? 'postgres' : 'memory'),
    TRUST_PROXY:
      parsed.data.TRUST_PROXY ||
      (isVercelEnv ? 'vercel' : 'false'),
    PUBLIC_REGISTRATION_ENABLED:
      parsed.data.PUBLIC_REGISTRATION_ENABLED !== undefined
        ? parsed.data.PUBLIC_REGISTRATION_ENABLED
        : parsed.data.NODE_ENV !== 'production',
  };

  return resolved;
}

/**
 * Returns whether server-side Google OAuth 2.0 / OIDC is explicitly configured.
 *
 * @param {Record<string, unknown>} [envConfig]
 * @returns {boolean}
 */
export function isGoogleAuthConfigured(envConfig = env) {
  return Boolean(
    typeof envConfig?.GOOGLE_CLIENT_ID === 'string' &&
      envConfig.GOOGLE_CLIENT_ID.trim().length > 0 &&
      typeof envConfig?.GOOGLE_CLIENT_SECRET === 'string' &&
      envConfig.GOOGLE_CLIENT_SECRET.trim().length > 0
  );
}

/**
 * Resolves the canonical server-side Google OAuth callback URL matching `FRONTEND_URL`.
 *
 * @param {Record<string, unknown>} [envConfig]
 * @returns {string}
 */
export function getGoogleRedirectUri(envConfig = env) {
  if (typeof envConfig?.GOOGLE_REDIRECT_URI === 'string' && envConfig.GOOGLE_REDIRECT_URI.trim()) {
    return envConfig.GOOGLE_REDIRECT_URI.trim();
  }
  const base = typeof envConfig?.FRONTEND_URL === 'string' && envConfig.FRONTEND_URL.trim()
    ? envConfig.FRONTEND_URL.trim()
    : 'http://localhost:3000';
  return new URL('/api/auth/google/callback', base).toString();
}

export const env = parseEnvConfig(process.env);
