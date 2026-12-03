import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { SpocRepository } from '../database/repository.js';
import { createRealtimeHub } from './ws/realtime.js';
import { createApiRouter } from './routes/api.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4000);
const DIST_DIR = path.resolve(__dirname, '../dist');

const ALLOWED_ORIGINS = new Set(
  [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:4000',
    'http://127.0.0.1:4000',
    process.env.RENDER_EXTERNAL_URL,
    ...(process.env.SPOC_CORS_ORIGINS || '').split(','),
  ]
    .map((s) => String(s || '').trim().replace(/\/$/, ''))
    .filter(Boolean)
);

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      const clean = origin.trim().replace(/\/$/, '');
      if (ALLOWED_ORIGINS.has(clean)) return callback(null, true);
      return callback(null, false);
    },
    credentials: false,
  })
);

// Request audit logger for non-GET mutations & errors (CODE-03)
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    if (res.statusCode >= 400 || req.method !== 'GET') {
      const ms = Date.now() - start;
      console.log(`[SPoC] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${ms}ms)`);
    }
  });
  next();
});

// Parse JSON on non-multipart routes
app.use((req, res, next) => {
  if ((req.headers['content-type'] || '').startsWith('multipart/form-data')) {
    return next();
  }
  return express.json({ limit: '2mb' })(req, res, next);
});

const repo = new SpocRepository();
const server = http.createServer(app);
const realtime = createRealtimeHub(server, repo);

app.use('/api', createApiRouter(repo, realtime));

if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

function shutdown() {
  try {
    repo.close();
  } catch {
    // Ignore close error
  }
  server.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, () => {
  console.log(`SPoC backend + SQLite database running on http://localhost:${PORT}`);
});
