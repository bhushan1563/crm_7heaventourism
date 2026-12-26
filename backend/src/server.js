import express from 'express';
import http from 'http';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import morgan from 'morgan';
import dns from 'dns';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { config, validateConfig } from './config/env.js';
import { connectDB, disconnectDB, isDbConnected } from './config/db.js';
import { seedDatabase } from './utils/seedData.js';
import { apiLimiter, mediaServeLimiter } from './middleware/rateLimit.js';
import { apiNotFound, errorHandler } from './middleware/errorHandler.js';

import authRoutes from './routes/authRoutes.js';
import guestRoutes from './routes/guestRoutes.js';
import supplierRoutes from './routes/supplierRoutes.js';
import userRoutes from './routes/userRoutes.js';
import rightsRoutes from './routes/rightsRoutes.js';
import scannerRoutes from './routes/scannerRoutes.js';
import quotationRoutes from './routes/quotationRoutes.js';
import mediaRoutes from './routes/mediaRoutes.js';
import hotelFinderRoutes from './routes/hotelFinderRoutes.js';
import itineraryRoutes from './routes/itineraryRoutes.js';
import hotelRoutes from './routes/hotelRoutes.js';
import visaRoutes from './routes/visaRoutes.js';
import confirmationRoutes from './routes/confirmationRoutes.js';
import calendarRoutes from './routes/calendarRoutes.js';
import clientRoutes from './routes/clientRoutes.js';
import masterTextRoutes from './routes/masterTextRoutes.js';
import flightCheckRoutes from './routes/flightCheckRoutes.js';
import departmentRoutes from './routes/departmentRoutes.js';
import hrSettingsRoutes from './routes/hrSettingsRoutes.js';
import dataExportRoutes from './routes/dataExportRoutes.js';
import hrOnboardingRoutes from './routes/hrOnboardingRoutes.js';
import attendanceRoutes from './routes/attendanceRoutes.js';
import leaveRoutes from './routes/leaveRoutes.js';
import employeeRoutes from './routes/employeeRoutes.js';
import payrollRoutes from './routes/payrollRoutes.js';
import hrReportsRoutes from './routes/hrReportsRoutes.js';
import announcementRoutes from './routes/announcementRoutes.js';
import dailyTaskRoutes from './routes/dailyTaskRoutes.js';
import chatRoutes from './routes/chatRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import schedulePayslipMailer from './jobs/payslipMailer.js';
import { initIO } from './realtime/io.js';
import { isPushConfigured } from './utils/webPush.js';
import { serveMedia } from './controllers/mediaController.js';
import { serveFinderImage } from './controllers/hotelFinderController.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

dns.setDefaultResultOrder('ipv4first');
// Some home/office networks cannot resolve Atlas `mongodb+srv` records. Opt in with DNS_SERVERS=8.8.8.8,8.8.4.4;
// in development the public resolvers are used by default, as before. Servers should use their own resolver.
if (config.dnsServers.length) dns.setServers(config.dnsServers);
else if (!config.isProduction) dns.setServers(['8.8.8.8', '8.8.4.4']);

const app = express();

app.disable('x-powered-by');
// Behind Nginx / Vercel the real client IP is in X-Forwarded-For; rate limiting needs it.
app.set('trust proxy', config.trustProxy);

// Security headers. The app is served as an SPA that loads Google Fonts and blob/data images (scanner preview, PDFs).
app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'"],
        'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        'font-src': ["'self'", 'https://fonts.gstatic.com', 'data:'],
        'img-src': ["'self'", 'data:', 'blob:'],
        'media-src': ["'self'", 'blob:'],
        'connect-src': ["'self'"],
        'worker-src': ["'self'", 'blob:'],
        'object-src': ["'none'"],
        'frame-ancestors': ["'self'"],
        // HTTPS is enforced by Nginx / the platform (+ HSTS below); this directive would break a production build run over http://localhost.
        'upgrade-insecure-requests': null
      }
    },
    // HTTPS-only for a year, but not for sibling subdomains (mail., www., ...) that may not be on HTTPS themselves.
    strictTransportSecurity: { maxAge: 31536000, includeSubDomains: false },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' } // the API is fetched from other origins on purpose
  })
);

// Browser features: the document scanner needs the camera of this origin, and HR attendance / login
// check-in needs geolocation (both self-origin only); nothing else is used. This header applies to the
// production frontend too (served from this same app below), so getting it wrong silently breaks
// navigator.geolocation for every page, not just the API.
app.use((req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(self), payment=(), usb=()');
  next();
});

app.use(compression());

app.use(
  cors({
    // No allow-list configured: reflect any origin (Bearer-token API, no cookies). Otherwise only the listed origins.
    origin: config.corsOrigins.length
      ? (origin, callback) =>
          !origin || config.corsOrigins.includes(origin) ? callback(null, true) : callback(new Error('Not allowed by CORS'))
      : true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 86400
  })
);

// Throttle before any body is read, so a flood of large requests is rejected cheaply.
app.use('/api', apiLimiter);

// Request bodies: small by default; only the scanner accepts a (base64) image in JSON.
app.use('/api/scanner', express.json({ limit: '15mb' }));
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));

app.use(
  morgan(config.isProduction ? 'combined' : 'dev', {
    skip: (req) => req.path === '/api/health'
  })
);

// Health check for load balancers / uptime monitors: 503 when the database is unreachable.
app.get('/api/health', (req, res) => {
  const dbUp = isDbConnected();
  res.status(dbUp ? 200 : 503).json({
    status: dbUp ? 'healthy' : 'degraded',
    app: '7Heaven Luxury Travel CRM',
    database: dbUp ? 'connected' : 'disconnected',
    // Whether the server has the push keys (notifications when the app is closed); says nothing secret.
    push: isPushConfigured() ? 'configured' : 'not configured',
    timestamp: new Date().toISOString(),
    version: '1.0.0'
  });
});

// The old Android app file (an outdated, separate build whose source was never in this repository) has been withdrawn for good, and
// nothing in the app links to it any more. Anyone who still has an old link or bookmark is told what to do instead of being handed
// an old app. The 7Heaven "app" is this website installed to the home screen (browser menu > Install app): it always opens the
// current version, so there is nothing to download and nothing to go out of date.
app.get(/^\/static\/.*\.apk$/i, (req, res) => {
  res.status(410).type('html').send(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<title>7Heaven - app file withdrawn</title>'
    + '<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:12vh auto;padding:0 1.2rem;line-height:1.5">'
    + '<h1 style="font-size:1.4rem">This old app file is no longer available</h1>'
    + '<p>It was an outdated version of 7Heaven. Please remove it from your phone if you installed it.</p>'
    + '<p>To get the current app: open <strong>this website</strong> in Chrome, tap the menu (&#8942;) and choose <strong>Install app</strong>. '
    + 'On an iPhone, tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.</p>'
    + '<p><a href="/">Open 7Heaven</a></p></body>'
  );
});

// Photos (public, unguessable, cached for a year): /media/<token> and /media/<token>/thumb
app.get('/media/:token', mediaServeLimiter, serveMedia('full'));
app.get('/media/:token/thumb', mediaServeLimiter, serveMedia('thumb'));
// Pictures found by the hotel finder, shown through our own address with a signed one-hour ticket: /finder-image/<ticket>
app.get('/finder-image/:ticket', mediaServeLimiter, serveFinderImage);

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/guests', guestRoutes);
app.use('/api/suppliers', supplierRoutes);
app.use('/api/quotations', quotationRoutes);
app.use('/api/users', userRoutes);
app.use('/api/rights', rightsRoutes);
app.use('/api/scanner', scannerRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/itineraries', itineraryRoutes);
app.use('/api/hotels', hotelRoutes);
app.use('/api/hotel-finder', hotelFinderRoutes);
app.use('/api/visas', visaRoutes);
app.use('/api/confirmations', confirmationRoutes);
app.use('/api/calendar', calendarRoutes);
app.use('/api/clients', clientRoutes);
app.use('/api/master-text', masterTextRoutes);
app.use('/api/flight-check', flightCheckRoutes);
app.use('/api/hr/departments', departmentRoutes);
app.use('/api/hr/settings', hrSettingsRoutes);
app.use('/api/data-export', dataExportRoutes);
app.use('/api/hr/onboarding', hrOnboardingRoutes);
app.use('/api/hr/attendance', attendanceRoutes);
app.use('/api/hr/leave', leaveRoutes);
app.use('/api/hr/employees', employeeRoutes);
app.use('/api/hr/payroll', payrollRoutes);
app.use('/api/hr/reports', hrReportsRoutes);
app.use('/api/hr/announcements', announcementRoutes);
app.use('/api/hr/tasks', dailyTaskRoutes);
app.use('/api/hr/chat', chatRoutes);
app.use('/api/hr/notifications', notificationRoutes);
app.use('/api', apiNotFound);

// Serve the built frontend when it exists (monorepo single-server deployment).
// In development the Vite dev server serves the UI, so this is skipped until `npm run build` has run.
const frontendDist = path.resolve(__dirname, '../../frontend/dist');
if (fs.existsSync(path.join(frontendDist, 'index.html'))) {
  app.use(
    express.static(frontendDist, {
      index: false,
      dotfiles: 'ignore',
      setHeaders: (res, filePath) => {
        // Vite fingerprints everything under /assets, so it can be cached forever; HTML must always be revalidated.
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=3600');
        }
      }
    })
  );
  // SPA fallback: non-API, non-static, non-photo GET requests get index.html (client-side routing). A file under /assets that does not
  // exist (a tab left open since before an update asking for a screen of the old version) is a plain 404, not a page of HTML in its place.
  app.get(/^\/(?!api(\/|$)|static(\/|$)|media(\/|$)|finder-image(\/|$)|assets(\/|$)).*/, (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(frontendDist, 'index.html'));
  });
}

app.use(errorHandler);

// Start Server & Seed Database
const startServer = async () => {
  try {
    validateConfig().forEach((warning) => console.warn(`[7Heaven] Warning: ${warning}`));

    await connectDB();
    await seedDatabase();
    schedulePayslipMailer();

    // socket.io needs the raw http server, not the Express app, to upgrade connections to WebSockets.
    const httpServer = http.createServer(app);
    initIO(httpServer);

    const server = httpServer.listen(config.port, config.host, () => {
      console.log(`[7Heaven] Server listening on ${config.host}:${config.port} (${config.isProduction ? 'production' : 'development'})`);
    });

    // Let in-flight requests finish and close the database cleanly on deploys/restarts (PM2 sends SIGINT/SIGTERM).
    let shuttingDown = false;
    const shutdown = (signal) => {
      if (shuttingDown) return;
      shuttingDown = true;
      console.log(`[7Heaven] ${signal} received, shutting down...`);
      server.close(async () => {
        await disconnectDB().catch(() => {});
        process.exit(0);
      });
      setTimeout(() => process.exit(1), 10000).unref(); // do not hang forever on stuck connections
    };
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  } catch (error) {
    console.error('[7Heaven] Failed to start server:', error.message);
    process.exit(1); // let PM2 / the platform restart or surface the failure instead of idling without a listener
  }
};

process.on('unhandledRejection', (reason) => {
  console.error('[7Heaven] Unhandled promise rejection:', reason);
});

// On Vercel the app is exported and run as a serverless function (see api/index.js), so don't listen.
if (!config.isVercel) {
  startServer();
}

export default app;
