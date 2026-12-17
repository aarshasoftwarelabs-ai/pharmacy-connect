import express, { Express, Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import zlib from 'zlib';
import routes from './routes';
import publicLegalPages from './routes/publicLegalPages';
import adminLicenseRoutes from './routes/adminLicenseRoutes';
import { errorHandler } from './middleware/errorHandler';
import { notFoundHandler } from './middleware/notFound';
import { checkDatabaseHealth } from './config/database';
import { env } from './config/env';
import rateLimit from 'express-rate-limit';

const app: Express = express();

// Trust first reverse-proxy hop (Render/Cloudflare) for accurate per-client rate limiting
app.set('trust proxy', 1);

// Security middleware
app.use(helmet());

// CORS Configuration
const allowedOrigins = env.CORS_ORIGINS === '*' ? '*' : (env.CORS_ORIGINS ? env.CORS_ORIGINS.split(',').map(o => o.trim()).filter(Boolean) : '*');

app.use(cors({
  origin: allowedOrigins,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// Rate Limiting
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 1000, // Generous ceiling for active POS terminals (with separate strictAuthLimiter on auth routes)
  message: { success: false, message: 'Too many requests, please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

app.use('/api', (req, res, next) => {
  if (req.path === '/health') return next();
  return apiLimiter(req, res, next);
});

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: false }));

// Lightweight built-in gzip compression for large JSON payloads (medicines, bills, purchases)
app.use((req: Request, res: Response, next: NextFunction) => {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (!acceptEncoding.includes('gzip')) {
    return next();
  }
  const origJson = res.json.bind(res);
  res.json = ((body: any): Response => {
    if (res.headersSent) return origJson(body);
    try {
      const jsonStr = JSON.stringify(body);
      if (Buffer.byteLength(jsonStr) < 1024) {
        return origJson(body);
      }
      const gz = zlib.gzipSync(jsonStr);
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.send(gz);
    } catch {
      return origJson(body);
    }
  }) as any;
  next();
});

// Root endpoint
app.get('/', (_req: Request, res: Response) => {
  res.json({
    success: true,
    message: 'PharmacyConnect API is running'
  });
});

// Health check endpoint
app.get('/health', async (_req: Request, res: Response) => {
  const dbStatus = await checkDatabaseHealth();
  
  if (dbStatus.healthy) {
    res.status(200).json({
      success: true,
      service: 'pharmacyconnect-api',
      status: 'healthy',
      database: 'connected'
    });
  } else {
    res.status(503).json({
      success: false,
      service: 'pharmacyconnect-api',
      status: 'degraded',
      database: 'disconnected',
      ...(env.NODE_ENV === 'development' ? { error: dbStatus.error } : {}),
    });
  }
});

// Public legal pages & admin license activation portal
app.use('/', publicLegalPages);
app.use('/', adminLicenseRoutes);

// API Routes
app.use('/api', routes);

// 404 Handler for undefined routes
app.use(notFoundHandler);

// Centralized Error Handler
app.use(errorHandler);

export default app;
