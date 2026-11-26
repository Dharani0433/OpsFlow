import { env } from '../config/env.js';

/**
 * Centralized Express error-handling middleware.
 * - Handles malformed JSON payloads gracefully (400 Bad Request)
 * - Conceals stack traces in production environments
 * - Returns structured, consistent JSON error responses
 */
export const errorHandler = (err, req, res, _next) => {
  // Handle JSON parse errors from express.json()
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      success: false,
      message: 'Malformed JSON payload in request body',
    });
  }

  const statusCode = err.statusCode || err.status || 500;
  const isProduction = env.NODE_ENV === 'production';

  const response = {
    success: false,
    message: err.message || 'Internal Server Error',
  };

  if (!isProduction && err.stack) {
    response.stack = err.stack;
  }

  // Log error on server in non-test environments
  if (env.NODE_ENV !== 'test') {
    console.error(`[Error] ${req.method} ${req.originalUrl}:`, err);
  }

  res.status(statusCode).json(response);
};
