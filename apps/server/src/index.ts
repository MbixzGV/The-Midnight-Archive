import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import http    from 'http';
import path    from 'path';
import { Server } from 'socket.io';
import cors    from 'cors';

import apiRouter from './api/routes';
import { registerSocketHandlers } from './socket/handlers';
import { initMediasoup, registerSFUHandlers } from './mediasoup/sfuManager';
import { mountBotStream, registerBotHandlers } from './socket/musicBotBridge';

// ── App ────────────────────────────────────────────────────────────────────

const app    = express();
const server = http.createServer(app);

// keepAliveTimeout — requerido para Cloudflare Tunnel / Nginx proxy
server.keepAliveTimeout = 120_000;
server.headersTimeout   = 121_000;

const PORT = Number(process.env.PORT) || 3000;

// ── Middleware ─────────────────────────────────────────────────────────────

app.use(cors({
  origin:      process.env.NODE_ENV === 'production'
    ? `https://${process.env.PRODUCTION_DOMAIN}`
    : ['http://localhost:3001', 'http://127.0.0.1:3001'],
  credentials: true,
}));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Bot audio stream — sin buffering (ver nginx.conf)
mountBotStream(app);

// Static uploads
const uploadsDir = path.resolve(process.cwd(), '../../archive-9/uploads');
app.use('/uploads', express.static(uploadsDir));

// Static public (rnnoise WASM, backgrounds)
const publicDir = path.resolve(process.cwd(), '../../archive-9/public');
app.use(express.static(publicDir));

// ── Socket.io ──────────────────────────────────────────────────────────────

const io = new Server(server, {
  cors: {
    origin:      process.env.NODE_ENV === 'production'
      ? `https://${process.env.PRODUCTION_DOMAIN}`
      : ['http://localhost:3001', 'http://127.0.0.1:3001'],
    credentials: true,
  },
  // maxHttpBufferSize: 10MB — usuarios envían imágenes base64 por socket
  maxHttpBufferSize: 10e6,
  transports: ['websocket', 'polling'],
  pingInterval: 25_000,
  pingTimeout:  20_000,
});

registerSocketHandlers(io);
registerSFUHandlers(io);
registerBotHandlers(io);

// ── API routes ─────────────────────────────────────────────────────────────

// Simple JWT middleware (reads Authorization header)
app.use('/api', (req: Request, _res: Response, next: NextFunction) => {
  const auth = req.headers.authorization;
  if (auth?.startsWith('Bearer ')) {
    try {
      const jwt  = require('jsonwebtoken');
      const data = jwt.verify(auth.slice(7), process.env.JWT_SECRET!) as any;
      (req as any).user = { username: data.username, role: data.role };
    } catch { /* invalid token — proceed unauthenticated */ }
  }
  next();
});

app.use('/api', apiRouter);

// ── Bot Aria stream endpoint ────────────────────────────────────────────────
// Nota: debe montarse ANTES del fallback static — Nginx: proxy_buffering off
mountBotStream(app);

// ── Health check ───────────────────────────────────────────────────────────

app.get('/health', (_req, res) => res.json({ ok: true, uptime: process.uptime() }));

// ── Start ──────────────────────────────────────────────────────────────────

async function start() {
  // Socket handlers
  registerBotHandlers(io);

  try {
    await initMediasoup();
  } catch (e) {
    console.warn('[Mediasoup] init failed (SFU disabled):', (e as Error).message);
  }

  server.listen(PORT, () => {
    console.log(`\n🌙 The Midnight Archive — backend v4`);
    console.log(`   Port:     ${PORT}`);
    console.log(`   Env:      ${process.env.NODE_ENV}`);
    console.log(`   SFU IP:   ${process.env.MEDIASOUP_ANNOUNCED_IP || '127.0.0.1 (dev)'}\n`);
  });
}

start().catch((e) => { console.error(e); process.exit(1); });
