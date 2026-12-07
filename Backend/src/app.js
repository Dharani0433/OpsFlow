import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { env } from './config/env.js';
import healthRoutes from './routes/health.routes.js';
import authRoutes from './routes/auth.routes.js';
import { createBusinessRouter } from './routes/business.routes.js';
import { notFoundHandler } from './middleware/notFound.js';
import { createScopedBodyParser, errorHandler } from './middleware/errorHandler.js';
import {
  createRegistrationRateLimiter,
  createVerifyEmailRateLimiter,
  createResendVerificationRateLimiter,
  createLoginRateLimiter,
  createLogoutRateLimiter,
} from './middleware/rateLimiter.js';
import { requireJsonContentType } from './middleware/validateRequest.js';

/**
 * Express application factory.
 * Supports optional router and registration rate limiter injection for isolated tests
 * while preserving canonical defaults (`trust proxy` disabled, 100 KB parsers, and
 * `REGISTRATION_RATE_LIMIT` on POST /api/auth/register).
 *
 * Execution order for POST /api/auth/register:
 * 1. Helmet security headers and CORS
 * 2. Registration rate limiter (before body parsing, hashing, or DB work)
 * 3. Registration JSON content-type enforcement (before body parsing)
 * 4. Scoped JSON and URL-encoded body parsers (100 KB limit)
 * 5. Auth router -> validateRequest -> registerController -> registerOrganization -> PostgreSQL
 *
 * @param {Object} [options]
 * @param {import('express').Router} [options.authRouter]
 * @param {import('express').RequestHandler} [options.registrationRateLimiter]
 * @returns {import('express').Express}
 */
export function createApp(options = {}) {
  const app = express();

  // Keep proxy trust explicitly disabled for current local deployment
  app.set('trust proxy', false);

  const registrationRateLimiter =
    options.registrationRateLimiter || createRegistrationRateLimiter();
  const verifyEmailRateLimiter =
    options.verifyEmailRateLimiter || createVerifyEmailRateLimiter();
  const resendVerificationRateLimiter =
    options.resendVerificationRateLimiter || createResendVerificationRateLimiter();
  const loginRateLimiter = options.loginRateLimiter || createLoginRateLimiter();
  const logoutRateLimiter = options.logoutRateLimiter || createLogoutRateLimiter();

  app.locals.registrationRateLimiter = registrationRateLimiter;
  app.locals.verifyEmailRateLimiter = verifyEmailRateLimiter;
  app.locals.resendVerificationRateLimiter = resendVerificationRateLimiter;
  app.locals.loginRateLimiter = loginRateLimiter;
  app.locals.logoutRateLimiter = logoutRateLimiter;
  app.locals.shutdownRateLimiters = () => {
    registrationRateLimiter?.shutdown?.();
    verifyEmailRateLimiter?.shutdown?.();
    resendVerificationRateLimiter?.shutdown?.();
    loginRateLimiter?.shutdown?.();
    logoutRateLimiter?.shutdown?.();
  };

  // 1. Helmet security headers
  app.use(helmet());

  // 2. Explicit CORS origin configuration
  // Allows only configured frontend origin and avoids wildcard '*' with credentials
  const allowedOrigins = [env.FRONTEND_URL];

  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow requests with no origin (e.g. server-to-server, curl, Postman)
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Requested-With',
        'X-CSRF-Token',
        'X-Organization-Id',
      ],
    })
  );

  // 3. Auth pre-parser guards (rate limit -> JSON content-type)
  // Matches the exact route variants accepted by authRouter
  app.post('/api/auth/register', registrationRateLimiter, requireJsonContentType());
  app.post('/api/auth/verify-email', verifyEmailRateLimiter, requireJsonContentType());
  app.post('/api/auth/resend-verification', resendVerificationRateLimiter, requireJsonContentType());
  app.post('/api/auth/login', loginRateLimiter, requireJsonContentType());
  app.post('/api/auth/logout', logoutRateLimiter);

  // 4. Scoped JSON body parser with strict 100kb size limit
  app.use(createScopedBodyParser(express.json({ limit: '100kb' }), 'json'));

  // 5. Scoped URL-encoded body parser with strict 100kb size limit (preserved for unrelated routes)
  app.use(
    createScopedBodyParser(express.urlencoded({ extended: true, limit: '100kb' }), 'urlencoded')
  );

  // 6. API Routes
  app.use('/api', healthRoutes);
  app.use('/api/auth', options.authRouter || authRoutes);
  app.use(
    '/api',
    options.businessRouter ||
      createBusinessRouter({
        getAuthenticatedSessionFn: options.getAuthenticatedSessionFn,
        resolveMembershipFn: options.resolveMembershipFn,
        csrfProtectionMiddleware: options.csrfProtectionMiddleware,
      })
  );

  // 7. 404 Catch-All Handler
  app.use(notFoundHandler);

  // 8. Centralized Error Handler
  app.use(errorHandler);

  return app;
}

const app = createApp();

export default app;