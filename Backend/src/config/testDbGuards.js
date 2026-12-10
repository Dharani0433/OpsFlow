import fs from 'fs';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_DIR = path.resolve(__dirname, '../..');

/**
 * Loads the test environment configuration from Backend/.env.test.
 * - Rejects missing or unreadable .env.test files.
 * - Explicitly rejects missing or empty DATABASE_URL in .env.test, even when an inherited DATABASE_URL exists.
 * - Prevents fallback to development credentials.
 * - Enforces NODE_ENV=test.
 * - Strips SHADOW_DATABASE_URL.
 */
export function loadTestEnv(customPath = null) {
  const envPath = customPath || path.resolve(BACKEND_DIR, '.env.test');

  if (!fs.existsSync(envPath)) {
    throw new Error(`Failed to load test environment configuration: file not found at ${envPath}`);
  }

  try {
    fs.accessSync(envPath, fs.constants.R_OK);
  } catch (_e) {
    throw new Error(`Failed to load test environment configuration: file unreadable at ${envPath}`);
  }

  const rawContent = fs.readFileSync(envPath, 'utf8');
  const parsed = dotenv.parse(rawContent);

  if (!parsed.DATABASE_URL || typeof parsed.DATABASE_URL !== 'string' || !parsed.DATABASE_URL.trim()) {
    throw new Error(`Safety Violation: Test environment file at ${envPath} must explicitly define a non-empty DATABASE_URL.`);
  }

  // Clear any existing database, direct migration, or shadow URL from process.env to prevent inheritance or fallback
  delete process.env.DATABASE_URL;
  delete process.env.DIRECT_DATABASE_URL;
  delete process.env.SHADOW_DATABASE_URL;

  // Apply parsed env from .env.test into process.env
  for (const [key, value] of Object.entries(parsed)) {
    process.env[key] = value;
  }

  // Strictly enforce test environment
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = parsed.DATABASE_URL.trim();

  return {
    DATABASE_URL: process.env.DATABASE_URL,
    NODE_ENV: process.env.NODE_ENV,
    PORT: process.env.PORT,
  };
}

/**
 * Validates the database URL against strict safety guards.
 * Throws immediately if:
 * - NODE_ENV is not 'test'
 * - Host is not localhost / 127.0.0.1
 * - Port is not 5432
 * - Database is not 'opsflow_test'
 * - Role/User is not 'opsflow_test_app'
 * - Target is development ('opsflow_dev') or shadow ('opsflow_shadow') database
 * - Connection URL contains unexpected query parameters that could alter schema or connection behavior
 * - Schema parameter is present and not 'public'
 */
export function validateTestDatabaseUrl(rawUrl, nodeEnv = process.env.NODE_ENV) {
  if (nodeEnv !== 'test') {
    throw new Error(`Safety Violation: NODE_ENV must be "test" for test database operations. Received: "${nodeEnv}"`);
  }

  if (!rawUrl || typeof rawUrl !== 'string') {
    throw new Error('Safety Violation: DATABASE_URL is missing or empty.');
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch (_e) {
    throw new Error('Safety Violation: DATABASE_URL is not a valid URL.');
  }

  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
    throw new Error(`Safety Violation: Invalid protocol "${parsed.protocol}". Expected "postgresql:".`);
  }

  const hostname = parsed.hostname.toLowerCase();
  if (hostname !== 'localhost' && hostname !== '127.0.0.1') {
    throw new Error(`Safety Violation: Test database must target localhost or 127.0.0.1. Received host: "${hostname}".`);
  }

  const port = parsed.port || '5432';
  if (port !== '5432') {
    throw new Error(`Safety Violation: Test database must target port 5432. Received port: "${port}".`);
  }

  // Database pathname without leading slash
  const dbName = parsed.pathname.replace(/^\//, '');

  if (dbName === 'opsflow_dev') {
    throw new Error('CRITICAL SAFETY ABORT: Attempted to run test operation against development database "opsflow_dev"!');
  }

  if (dbName === 'opsflow_shadow') {
    throw new Error('CRITICAL SAFETY ABORT: Attempted to run test operation against shadow database "opsflow_shadow"!');
  }

  if (dbName !== 'opsflow_test') {
    throw new Error(`Safety Violation: Expected target database "opsflow_test". Received: "${dbName}".`);
  }

  const username = decodeURIComponent(parsed.username);
  if (username === 'opsflow_app') {
    throw new Error('CRITICAL SAFETY ABORT: Attempted to connect using development role "opsflow_app" instead of test role!');
  }

  if (username !== 'opsflow_test_app') {
    throw new Error(`Safety Violation: Expected database user "opsflow_test_app". Received: "${username}".`);
  }

  // Validate URL query parameters: schema must be 'public' if present; reject unexpected parameters
  for (const [key, value] of parsed.searchParams.entries()) {
    if (key === 'schema') {
      if (value.toLowerCase() !== 'public') {
        throw new Error(`Safety Violation: Expected schema "public". Received: "${value}".`);
      }
    } else {
      throw new Error(`Safety Violation: Unexpected connection URL parameter "${key}". Parameters that could alter connection or schema behavior are forbidden in test configuration.`);
    }
  }

  return {
    valid: true,
    host: hostname,
    port: 5432,
    database: dbName,
    user: username,
    schema: parsed.searchParams.get('schema') || 'public',
  };
}

/**
 * Connects to the database and verifies current_database() and current_user via a read-only query.
 * Guarantees the actual active PostgreSQL connection matches the target test database and role.
 */
export async function verifyLiveTestDatabase(connectionString, ClientClass = pg.Client) {
  const client = new ClientClass({ connectionString });
  try {
    await client.connect();
    const res = await client.query('SELECT current_database() as db, current_user as usr;');
    const row = res.rows[0];

    if (row.db !== 'opsflow_test') {
      throw new Error(`CRITICAL SAFETY ABORT: Live database identity check returned database "${row.db}" instead of "opsflow_test"!`);
    }

    if (row.usr !== 'opsflow_test_app') {
      throw new Error(`CRITICAL SAFETY ABORT: Live database identity check returned user "${row.usr}" instead of "opsflow_test_app"!`);
    }

    return {
      connected: true,
      currentDatabase: row.db,
      currentUser: row.usr,
    };
  } finally {
    try {
      await client.end();
    } catch (_e) {
      // Ignore cleanup error on end
    }
  }
}

/**
 * Orchestrates all database safety guards:
 * 1. Loads .env.test with override guarantees.
 * 2. Validates connection URL syntax and target constraints.
 * 3. Verifies live database identity and permissions.
 */
export async function runAllTestDbGuards(customEnvPath = null, ClientClass = pg.Client) {
  loadTestEnv(customEnvPath);
  const testUrl = process.env.DATABASE_URL;

  const urlValidation = validateTestDatabaseUrl(testUrl, process.env.NODE_ENV);
  const liveVerification = await verifyLiveTestDatabase(testUrl, ClientClass);

  return {
    urlValidation,
    liveVerification,
    testUrl,
  };
}
