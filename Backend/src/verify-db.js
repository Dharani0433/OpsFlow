import dotenv from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

dotenv.config();

const connectionString = process.env.DATABASE_URL;

if (!connectionString || connectionString.includes('PASSWORD')) {
  console.log('DATABASE_URL is set to placeholder or password is not configured.');
  console.log('Please configure the actual password for user opsflow_app in Backend/.env.');
  process.exit(1);
}

const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

async function verifyConnection() {
  try {
    console.log('Attempting non-destructive database connection test via Prisma Client with PrismaPg adapter...');
    const result = await prisma.$queryRaw`SELECT 1 as connected, current_database() as db, current_user as "user", version() as pg_version;`;
    console.log('Database connectivity verified successfully!');
    console.log(`- Database : ${result[0].db}`);
    console.log(`- User     : ${result[0].user}`);
    console.log(`- Version  : ${result[0].pg_version.split(' on ')[0]}`);
  } catch (error) {
    console.error('Database connection test failed:');
    console.error(`- Error Code   : ${error.code || 'UNKNOWN'}`);
    console.error(`- Error Message: ${error.message.split('\n')[0]}`);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

verifyConnection();
