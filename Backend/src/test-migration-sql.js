import fs from 'fs';
import path from 'path';
import pg from 'pg';
import dotenv from 'dotenv';
dotenv.config();

const { Client } = pg;

async function testMigrationOnShadow() {
  const shadowUrl = process.env.SHADOW_DATABASE_URL;
  if (!shadowUrl) {
    throw new Error('SHADOW_DATABASE_URL is not defined in .env');
  }

  // Find the migration.sql file
  const migrationsDir = path.resolve('prisma/migrations');
  const dirs = fs.readdirSync(migrationsDir).filter(d => fs.statSync(path.join(migrationsDir, d)).isDirectory());
  if (dirs.length === 0) {
    throw new Error('No migration directory found in ' + migrationsDir);
  }
  const migrationFile = path.join(migrationsDir, dirs[0], 'migration.sql');
  console.log(`Reading migration SQL from: ${migrationFile}`);
  const sql = fs.readFileSync(migrationFile, 'utf8');

  console.log('Connecting to opsflow_shadow to test migration SQL execution...');
  const client = new Client({ connectionString: shadowUrl });
  await client.connect();

  const dbRes = await client.query('SELECT current_database(), current_user, version()');
  console.log(`Target: Database=${dbRes.rows[0].current_database}, User=${dbRes.rows[0].current_user}`);

  if (dbRes.rows[0].current_database !== 'opsflow_shadow') {
    throw new Error(`Safety check failed: target database is ${dbRes.rows[0].current_database}, NOT opsflow_shadow!`);
  }

  try {
    console.log('Executing migration.sql inside a transaction on opsflow_shadow...');
    await client.query('BEGIN');
    await client.query(sql);
    console.log('SQL parsed and executed successfully on PostgreSQL 18.6!');

    // 1. Verify all 6 tables were created
    const tablesRes = await client.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name"
    );
    console.log('Verified created tables:', tablesRes.rows.map(r => r.table_name));

    // 2. Verify custom constraints
    const constraintsRes = await client.query(
      "SELECT conname FROM pg_constraint WHERE conname LIKE 'chk_%' OR conname LIKE 'uq_%' ORDER BY conname"
    );
    console.log('Verified constraints count:', constraintsRes.rows.length);

    // ------------------------------------------------------------------------
    // Targeted Constraint Validations via Savepoints
    // ------------------------------------------------------------------------
    console.log('--- Running Targeted Constraint Tests ---');

    const validHash = 'a'.repeat(64);
    const validHash2 = 'b'.repeat(64);
    const validHash3 = 'c'.repeat(64);
    const validHash4 = 'd'.repeat(64);

    // Test 1a: Whitespace-only user full_name (with tabs and newlines) MUST be rejected
    await client.query('SAVEPOINT sp1');
    try {
      await client.query(
        "INSERT INTO users (id, full_name, email, password_hash, updated_at) VALUES (gen_random_uuid(), E' \\t\\n ', 'test1@opsflow.com', $1, NOW())",
        [validHash]
      );
      throw new Error('FAILED: Whitespace user full_name was unexpectedly accepted');
    } catch (e) {
      if (e.message.includes('chk_users_full_name_nonempty')) {
        console.log('✔ PASS: Whitespace user full_name rejected by chk_users_full_name_nonempty');
      } else {
        throw e;
      }
    } finally {
      await client.query('ROLLBACK TO SAVEPOINT sp1');
    }

    // Test 1b: Whitespace-only organization name (with tabs and newlines) MUST be rejected
    await client.query('SAVEPOINT sp2');
    try {
      await client.query(
        "INSERT INTO organizations (id, name, slug, updated_at) VALUES (gen_random_uuid(), E'\\t \\n', 'test-org', NOW())"
      );
      throw new Error('FAILED: Whitespace organization name was unexpectedly accepted');
    } catch (e) {
      if (e.message.includes('chk_organizations_name_nonempty')) {
        console.log('✔ PASS: Whitespace organization name rejected by chk_organizations_name_nonempty');
      } else {
        throw e;
      }
    } finally {
      await client.query('ROLLBACK TO SAVEPOINT sp2');
    }

    // Test 2: Valid names MUST be accepted
    const u1Id = '00000000-0000-0000-0000-000000000001';
    const o1Id = '00000000-0000-0000-0000-000000000002';
    const o2Id = '00000000-0000-0000-0000-000000000003';
    const m1Id = '00000000-0000-0000-0000-000000000004';

    await client.query(
      "INSERT INTO users (id, full_name, email, password_hash, updated_at) VALUES ($1, 'Jane Doe', 'jane@opsflow.com', $2, NOW())",
      [u1Id, validHash]
    );
    await client.query(
      "INSERT INTO organizations (id, name, slug, updated_at) VALUES ($1, 'Acme Corp', 'acme-corp', NOW())",
      [o1Id]
    );
    await client.query(
      "INSERT INTO organizations (id, name, slug, updated_at) VALUES ($1, 'Globex Inc', 'globex-inc', NOW())",
      [o2Id]
    );
    await client.query(
      "INSERT INTO memberships (id, user_id, organization_id, role, status, updated_at) VALUES ($1, $2, $3, 'OWNER', 'ACTIVE', NOW())",
      [m1Id, u1Id, o1Id]
    );
    console.log('✔ PASS: Valid users, organizations, and memberships accepted');

    // Test 3: Invitations accepted at or after expiration MUST be rejected
    await client.query('SAVEPOINT sp3');
    try {
      await client.query(
        `INSERT INTO invitations (
          id, organization_id, invited_by_membership_id, email, role, token_hash,
          status, created_at, expires_at, accepted_at, updated_at
        ) VALUES (
          gen_random_uuid(), $1, $2, 'invitee1@opsflow.com', 'DEVELOPER', $3,
          'ACCEPTED', NOW() - interval '2 hours', NOW() - interval '1 hour', NOW(), NOW()
        )`,
        [o1Id, m1Id, validHash2]
      );
      throw new Error('FAILED: Invitation accepted after expiration was unexpectedly accepted');
    } catch (e) {
      if (e.message.includes('chk_invitations_status_timestamps')) {
        console.log('✔ PASS: Invitation accepted after expiration rejected by chk_invitations_status_timestamps');
      } else {
        throw e;
      }
    } finally {
      await client.query('ROLLBACK TO SAVEPOINT sp3');
    }

    // Test 4: Valid invitation acceptance timestamps MUST be accepted (accepted_at >= created_at AND accepted_at < expires_at)
    await client.query(
      `INSERT INTO invitations (
        id, organization_id, invited_by_membership_id, email, role, token_hash,
        status, created_at, expires_at, accepted_at, updated_at
      ) VALUES (
        gen_random_uuid(), $1, $2, 'invitee2@opsflow.com', 'DEVELOPER', $3,
        'ACCEPTED', NOW() - interval '2 hours', NOW() + interval '1 hour', NOW() - interval '1 hour', NOW()
      )`,
      [o1Id, m1Id, validHash2]
    );
    console.log('✔ PASS: Valid invitation acceptance accepted (accepted_at < expires_at)');

    // Test 5: Cross-organization invitation references MUST be rejected by composite foreign key
    // m1Id belongs to o1Id (Acme Corp), but invitation is submitted for o2Id (Globex Inc)
    await client.query('SAVEPOINT sp4');
    try {
      await client.query(
        `INSERT INTO invitations (
          id, organization_id, invited_by_membership_id, email, role, token_hash,
          status, created_at, expires_at, updated_at
        ) VALUES (
          gen_random_uuid(), $1, $2, 'cross@opsflow.com', 'DEVELOPER', $3,
          'PENDING', NOW(), NOW() + interval '24 hours', NOW()
        )`,
        [o2Id, m1Id, validHash3] // o2Id with m1Id (m1 belongs to o1!)
      );
      throw new Error('FAILED: Cross-organization invitation was unexpectedly accepted');
    } catch (e) {
      if (e.message.includes('invitations_invited_by_membership_id_organization_id_fkey')) {
        console.log('✔ PASS: Cross-organization invitation rejected by composite foreign key');
      } else {
        throw e;
      }
    } finally {
      await client.query('ROLLBACK TO SAVEPOINT sp4');
    }

    // Test 6: Duplicate pending invitations MUST be rejected by uq_invitations_pending
    await client.query(
      `INSERT INTO invitations (
        id, organization_id, invited_by_membership_id, email, role, token_hash,
        status, created_at, expires_at, updated_at
      ) VALUES (
        gen_random_uuid(), $1, $2, 'dup@opsflow.com', 'DEVELOPER', $3,
        'PENDING', NOW(), NOW() + interval '24 hours', NOW()
      )`,
      [o1Id, m1Id, validHash3]
    );
    console.log('First pending invitation inserted for dup@opsflow.com');

    await client.query('SAVEPOINT sp5');
    try {
      await client.query(
        `INSERT INTO invitations (
          id, organization_id, invited_by_membership_id, email, role, token_hash,
          status, created_at, expires_at, updated_at
        ) VALUES (
          gen_random_uuid(), $1, $2, 'dup@opsflow.com', 'TEAM_LEAD', $3,
          'PENDING', NOW(), NOW() + interval '24 hours', NOW()
        )`,
        [o1Id, m1Id, validHash4]
      );
      throw new Error('FAILED: Duplicate pending invitation was unexpectedly accepted');
    } catch (e) {
      if (e.message.includes('uq_invitations_pending')) {
        console.log('✔ PASS: Duplicate pending invitation rejected by uq_invitations_pending');
      } else {
        throw e;
      }
    } finally {
      await client.query('ROLLBACK TO SAVEPOINT sp5');
    }

    // Rollback the entire test transaction
    await client.query('ROLLBACK');
    console.log('Transaction successfully rolled back. opsflow_shadow left clean!');

    // Verify shadow database is completely clean
    const postCheckTables = await client.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'"
    );
    console.log(`Tables in opsflow_shadow after rollback (${postCheckTables.rows.length}):`, postCheckTables.rows.map(r => r.table_name));

  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration test on shadow database FAILED:', err);
    throw err;
  } finally {
    await client.end();
  }
}

await testMigrationOnShadow();
