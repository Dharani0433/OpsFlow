import pg from 'pg';
import dotenv from 'dotenv';
dotenv.config();

const { Client } = pg;

async function verifyPostMigration() {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();

  console.log('--- POST-MIGRATION METADATA VERIFICATION ---');

  // 1. Check Tables
  const tablesRes = await client.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name"
  );
  const tables = tablesRes.rows.map(r => r.table_name);
  console.log('Tables in opsflow_dev (' + tables.length + '):', tables);

  // 2. Check _prisma_migrations record
  const migRes = await client.query('SELECT id, migration_name, finished_at, rolled_back_at, applied_steps_count FROM _prisma_migrations');
  console.log('Migration Records in _prisma_migrations (' + migRes.rows.length + '):', migRes.rows);

  // 3. Check Row Counts (must be 0 for all application tables)
  const appTables = ['users', 'organizations', 'memberships', 'sessions', 'auth_tokens', 'invitations'];
  const counts = {};
  for (const t of appTables) {
    const c = await client.query(`SELECT count(*)::int as count FROM "${t}"`);
    counts[t] = c.rows[0].count;
  }
  console.log('Row Counts (must all be 0):', counts);

  // 4. Check Enums
  const enumRes = await client.query(`
    SELECT t.typname as enum_name, array_agg(e.enumlabel ORDER BY e.enumsortorder) as values
    FROM pg_type t
    JOIN pg_enum e ON t.oid = e.enumtypid
    GROUP BY t.typname
    ORDER BY t.typname;
  `);
  console.log('Enum Types (' + enumRes.rows.length + '):', enumRes.rows);

  // 5. Check Primary Keys
  const pkRes = await client.query(`
    SELECT tc.table_name, c.column_name, tc.constraint_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.constraint_column_usage c ON tc.constraint_name = c.constraint_name
    WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema = 'public'
    ORDER BY tc.table_name;
  `);
  console.log('Primary Keys (' + pkRes.rows.length + '):', pkRes.rows);

  // 6. Check Foreign Keys and Referential Actions
  const fkRes = await client.query(`
    SELECT
      tc.constraint_name,
      tc.table_name as source_table,
      kcu.column_name as source_column,
      ccu.table_name as target_table,
      ccu.column_name as target_column,
      rc.delete_rule,
      rc.update_rule
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name
    JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name
    JOIN information_schema.referential_constraints rc ON tc.constraint_name = rc.constraint_name
    WHERE tc.constraint_type = 'FOREIGN KEY'
    ORDER BY tc.table_name, tc.constraint_name;
  `);
  console.log('Foreign Keys (' + fkRes.rows.length + '):', fkRes.rows);

  // 7. Check Indexes
  const idxRes = await client.query(`
    SELECT tablename, indexname, indexdef
    FROM pg_indexes
    WHERE schemaname = 'public' AND tablename != '_prisma_migrations'
    ORDER BY tablename, indexname;
  `);
  console.log('Explicit Indexes (' + idxRes.rows.length + '):', idxRes.rows.map(r => `${r.tablename}.${r.indexname}`));

  // 8. Check Custom CHECK Constraints
  const chkRes = await client.query(`
    SELECT tc.table_name, tc.constraint_name, cc.check_clause
    FROM information_schema.table_constraints tc
    JOIN information_schema.check_constraints cc ON tc.constraint_name = cc.constraint_name
    WHERE tc.table_schema = 'public' AND tc.constraint_type = 'CHECK'
    ORDER BY tc.table_name, tc.constraint_name;
  `);
  console.log('CHECK Constraints (' + chkRes.rows.length + '):', chkRes.rows.map(r => `${r.table_name}.${r.constraint_name}`));

  await client.end();
}

await verifyPostMigration();
