import dotenv from 'dotenv';
import { z } from 'zod';

// Load environment variables from .env file
dotenv.config();

/**
 * Zod schema for validating backend runtime environment variables.
 * Enforces fail-fast configuration validation during startup.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1024).max(65535).default(5000),
  FRONTEND_URL: z.string().url().default('http://localhost:3000'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid backend environment configuration:');
  console.error(JSON.stringify(parsed.error.format(), null, 2));
  throw new Error('Environment configuration error. Please verify your environment variables.');
}

export const env = parsed.data;
