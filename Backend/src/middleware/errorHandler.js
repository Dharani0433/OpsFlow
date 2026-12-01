import { env } from '../config/env.js';
import { sanitizeDatabaseErrorMessage } from '../config/database.js';

/**
 * Centralized Express error-handling middleware.
 * - Handles malformed JSON payloads gracefully (400 Bad Request)
 * - Sanitizes database errors to prevent leaking database names, queries, credentials, or parameters
 * - Conceals stack traces in production environments
 * - Returns structured, consistent JSON error responses
 */
export const errorHandler = (err, req, res, _next) => {
  // 1. Handle JSON parse errors from express.json()
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      success: false,
      message: 'Malformed JSON payload in request body',
    });
  }

  const isProduction = env.NODE_ENV === 'production';
  let statusCode = err.statusCode || err.status || 500;
  let message = sanitizeDatabaseErrorMessage(err.message || 'Internal Server Error');

  // 2. Classify and sanitize database and Prisma error representations
  if (err.name?.startsWith('PrismaClient') || err.code?.startsWith('P')) {
    if (err.name === 'PrismaClientInitializationError') {
      statusCode = 503;
      message = 'Database service unavailable';
    } else if (err.code === 'P2002') {
      statusCode = 409;
      message = 'A resource with this identifier already exists';
    } else if (err.code === 'P2025') {
      statusCode = 404;
      message = 'Requested resource not found';
    } else if (isProduction) {
      statusCode = 500;
      message = 'A database error occurred';
    }
  }

  const response = {
    success: false,
    message,
  };

  if (!isProduction && err.stack) {
    // Sanitize stack trace before output in non-production
    response.stack = sanitizeDatabaseErrorMessage(err.stack);
  }

  // Log sanitized error on server in non-test environments
  if (env.NODE_ENV !== 'test') {
    console.error(`[Error] ${req.method} ${req.originalUrl}:`, sanitizeDatabaseErrorMessage(err));
  }

  res.status(statusCode).json(response);
};
