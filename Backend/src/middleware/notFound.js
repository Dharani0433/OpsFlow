/**
 * Catch-all 404 handler for unknown routes.
 * Ensures all non-existent API endpoints return consistent JSON responses.
 */
export const notFoundHandler = (req, res, _next) => {
  res.status(404).json({
    success: false,
    message: `Resource not found: ${req.method} ${req.originalUrl}`,
  });
};
