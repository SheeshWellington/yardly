import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import path from 'path';
import salesRoute from './routes/sales.route';
import authRoute from './routes/auth.route';
import userRoute, { publicRouter as userPublicRouter } from './routes/user.route';
import { errorMiddleware } from './middleware/error.middleware';
import { config } from './config';
import { suggestPlaces } from './services/geocoding.service';
import './db'; // initialise DB on startup

export function createApp() {
  const app = express();

  // Trust Cloudflare / reverse-proxy X-Forwarded-For so express-rate-limit works correctly
  app.set('trust proxy', 1);

  // ── Security headers ────────────────────────────────────────────────────────
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", 'blob:'],   // Angular needs inline scripts; blob: for MapLibre workers
        workerSrc: ["'self'", 'blob:'],                      // MapLibre GL web workers
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],      // allow all HTTPS images (sale thumbnails vary by source)
        connectSrc: [
          "'self'",
          'https://tiles.openfreemap.org',
          'https://nominatim.openstreetmap.org',
          'https://basemaps.cartocdn.com',
          'https://router.project-osrm.org',
          'https://api.open-meteo.com',
        ],
        frameSrc: ["'none'"],
        objectSrc: ["'none'"],
        upgradeInsecureRequests: process.env.HTTPS_ENABLED === 'true' ? [] : null,
      },
    },
    hsts: process.env.HTTPS_ENABLED === 'true'
      ? { maxAge: 31536000, includeSubDomains: true }
      : false,
  }));

  // ── CORS ─────────────────────────────────────────────────────────────────────
  const TUNNEL_RE = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/;
  app.use(cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true); // same-origin or non-browser
      const dev = config.nodeEnv !== 'production' && origin === 'http://localhost:4200';
      const prod = config.nodeEnv === 'production' &&
        (origin === config.allowedOrigin || TUNNEL_RE.test(origin));
      if (dev || prod) callback(null, true);
      else callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
  }));

  app.use(cookieParser());
  app.use(express.json({ limit: '16kb' }));

  // ── Rate limiting ────────────────────────────────────────────────────────────
  app.use('/api/sales', rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests, please slow down.' },
  }));

  app.use('/api/geocode', rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests, please slow down.' },
  }));

  // ── Routes ────────────────────────────────────────────────────────────────────
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  app.get('/api/geocode/suggest', async (req, res) => {
    const q = (req.query['q'] as string || '').trim();
    const suggestions = await suggestPlaces(q);
    res.json(suggestions);
  });

  app.use('/api/auth', authRoute);
  app.use('/api', userPublicRouter);
  app.use('/api/user', userRoute);
  app.use('/api/sales', salesRoute);

  // ── Angular static build ──────────────────────────────────────────────────────
  const frontendDist = path.join(__dirname, '../../frontend');
  app.use(express.static(frontendDist));
  app.get('*', (req, res) => {
    if (!req.path.startsWith('/api')) {
      res.sendFile(path.join(frontendDist, 'index.html'));
    }
  });

  app.use(errorMiddleware);

  return app;
}
