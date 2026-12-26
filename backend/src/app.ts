import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import morgan from 'morgan';
import { setupSwagger } from './config/swagger';
import { apiRoutes } from './routes';
import { errorHandler, notFound } from './middleware/errorHandler';
import { prisma } from './config/database';

const app = express();
app.disable('x-powered-by');
// Behind Render/Netlify/nginx proxies: needed for correct client IPs
// (rate limiting) — trust only the first proxy hop.
app.set('trust proxy', 1);
const PORT = process.env.PORT || 3000;

// Security middleware
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

// CORS
// Explicit allowlist from CORS_ORIGIN (comma-separated), plus any
// https://<app>.vercel.app deployment of the frontend, plus localhost for
// dev when CORS_ORIGIN is unset. The matched origin is reflected back
// (never '*' — that is invalid together with credentials: true).
// Disallowed origins raise 'Not allowed by CORS', which errorHandler turns
// into a clean JSON 403 (code CORS_ERROR) instead of a 500.
const allowedOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',')
      .map((o) => o.trim().replace(/\/+$/, ''))
      .filter(Boolean)
  : ['http://localhost:5173', 'http://localhost:3001'];

const VERCEL_ORIGIN_PATTERN = /^https:\/\/[a-z0-9-]+\.vercel\.app$/i;

app.use(
  cors({
    origin: (origin, callback) => {
      if (
        !origin ||
        allowedOrigins.includes(origin.replace(/\/+$/, '')) ||
        VERCEL_ORIGIN_PATTERN.test(origin)
      ) {
        callback(null, true);
      } else {
        callback(new Error('Not allowed by CORS'));
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key'],
  })
);

// Body parsing
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Compression
app.use(compression());

// Logging (skip in test environment)
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('combined'));
}

// Health check
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// API Routes
app.use('/api', apiRoutes);

// Swagger Docs (not in production)
if (process.env.NODE_ENV !== 'production') {
  setupSwagger(app);
}

// 404 handler
app.use(notFound);

// Global error handler
app.use(errorHandler);

// Start server only if not in test mode
if (process.env.NODE_ENV !== 'test') {
  // Self-healing schema for round-3 coupon columns/table on existing
  // databases that never ran `prisma db push`. Idempotent; failures are
  // logged, not fatal (the migration may already be applied).
  const ensureSchema = async (): Promise<void> => {
    const statements = [
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS coupon_code TEXT`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_amount DOUBLE PRECISION NOT NULL DEFAULT 0`,
      `CREATE TABLE IF NOT EXISTS coupons (
         id SERIAL PRIMARY KEY,
         user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
         code TEXT NOT NULL, type TEXT NOT NULL, value DOUBLE PRECISION NOT NULL,
         min_order_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
         usage_limit INTEGER, usage_count INTEGER NOT NULL DEFAULT 0,
         expires_at TIMESTAMPTZ, is_active BOOLEAN NOT NULL DEFAULT true,
         created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
         updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
         UNIQUE (user_id, code))`,
    ];
    for (const stmt of statements) await prisma.$executeRawUnsafe(stmt);
  };
  ensureSchema().catch((e: Error) =>
    console.error('ensureSchema failed:', e.message)
  );
  app.listen(PORT, () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
    console.log(`📚 API Docs: http://localhost:${PORT}/api-docs`);
  });
}

export default app;
