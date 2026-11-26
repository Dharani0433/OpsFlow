import { Router } from 'express';

const router = Router();

/**
 * Health check endpoint.
 * Verifies application availability.
 * Returns HTTP 200 with uptime timestamp.
 * Note: Database connection verification is deferred to Phase 2.4, Milestone B3.
 */
router.get('/health', (_req, res) => {
  res.status(200).json({
    success: true,
    message: 'OpsFlow API is running',
    timestamp: new Date().toISOString(),
  });
});

export default router;
