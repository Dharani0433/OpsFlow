import dotenv from 'dotenv';
import { z } from 'zod';

// Load environment variables from .env file
dotenv.config();

const isTest = process.env.NODE_ENV === 'test';

/**
 * Zod schema for validating backend runtime environment variables.
 * Enforces fail-fast configuration validation during startup.
 * Prevents credentials or sensitive connection strings from appearing in validation errors.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1024).max(65535).default(5000),
  FRONTEND_URL: z.string().url().default('http://localhost:3000'),
  DATABASE_URL: z
    .string({
      required_error: 'DATABASE_URL is required for backend startup',
    })
    .min(1, 'DATABASE_URL cannot be empty')
    .refine((val) => {
      try {
        const u = new URL(val);
        return u.protocol === 'postgresql:' || u.protocol === 'postgres:';
      } catch {
        return false;
      }
    }, 'DATABASE_URL must be a valid PostgreSQL connection URL'),
  SHADOW_DATABASE_URL: z
    .string()
    .optional()
    .refine((val) => {
      if (!val) return true;
      try {
        const u = new URL(val);
        return u.protocol === 'postgresql:' || u.protocol === 'postgres:';
      } catch {
        return false;
      }
    }, 'SHADOW_DATABASE_URL must be a valid PostgreSQL connection URL if provided'),
});

// Guard against test fallback being used in development or production
// In non-test environments, missing DATABASE_URL strictly causes validation failure.
const rawEnv = {
  NODE_ENV: process.env.NODE_ENV,
  PORT: process.env.PORT,
  FRONTEND_URL: process.env.FRONTEND_URL,
  DATABASE_URL:
    process.env.DATABASE_URL ||
    (isTest ? 'postgresql://test_user:test_pass@localhost:5432/opsflow_test?schema=public' : undefined),
  SHADOW_DATABASE_URL: process.env.SHADOW_DATABASE_URL,
};

const parsed = envSchema.safeParse(rawEnv);

if (!parsed.success) {
  // Sanitize errors so no credentials, raw input values, or partial passwords are ever exposed
  const fieldErrors = parsed.error.flatten().fieldErrors;
  console.error('[Configuration Error] Invalid backend environment configuration:');
  for (const [key, errors] of Object.entries(fieldErrors)) {
    // Only output field names and error messages, never the raw received value
    console.error(`- ${key}: ${errors.join(', ')}`);
  }
  throw new Error('Environment configuration validation failed. Check server configuration.');
}

export const env = parsed.data;
