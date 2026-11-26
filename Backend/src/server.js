import app from './app.js';
import { env } from './config/env.js';

const PORT = env.PORT || 5000;

const server = app.listen(PORT, () => {
  console.log(`===============================================`);
  console.log(` OpsFlow Backend API running on port ${PORT}`);
  console.log(` Environment : ${env.NODE_ENV}`);
  console.log(` Health check: http://localhost:${PORT}/api/health`);
  console.log(` CORS origin : ${env.FRONTEND_URL}`);
  console.log(`===============================================`);
});

/**
 * Handles graceful server shutdown on system termination signals.
 */
const gracefulShutdown = (signal) => {
  console.log(`\n[Server] Received ${signal}. Initiating graceful shutdown...`);
  server.close((err) => {
    if (err) {
      console.error('[Server] Error during graceful shutdown:', err);
      process.exit(1);
    }
    console.log('[Server] HTTP connections closed. Clean shutdown complete.');
    process.exit(0);
  });

  // Force exit if connections do not drain within 10 seconds
  setTimeout(() => {
    console.error('[Server] Forced termination: open connections timed out after 10s.');
    process.exit(1);
  }, 10000).unref();
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

export default server;
