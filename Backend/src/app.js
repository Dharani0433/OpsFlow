import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { env } from './config/env.js';
import healthRoutes from './routes/health.routes.js';
import { notFoundHandler } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';

const app = express();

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
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  })
);

// 3. JSON body parser with strict size limit
app.use(express.json({ limit: '100kb' }));

// 4. URL-encoded body parser
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

// 5. API Routes
app.use('/api', healthRoutes);

// 6. 404 Catch-All Handler
app.use(notFoundHandler);

// 7. Centralized Error Handler
app.use(errorHandler);

export default app;
