# The Midnight Archive — v4 (React 18 / Next.js 14)

Monorepo generado desde `archive-9.zip` (server.js v7.8) según el PROMPT TÉCNICO UNIFICADO.

## Estructura

```
apps/
  web/      → Next.js 14 (App Router) — frontend + API proxy
  server/   → Node.js backend migrado (Express + Socket.io + Mediasoup)
packages/
  shared-types/ → Types compartidos
```

## Setup rápido

```bash
# Instalar dependencias (requiere Node 18+)
npm install

# Variables de entorno
cp apps/web/.env.local.example apps/web/.env.local
cp apps/server/.env.example    apps/server/.env

# Desarrollo (ambos servicios en paralelo)
npm run dev
```

## Deploy VPS Chile (SA-EAST)

Ver `apps/server/nginx.conf` y `ecosystem.config.js` para Nginx + PM2.

## Notas críticas

1. `MEDIASOUP_ANNOUNCED_IP` — obligatorio para SFU detrás de NAT
2. Headers COOP/COEP — requeridos para RNNoise WASM (ya configurados en next.config.ts)
3. `dmKey` — `[a,b].sort().join('::')` — lógica idéntica al server.js original
4. Salas `void`, `archive`, `depths`, `static` — `system: true`, no borrables
5. SHA-256 legacy — transición transparente a bcrypt en próximo login

## Fases de migración

| Fase | Descripción |
|------|-------------|
| 0 | ✅ Monorepo Turborepo + configuración base |
| 1 | Auth + Shell + Socket Provider |
| 2 | Chat virtualizado + reacciones + DMs |
| 3 | Voz P2P + SFU Mediasoup + RNNoise |
| 4 | Perfiles + Amigos + Bot Aria |
| 5 | Admin panel + animaciones + PWA |
| 6 | Deploy VPS SA-EAST + Nginx + PM2 |
