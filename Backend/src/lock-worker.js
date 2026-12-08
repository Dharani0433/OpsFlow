import {
  acquireExclusiveTestLock,
  releaseExclusiveTestLock,
} from '../tests/integration/helpers/testDatabase.js';
import { loadTestEnv } from './config/testDbGuards.js';

loadTestEnv();
const role = process.env.WORKER_ROLE || 'UNKNOWN';
const testUrl = process.env.DATABASE_URL;

console.log(`[${role}] Starting worker (PID: ${process.pid})...`);

async function run() {
  try {
    console.log(`[${role}] Attempting to acquire exclusive advisory lock...`);
    await acquireExclusiveTestLock(testUrl);
    console.log(`[${role}] Lock acquired successfully.`);

    if (process.send) {
      process.send({ status: 'LOCKED', pid: process.pid, role });
    }

    if (role === 'PROCESS_A') {
      // Process A waits for coordinator signal to release
      await new Promise((resolve) => {
        process.on('message', async (msg) => {
          if (msg && msg.action === 'RELEASE') {
            console.log(`[${role}] Received RELEASE signal from coordinator.`);
            await releaseExclusiveTestLock();
            console.log(`[${role}] Advisory lock released successfully.`);
            resolve();
          }
        });
      });
      process.exit(0);
    } else if (role === 'PROCESS_C') {
      // Process C acquires, verifies, and immediately releases
      console.log(`[${role}] Process C successfully verified lock acquisition.`);
      await releaseExclusiveTestLock();
      console.log(`[${role}] Advisory lock released successfully.`);
      process.exit(0);
    }
  } catch (err) {
    console.error(`[${role}] Aborted: ${err.message}`);
    process.exit(1);
  }
}

run();
