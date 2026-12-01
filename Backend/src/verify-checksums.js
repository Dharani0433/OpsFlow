import crypto from 'crypto';
import fs from 'fs';
import pg from 'pg';
import dotenv from 'dotenv';

console.log('=== OPSFLOW READ-ONLY MIGRATION CHECKSUM VERIFICATION ===\n');

// 1. File Checksum
const fileBuf = fs.readFileSync('prisma/migrations/20261126183856_init_auth/migration.sql');
const fileHash = crypto.createHash('sha256').update(fileBuf).digest('hex');
console.log('1. Migration File Checksum:');
console.log('   Path: Backend/prisma/migrations/20261126183856_init_auth/migration.sql');
console.log('   SHA-256:', fileHash, '\n');

// Load environment connection strings
const devParsed = dotenv.parse(fs.readFileSync('.env', 'utf8'));
const testParsed = dotenv.parse(fs.readFileSync('.env.test', 'utf8'));

const tables = ['users', 'organizations', 'memberships', 'sessions', 'auth_tokens', 'invitations'];

async function verifyDatabase(url, dbName) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const migRes = await client.query('SELECT migration_name, checksum, finished_at, applied_steps_count FROM _prisma_migrations;');
    console.log(`2. Stored Checksum in ${dbName}:`);
    console.log('   Migration Name:', migRes.rows[0].migration_name);
    console.log('   Stored SHA-256:', migRes.rows[0].checksum);
    console.log('   Finished At:   ', migRes.rows[0].finished_at.toISOString());
    console.log('   Checksum Match:', migRes.rows[0].checksum === fileHash ? '✓ IDENTICAL (MATCH)' : '✗ MISMATCH');

    const counts = {};
    for (const t of tables) {
      const res = await client.query(`SELECT count(*)::int as count FROM "${t}";`);
      counts[t] = res.rows[0].count;
    }
    console.log(`   Table row counts in ${dbName}:`, JSON.stringify(counts), '\n');
  } finally {
    await client.end();
  }
}

await verifyDatabase(devParsed.DATABASE_URL, 'opsflow_dev');
await verifyDatabase(testParsed.DATABASE_URL, 'opsflow_test');
