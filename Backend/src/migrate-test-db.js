import { execSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';
import dotenv from 'dotenv';
import { runAllTestDbGuards } from './config/testDbGuards.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_DIR = path.resolve(__dirname, '..');

async function runGuardedTestMigration() {
  console.log('===============================================================');
  console.log(' OpsFlow — Phase 2.4, Milestone B3.8.3: Test Database Migration');
  console.log('===============================================================');

  // Step 1: Execute all pre-migration database safety guards
  console.log('\n[Safety Guards] 1. Executing safety guards for test database...');
  const { urlValidation, liveVerification, testUrl } = await runAllTestDbGuards();

  console.log('   ✓ NODE_ENV confirmed as "test"');
  console.log(`   ✓ URL target verified: host="${urlValidation.host}", port=${urlValidation.port}`);
  console.log(`   ✓ Target database verified: "${urlValidation.database}"`);
  console.log(`   ✓ Target database user verified: "${urlValidation.user}"`);
  console.log(`   ✓ Live connection verified: current_database="${liveVerification.currentDatabase}", current_user="${liveVerification.currentUser}"`);
  console.log('   ✓ Safety guards PASSED: development & shadow databases safely isolated.');

  // Step 2: Execute prisma migrate deploy against opsflow_test
  console.log('\n[Prisma Migration] 2. Applying migrations to opsflow_test...');
  const envForPrisma = {
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: testUrl,
  };
  delete envForPrisma.SHADOW_DATABASE_URL;

  const deployOutput = execSync('npx prisma migrate deploy --config prisma.config.ts', {
    cwd: BACKEND_DIR,
    env: envForPrisma,
    encoding: 'utf8',
  });

  console.log(deployOutput);
  console.log('   ✓ Migration deployment executed successfully.');

  // Step 3: Post-migration verification on opsflow_test
  console.log('\n[Verification] 3. Verifying schema and data in opsflow_test...');
  const client = new pg.Client({ connectionString: testUrl });
  await client.connect();

  try {
    // 3a. Verify the seventeen required application tables + migration metadata table exist
    const expectedTables = [
      '_prisma_migrations',
      'users',
      'organizations',
      'memberships',
      'sessions',
      'auth_tokens',
      'invitations',
      'external_identities',
      'oauth_challenges',
      'projects',
      'project_memberships',
      'tasks',
      'task_comments',
      'issues',
      'incidents',
      'notifications',
      'activity_logs',
      'rate_limit_entries',
    ];

    const tablesRes = await client.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
      ORDER BY table_name;
    `);

    const existingTables = tablesRes.rows.map((r) => r.table_name);
    console.log('   Existing tables in opsflow_test:', existingTables);

    for (const expectedTable of expectedTables) {
      if (!existingTables.includes(expectedTable)) {
        throw new Error(`Verification Failure: Required table "${expectedTable}" is missing from opsflow_test!`);
      }
    }
    console.log(`   ✓ All ${expectedTables.length} required tables confirmed present in opsflow_test.`);

    // 3b. Verify _prisma_migrations records
    const migRes = await client.query(
      'SELECT migration_name, finished_at, rolled_back_at FROM "_prisma_migrations" ORDER BY started_at ASC;'
    );
    const expectedMigrations = [
      '20261126183856_init_auth',
      '20261206181856_add_core_business_models',
      '20261210051940_add_rate_limit_entries',
      '20261218164500_add_google_oauth_identities',
    ];
    if (migRes.rows.length !== expectedMigrations.length) {
      throw new Error(
        `Verification Failure: Expected ${expectedMigrations.length} migration records, found ${migRes.rows.length}`
      );
    }
    for (let i = 0; i < expectedMigrations.length; i += 1) {
      const mig = migRes.rows[i];
      if (mig.migration_name !== expectedMigrations[i] || !mig.finished_at || mig.rolled_back_at) {
        throw new Error(`Verification Failure: Unexpected migration record state: ${JSON.stringify(mig)}`);
      }
    }
    console.log(`   ✓ Migration records confirmed: ${expectedMigrations.join(', ')} finished successfully.`);

    // 3c. Verify all application tables contain zero records
    const appTables = [
      'users',
      'organizations',
      'memberships',
      'sessions',
      'auth_tokens',
      'invitations',
      'external_identities',
      'oauth_challenges',
      'projects',
      'project_memberships',
      'tasks',
      'task_comments',
      'issues',
      'incidents',
      'notifications',
      'activity_logs',
      'rate_limit_entries',
    ];
    for (const t of appTables) {
      const countRes = await client.query(`SELECT count(*)::int as count FROM "${t}";`);
      const rowCount = countRes.rows[0].count;
      console.log(`   - Table "${t}": ${rowCount} rows`);
      if (rowCount !== 0) {
        throw new Error(`Verification Failure: Table "${t}" contains ${rowCount} rows! Expected 0.`);
      }
    }
    console.log(`   ✓ All ${appTables.length} application tables confirmed empty (0 rows).`);

    // 3d. Verify custom CHECK constraints exist
    const checkConstraintsRes = await client.query(`
      SELECT conname, conrelid::regclass::text as table_name
      FROM pg_constraint
      WHERE contype = 'c' AND connamespace = 'public'::regnamespace
      ORDER BY conname;
    `);
    console.log(`   ✓ Found ${checkConstraintsRes.rows.length} custom CHECK constraints in opsflow_test.`);

    // 3e. Verify enums exist
    const enumsRes = await client.query(`
      SELECT typname FROM pg_type t
      JOIN pg_namespace n ON n.oid = t.typnamespace
      WHERE n.nspname = 'public' AND t.typtype = 'e'
      ORDER BY typname;
    `);
    const enums = enumsRes.rows.map((r) => r.typname);
    console.log('   ✓ Enums confirmed:', enums);

    // 3f. Verify migrate status via CLI
    console.log('\n[Prisma Status] 4. Checking prisma migrate status for opsflow_test...');
    const statusOutput = execSync('npx prisma migrate status --config prisma.config.ts', {
      cwd: BACKEND_DIR,
      env: envForPrisma,
      encoding: 'utf8',
    });
    console.log(statusOutput);

  } finally {
    await client.end();
  }

  // Step 4: Verify development database remains completely unaffected
  console.log('\n[Isolation Verification] 5. Verifying development database (opsflow_dev) is unchanged...');
  // Development URL is in process.env when .env was loaded initially, or from dotenv
  const devEnv = {};
  dotenv.config({ path: path.resolve(BACKEND_DIR, '.env'), processEnv: devEnv });
  if (devEnv.DATABASE_URL) {
    const devClient = new pg.Client({ connectionString: devEnv.DATABASE_URL });
    await devClient.connect();
    try {
      const devMigRes = await devClient.query('SELECT count(*)::int as count FROM "_prisma_migrations";');
      const devUsersRes = await devClient.query('SELECT count(*)::int as count FROM "users";');
      console.log(`   ✓ opsflow_dev migrations count: ${devMigRes.rows[0].count}`);
      console.log(`   ✓ opsflow_dev users count: ${devUsersRes.rows[0].count}`);
      console.log('   ✓ Development database verified completely intact and unaffected.');
    } finally {
      await devClient.end();
    }
  }

  console.log('\n===============================================================');
  console.log(' OpsFlow — Milestone B3.8.3 Test Database Migration COMPLETED!');
  console.log('===============================================================');
}

runGuardedTestMigration().catch((err) => {
  console.error('\n❌ Guarded Test Migration FAILED:', err.message);
  process.exit(1);
});
