import pg from 'pg';
import dotenv from 'dotenv';
dotenv.config();

const { Client } = pg;

async function check(url, name) {
  const client = new Client({ connectionString: url });
  await client.connect();
  const res = await client.query('SELECT current_database(), current_user, version()');
  const db = res.rows[0];
  console.log(`${name} Connected:`);
  console.log(`  Database : ${db.current_database}`);
  console.log(`  User     : ${db.current_user}`);
  console.log(`  Version  : ${db.version.split(',')[0]}`);

  const tables = await client.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'"
  );
  console.log(`  Tables in ${name} (${tables.rows.length}):`, tables.rows.map(r => r.table_name));

  const migs = await client.query("SELECT to_regclass('public._prisma_migrations') as exists");
  console.log(`  _prisma_migrations exists in ${name}:`, Boolean(migs.rows[0].exists));

  await client.end();
}

console.log('--- Verifying Database Connectivity & Status ---');
await check(process.env.DATABASE_URL, 'opsflow_dev');
await check(process.env.SHADOW_DATABASE_URL, 'opsflow_shadow');
console.log('--- Verification Complete ---');
