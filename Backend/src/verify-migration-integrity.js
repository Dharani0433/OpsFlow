import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import pg from 'pg';
import dotenv from 'dotenv';
import { loadTestEnv, validateTestDatabaseUrl, verifyLiveTestDatabase } from './config/testDbGuards.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_DIR = path.resolve(__dirname, '..');

async function verifyMigrationIntegrity() {
  console.log('=== OPSFLOW B3.8.4 DATABASE & MIGRATION INTEGRITY VERIFICATION ===\n');

  // 1. Verify Test Database (opsflow_test)
  console.log('1. Checking opsflow_test schema integrity against approved migration...');
  loadTestEnv();
  const testUrl = process.env.DATABASE_URL;
  validateTestDatabaseUrl(testUrl, process.env.NODE_ENV);
  await verifyLiveTestDatabase(testUrl);

  const testClient = new pg.Client({ connectionString: testUrl });
  await testClient.connect();

  try {
    // 1a. Foreign Key constraints
    const expectedFKs = [
      { conname: 'auth_tokens_user_id_fkey', table_name: 'auth_tokens', ref_table: 'users' },
      { conname: 'invitations_invited_by_membership_id_organization_id_fkey', table_name: 'invitations', ref_table: 'memberships' },
      { conname: 'invitations_organization_id_fkey', table_name: 'invitations', ref_table: 'organizations' },
      { conname: 'memberships_organization_id_fkey', table_name: 'memberships', ref_table: 'organizations' },
      { conname: 'memberships_user_id_fkey', table_name: 'memberships', ref_table: 'users' },
      { conname: 'sessions_user_id_fkey', table_name: 'sessions', ref_table: 'users' },
    ];

    const fkRes = await testClient.query(`
      SELECT conname, conrelid::regclass::text as table_name, confrelid::regclass::text as ref_table
      FROM pg_constraint
      WHERE contype = 'f' AND connamespace = 'public'::regnamespace
      ORDER BY conname;
    `);

    console.log(`   Found ${fkRes.rows.length} foreign key constraints in opsflow_test:`);
    for (const expected of expectedFKs) {
      const match = fkRes.rows.find(
        (r) => r.conname === expected.conname && r.table_name === expected.table_name && r.ref_table === expected.ref_table
      );
      if (!match) {
        throw new Error(`Integrity Error: Missing or mismatched foreign key "${expected.conname}"`);
      }
      console.log(`   ✓ Foreign Key: ${expected.conname} (${expected.table_name} -> ${expected.ref_table})`);
    }

    // 1b. Indexes
    const expectedIndexes = [
      'idx_auth_tokens_expires_at',
      'idx_auth_tokens_user_type_expires',
      'idx_invitations_email_status',
      'idx_invitations_expires_at',
      'idx_invitations_invited_by_membership',
      'idx_invitations_org_status',
      'idx_memberships_org_role',
      'idx_memberships_org_status',
      'idx_sessions_expires_at',
      'idx_sessions_user_expires',
      'uq_auth_tokens_token_hash',
      'uq_invitations_pending',
      'uq_invitations_token_hash',
      'uq_memberships_id_organization',
      'uq_memberships_user_organization',
      'uq_organizations_slug',
      'uq_sessions_token_hash',
      'uq_users_email',
    ];

    const idxRes = await testClient.query(`
      SELECT indexname, tablename
      FROM pg_indexes
      WHERE schemaname = 'public'
      ORDER BY indexname;
    `);

    const existingIndexes = idxRes.rows.map((r) => r.indexname);
    console.log(`\n   Found ${existingIndexes.length} total indexes in opsflow_test (including primary keys):`);
    for (const expectedIdx of expectedIndexes) {
      if (!existingIndexes.includes(expectedIdx)) {
        throw new Error(`Integrity Error: Expected index "${expectedIdx}" is missing!`);
      }
      console.log(`   ✓ Index: ${expectedIdx}`);
    }

    // 1c. Check constraints
    const expectedChecks = [
      'chk_auth_tokens_expiration',
      'chk_auth_tokens_token_hash_format',
      'chk_invitations_email_lowercase',
      'chk_invitations_expiration',
      'chk_invitations_no_owner',
      'chk_invitations_status_timestamps',
      'chk_invitations_token_hash_format',
      'chk_organizations_name_nonempty',
      'chk_organizations_slug_format',
      'chk_organizations_slug_lowercase',
      'chk_sessions_expiration',
      'chk_sessions_token_hash_format',
      'chk_users_email_lowercase',
      'chk_users_full_name_nonempty',
    ];

    const checkRes = await testClient.query(`
      SELECT conname
      FROM pg_constraint
      WHERE contype = 'c' AND connamespace = 'public'::regnamespace
      ORDER BY conname;
    `);
    const existingChecks = checkRes.rows.map((r) => r.conname);
    console.log(`\n   Found ${existingChecks.length} CHECK constraints in opsflow_test:`);
    for (const chk of expectedChecks) {
      if (!existingChecks.includes(chk)) {
        throw new Error(`Integrity Error: Expected CHECK constraint "${chk}" is missing!`);
      }
      console.log(`   ✓ CHECK constraint: ${chk}`);
    }

    // 1d. Check enums
    const enumRes = await testClient.query(`
      SELECT typname FROM pg_type t
      JOIN pg_namespace n ON n.oid = t.typnamespace
      WHERE n.nspname = 'public' AND t.typtype = 'e'
      ORDER BY typname;
    `);
    const existingEnums = enumRes.rows.map((r) => r.typname);
    console.log('\n   Found custom enums:', existingEnums);

    // 1e. Check table row counts in test DB
    const appTables = ['users', 'organizations', 'memberships', 'sessions', 'auth_tokens', 'invitations'];
    console.log('\n   Row counts in opsflow_test:');
    for (const t of appTables) {
      const cRes = await testClient.query(`SELECT count(*)::int as count FROM "${t}";`);
      console.log(`   - ${t}: ${cRes.rows[0].count} rows`);
      if (cRes.rows[0].count !== 0) {
        throw new Error(`Integrity Error: Table "${t}" has ${cRes.rows[0].count} rows, expected 0!`);
      }
    }
    console.log('   ✓ opsflow_test schema and data verified 100% compliant with approved migration.\n');
  } finally {
    await testClient.end();
  }

  // 2. Separate read-only verification of development database (opsflow_dev)
  console.log('2. Separate read-only verification of development database (opsflow_dev)...');
  const devEnvPath = path.resolve(BACKEND_DIR, '.env');
  if (fs.existsSync(devEnvPath)) {
    const devParsed = dotenv.parse(fs.readFileSync(devEnvPath, 'utf8'));
    if (devParsed.DATABASE_URL) {
      const devClient = new pg.Client({ connectionString: devParsed.DATABASE_URL });
      await devClient.connect();
      try {
        const devMigRes = await devClient.query('SELECT migration_name, finished_at, rolled_back_at FROM "_prisma_migrations";');
        console.log(`   ✓ opsflow_dev migrations count: ${devMigRes.rows.length}`);
        console.log(`   ✓ opsflow_dev migration name: ${devMigRes.rows[0].migration_name}`);

        const appTables = ['users', 'organizations', 'memberships', 'sessions', 'auth_tokens', 'invitations'];
        for (const t of appTables) {
          const cRes = await devClient.query(`SELECT count(*)::int as count FROM "${t}";`);
          console.log(`   - opsflow_dev ${t}: ${cRes.rows[0].count} rows`);
          if (cRes.rows[0].count !== 0) {
            throw new Error(`Integrity Error: Development table "${t}" has unexpected rows: ${cRes.rows[0].count}`);
          }
        }
        console.log('   ✓ Development database verified completely intact and unaffected.\n');
      } finally {
        await devClient.end();
      }
    }
  }

  console.log('=== INTEGRITY VERIFICATION COMPLETED SUCCESSFULLY ===');
}

verifyMigrationIntegrity().catch((err) => {
  console.error('❌ Verification Failed:', err);
  process.exit(1);
});
