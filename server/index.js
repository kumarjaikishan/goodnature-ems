require("dotenv").config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const app = express();
const PORT = process.env.PORT || 5008;

// Basic security headers
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
  contentSecurityPolicy: false // Disabled on API layer to prevent blocking client CDN/assets
}));

const errorHandle = require('./utils/error_util');
const route = require('./router/route');
const esslRoutes = require('./essl');
const TelegramRoute = require('./telegramHook');
const { eventsHandler } = require('./utils/sse');
const { apiMonitorMiddleware } = require('./utils/apiMonitor');
require('./conn/conn');

// Enable CORS
const allowedOrigins = [
  "http://localhost:5173",
  "http://localhost:5174",

  "https://local.battlefiesta.in",

  "http://demo.goodfeelsd.com",
  "https://demo.goodfeelsd.com",

  "http://goodfeelsd.com",
  "https://goodfeelsd.com",

  "http://www.goodfeelsd.com",
  "https://www.goodfeelsd.com",

  process.env.CLIENT_URL,
].filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (like mobile apps, curl, or server-to-server)
    if (!origin) return callback(null, true);

    // Allow configured origins, localhost, vercel preview deployments, or goodfeelsd.com
    const isAllowed =
      allowedOrigins.includes(origin) ||
      origin.endsWith('.goodfeelsd.com') ||
      origin === 'http://demo.goodfeelsd.com' ||
      origin === 'https://demo.goodfeelsd.com' ||
      origin.endsWith('.vercel.app') ||
      (process.env.NODE_ENV !== 'production' && /^http:\/\/localhost:\d+$/.test(origin));

    if (isAllowed) {
      return callback(null, true);
    }
    return callback(new Error(`CORS blocked for origin: ${origin}`));
  },
  credentials: true
}));


// ----------------------
// Normal API parsers
// ----------------------
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ----------------------
// Raw-body middleware only for ESSL device routes
// ----------------------
// Raw-body only for ESSL device routes
app.use([
  '/essl/iclock/cdata',
  '/essl/iclock/cdata.aspx',
  '/essl/iclock/getrequest.aspx',
  '/essl/iclock/devicecmd'
], (req, res, next) => {
  let raw = '';
  req.on('data', chunk => raw += chunk.toString());
  req.on('end', () => {
    req.bodyRaw = raw; // store raw body
    next();
  });
});

console.log("Timezone:", Intl.DateTimeFormat().resolvedOptions().timeZone);
// console.log("Local Hours:", new Date().getHours());
// console.log("UTC Hours:", new Date().getUTCHours());

// ----------------------
// Log incoming requests (Only /essl routes)
// ----------------------
app.use((req, res, next) => {
  const url = req.originalUrl || req.url || '';
  if (!url.startsWith('/essl')) {
    return next();
  }

  const start = Date.now();
  const timeStr = new Date().toLocaleTimeString('en-IN', { hour12: false });
  console.log(`[${timeStr}] 📡 ${req.method} ${url}`);

  res.on('finish', () => {
    const duration = Date.now() - start;
    const statusIcon = res.statusCode >= 500 ? '❌' : res.statusCode >= 400 ? '⚠️' : '✅';
    console.log(`[${timeStr}] ${statusIcon} ${req.method} ${url} -> ${res.statusCode} (${duration}ms)`);
  });

  next();
});


const plotRoutes = require('./router/plots.routes');
const investmentRoutes = require('./router/investment.routes');

// ----------------------
// API performance monitor (records timing for every request; stats are
// only exposed to the 'developer' role via /api/api-monitor/stats)
// ----------------------
app.use(apiMonitorMiddleware);

// ----------------------
// Health Check Routes (for Root / Render / Uptime monitors)
// ----------------------
app.get(['/', '/health', '/api/health'], (req, res) => {
  res.status(200).json({
    status: 'ok',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
    message: 'Good Nature EMS Server is healthy and running'
  });
});

app.use('/api/plots', plotRoutes);
app.use('/api/investments', investmentRoutes);
app.use('/api', route);
app.use('/api/telegram', TelegramRoute);
app.get(['/events', '/api/events'], eventsHandler);
app.use('/', esslRoutes);

// ----------------------
// 404 handler
// ----------------------
app.use((req, res, next) => {
  res.status(404).json({ message: 'Route not found, kindly Re-Check api End point' });
});

// ----------------------
// Error handler
// ----------------------
app.use(errorHandle);

const { initPlotHoldScheduler } = require('./cron/plotHoldScheduler');

// ----------------------
// Start server
// ----------------------
app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Server is running at http://localhost:${PORT} and http://127.0.0.1:${PORT}`);
  try {
    initPlotHoldScheduler();
    console.log('⏰ Plot schedulers initialized (Hold Auto-Expiry)');
  } catch (schedErr) {
    console.error('Failed to initialize plot schedulers:', schedErr);
  }
});
