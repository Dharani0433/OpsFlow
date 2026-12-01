import { Router } from 'express';
import { checkDatabaseReadiness } from '../config/database.js';

const router = Router();

/**
 * Health check endpoint.
 * Verifies application availability.
 * Returns HTTP 200 with uptime timestamp.
 * Note: Does not depend on PostgreSQL availability (liveness probe).
 */
router.get('/health', (_req, res) => {
  res.status(200).json({
    success: true,
    message: 'OpsFlow API is running',
    timestamp: new Date().toISOString(),
  });
});

/**
 * Readiness check endpoint.
 * Verifies application and database readiness to receive traffic (readiness probe).
 * Returns HTTP 200 when database is connected and ready.
 * Returns HTTP 503 when database is unreachable or application is shutting down.
 * Sanitized: exposes no internal database names, credentials, or error details.
 */
router.get('/ready', async (_req, res) => {
  const isReady = await checkDatabaseReadiness();

  if (isReady) {
    return res.status(200).json({
      success: true,
      status: 'ready',
      database: 'connected',
    });
  }

  return res.status(503).json({
    success: false,
    status: 'not_ready',
    database: 'unavailable',
  });
});

export default router;
