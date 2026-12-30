import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import path from 'path';
import fs from 'fs';
import { env, isR2Configured } from './config/env';
import { errorHandler } from './middleware/errorHandler';
import { bootstrapProduction } from './bootstrap';
import { ensureSsc2027QbankSeededOnStartup } from './services/qbankImporter';
import authRoutes from './routes/auth';
import courseRoutes, { warmPublicMediaEdgeCache } from './routes/courses';
import couponRoutes from './routes/coupons';
import examRoutes from './routes/exams';
import videoRoutes, { handleEncryptedVideoTelemetry } from './routes/video';
import { antiBotStreamGuard, issueHtmlBootToken } from './lib/bsaSecurity';
import studentRoutes from './routes/student';
import walletRoutes from './routes/wallet';
import adminRoutes from './routes/admin';
import autoUploadRoutes from './routes/autoUpload';
import paymentWebhookRoutes from './routes/paymentWebhook';
import appRoutes, {
  enforceAndroidMinVersion,
  getAndroidReleaseConfig,
  warmActiveApkEdgeCache,
} from './routes/app';
import { enforceAndroidNativeIntegrity } from './lib/hardwareTrialGuard';
import {
  enforceHiddenApiSurface,
  opaqueApiTunnelUnwrapper,
} from './lib/opaqueApiGateway';
import { warmBackgroundCoursePdfStartup } from './lib/secureDocService';

const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(
  helmet({
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    crossOriginResourcePolicy: { policy: 'same-site' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    frameguard: { action: 'sameorigin' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://accounts.google.com'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://accounts.google.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        mediaSrc: ["'self'", 'blob:', 'https:'],
        connectSrc: ["'self'", 'https:', 'http://localhost:*', 'capacitor://localhost'],
        frameSrc: ["'self'", 'https://accounts.google.com'],
        workerSrc: ["'self'", 'blob:'],
        frameAncestors: ["'self'"],
        objectSrc: ["'none'"],
      },
    },
  })
);

const extraOrigins = (process.env.ALLOWED_CUSTOM_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const allowedOrigins = new Set([
  env.clientUrl,
  'https://krishnodiaraisaobayedhighschool.site',
  'https://www.krishnodiaraisaobayedhighschool.site',
  'https://learnix.krishnodiaraisaobayedhighschool.site',
  'https://cdn.krishnodiaraisaobayedhighschool.site',
  'https://learnix-platform.onrender.com',
  'https://localhost',
  'capacitor://localhost',
  'http://localhost',
  'http://localhost:5173',
  'http://localhost:4173',
  ...extraOrigins,
]);

app.use(
  cors({
    origin: (origin, callback) => {
      if (origin && /^[a-z-]+-extension:\/\//i.test(origin)) {
        return callback(new Error('Browser extension origins are strictly prohibited'));
      }
      if (!origin || allowedOrigins.has(origin) || origin.endsWith('.onrender.com')) {
        return callback(null, true);
      }
      return callback(new Error('Origin not allowed by Learnix security policy'));
    },
    credentials: true,
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Learnix-Client',
      'X-Learnix-Ts',
      'X-Learnix-Nonce',
      'X-Learnix-Proof',
      'X-Learnix-Sw-Sig',
      'X-Learnix-DPoP',
      'X-Learnix-App-Version',
      'X-Learnix-Native-State',
      'X-Learnix-Native-Sig',
      'X-Learnix-Drm',
      'X-Learnix-Seg-Drm',
      'X-Learnix-Upload-Secret',
      'X-Learnix-Payment-Secret',
      'X-Learnix-Signature',
      'X-Learnix-Timestamp',
      'X-Api-Key',
    ],
    exposedHeaders: [
      'Accept-Ranges',
      'Content-Length',
      'Content-Range',
      'X-Server-Time',
      'Date',
      'ETag',
      'X-Learnix-Edge-Rev',
      'X-Learnix-Origin-Cache',
      'X-Learnix-Edge-Cache',
      'X-Learnix-Apk-Sha256',
    ],
  })
);

// Enable gzip compression for JS/CSS/JSON responses (skip already-compressed media streams)
app.use(
  compression({
    threshold: 1024,
    level: 6,
    filter: (req, res) => {
      if (
        req.path.startsWith('/api/_lx/') ||
        req.path.startsWith('/api/courses/media') ||
        req.path.startsWith('/api/courses/secure-doc/chunk/') ||
        req.path.startsWith('/api/courses/secure-doc/page/') ||
        req.path.startsWith('/api/app/download') ||
        req.path.startsWith('/api/video/bsa/c/') ||
        req.path.startsWith('/api/courses/telemetry') ||
        req.path.endsWith('/secure-doc')
      ) {
        return false;
      }
      return compression.filter(req, res);
    },
  })
);

// Attach authoritative server clock header on every API response AND sandbox direct document navigation
// on JSON API endpoints so extension helper tabs (`chrome.tabs.create({ url: origin + '/api/health' })`)
// land in an opaque `"null"` sandboxed origin with zero access to IndexedDB, ServiceWorker, or cookies.
app.use('/api', (req, res, next) => {
  res.setHeader('X-Server-Time', String(Date.now()));
  if (!req.path.startsWith('/courses/media') && !req.path.startsWith('/app/download')) {
    res.setHeader(
      'Content-Security-Policy',
      "sandbox; default-src 'none'; frame-ancestors 'none'"
    );
    res.setHeader('X-Frame-Options', 'DENY');
  }
  next();
});

app.use(morgan(env.nodeEnv === 'production' ? 'combined' : 'dev'));
app.use(cookieParser());
app.use(
  '/api/_lx',
  express.text({
    type: ['text/plain', 'application/octet-stream', 'application/*'],
    limit: '5mb',
  })
);
app.use(express.json({ limit: '5mb' }));
app.use(opaqueApiTunnelUnwrapper);
app.use('/api', enforceHiddenApiSurface);

const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1200,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) =>
    req.path.startsWith('/courses/media') ||
    req.path.startsWith('/courses/secure-doc/page/') ||
    req.path.startsWith('/courses/secure-doc/chunk/') ||
    req.path.startsWith('/app/download') ||
    req.path.startsWith('/app/version'),
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again later.' },
});

const autoUploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1500,
  standardHeaders: true,
  legacyHeaders: false,
});

const paymentWebhookLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 900,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many payment webhook requests. Slow down.' },
});

const telemetryLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 240,
  standardHeaders: false,
  legacyHeaders: false,
});

app.post(
  '/api/courses/telemetry',
  telemetryLimiter,
  antiBotStreamGuard,
  express.raw({ type: 'application/octet-stream', limit: '64kb' }),
  handleEncryptedVideoTelemetry
);

app.use('/api/auto-upload', autoUploadLimiter, autoUploadRoutes);
app.use('/api/payment-webhook', paymentWebhookLimiter, paymentWebhookRoutes);
app.use('/api', globalLimiter);
app.use('/api', (req, res, next) => {
  if (req.path.startsWith('/courses/media')) return next();
  return enforceAndroidMinVersion(req, res, next);
});
app.use('/api', (req, res, next) => {
  if (req.path.startsWith('/courses/media')) return next();
  return enforceAndroidNativeIntegrity(req, res, next);
});
app.use('/api/app', appRoutes);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/auth/google', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);

app.get('/api/health', async (_req, res) => {
  let version = '1.0.53';
  let versionCode = 54;
  try {
    const rel = await getAndroidReleaseConfig();
    version = rel.latestVersionName;
    versionCode = rel.latestVersionCode;
  } catch {
    // fallback defaults
  }
  res.json({
    status: 'ok',
    version,
    versionCode,
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/courses', courseRoutes);
app.use('/api/coupons', couponRoutes);
app.use('/api/exams', examRoutes);
app.use('/api/video', videoRoutes);
app.use('/api/student', studentRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/admin', adminRoutes);

// Block any external / direct request to virtual Service Worker media paths
app.all('/__lx_v__/*', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(403).json({
    code: 'DIRECT_STREAM_CAPTURE_BLOCKED',
    error: 'Direct video URL access and external downloading are permanently disabled.',
  });
});

// Redirect any legacy /downloads/*.apk links to the real R2-backed APK download endpoint
app.get('/downloads/:file', (req, res, next) => {
  if (String(req.params.file || '').toLowerCase().endsWith('.apk')) {
    return res.redirect(302, '/api/app/download');
  }
  return next();
});

// Serve the compiled Admin Web Panel / SPA in production with aggressive immutable asset caching
const frontendDist = path.resolve(__dirname, '../../frontend/dist');
if (fs.existsSync(frontendDist)) {
  const indexHtmlPath = path.join(frontendDist, 'index.html');
  const rawIndexTemplate = fs.existsSync(indexHtmlPath)
    ? fs.readFileSync(indexHtmlPath, 'utf8')
    : '';

  const sendBootSealedIndexHtml = (req: express.Request, res: express.Response) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('CDN-Cache-Control', 'no-store');
    res.setHeader('Cloudflare-CDN-Cache-Control', 'no-store');

    if (!rawIndexTemplate) {
      return res.sendFile(indexHtmlPath);
    }
    const bootToken = issueHtmlBootToken(req);
    const bootMeta = `<meta name="lx-boot" content="${bootToken}" />`;
    const sealedHtml = rawIndexTemplate.replace('<head>', `<head>\n    ${bootMeta}`);
    return res.status(200).send(sealedHtml);
  };

  const assetsDir = path.join(frontendDist, 'assets');
  if (fs.existsSync(assetsDir)) {
    app.use(
      '/assets',
      express.static(assetsDir, {
        maxAge: '365d',
        immutable: true,
        etag: true,
        setHeaders: (res, filePath) => {
          if (filePath.toLowerCase().endsWith('.mjs')) {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          }
        },
      })
    );
  }
  app.get(
    [
      '/shield-boot.js',
      '/app-runtime-init.js',
      '/ui-frame-worker.js',
      '/assets-manifest-sw.js',
      '/sw-ui-cache.js',
      '/lx-stream-sw.js',
    ],
    (req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      if (
        req.path === '/assets-manifest-sw.js' ||
        req.path === '/sw-ui-cache.js' ||
        req.path === '/lx-stream-sw.js'
      ) {
        res.setHeader('Service-Worker-Allowed', '/');
      }
      res.sendFile(path.join(frontendDist, path.basename(req.path)));
    }
  );
  app.get(['/', '/index.html'], (req, res) => {
    return sendBootSealedIndexHtml(req, res);
  });
  app.use(
    express.static(frontendDist, {
      maxAge: '7d',
      index: false,
      etag: true,
      setHeaders: (res, filePath) => {
        const lower = filePath.toLowerCase();
        if (lower.endsWith('.html')) {
          res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate');
        } else if (
          lower.endsWith('.png') ||
          lower.endsWith('.jpg') ||
          lower.endsWith('.webp') ||
          lower.endsWith('.svg') ||
          lower.endsWith('.ico')
        ) {
          res.setHeader(
            'Cache-Control',
            'public, max-age=604800, s-maxage=2592000, stale-while-revalidate=86400'
          );
          res.setHeader(
            'CDN-Cache-Control',
            'public, max-age=2592000, stale-while-revalidate=86400'
          );
          // Prevent static image URLs (e.g. /favicon-v27.png) from being used as same-origin extension helper tabs
          res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
        }
      },
    })
  );
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.toLowerCase().endsWith('.apk')) return next();
    return sendBootSealedIndexHtml(req, res);
  });
}

// Uniform silent 404 on unknown /api/* routes (zero Express default HTML route-reflection leakage)
app.use('/api', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(404).json({ error: 'Not found' });
});

app.use(errorHandler);

async function start() {
  try {
    await bootstrapProduction();
  } catch (err) {
    console.error('[Learnix API] Bootstrap warning:', err);
  }
  const httpServer = app.listen(env.port, () => {
    console.log(`[Learnix API] Running on port ${env.port}`);
    console.log(`[Learnix API] Storage Mode: ${isR2Configured ? 'Cloudflare R2 (Private)' : 'Local Fallback'}`);
    void ensureSsc2027QbankSeededOnStartup();
    void warmPublicMediaEdgeCache();
    void warmActiveApkEdgeCache();
    warmBackgroundCoursePdfStartup();
  });
  httpServer.requestTimeout = 0;
  httpServer.headersTimeout = 120_000;
  httpServer.keepAliveTimeout = 65_000;
}

start();
