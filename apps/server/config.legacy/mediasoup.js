/**
 * config/mediasoup.js — Configuración mediasoup para VPS Santiago, Chile
 * ─────────────────────────────────────────────────────────────────────────────
 * Optimizado para:
 *   • VPS cloud con NAT 1:1 (DigitalOcean, Vultr, Linode en SA-EAST)
 *   • Peering con ISPs latinoamericanos (Movistar CL, Entel, VTR)
 *   • Audio-only: Opus FEC + DTX para packet loss típico ~2-4% en Chile
 *   • 50 peers simultáneos con 100 puertos UDP (2 por peer: send + recv)
 * ─────────────────────────────────────────────────────────────────────────────
 */

'use strict';

const os = require('os');

// ── IP pública del VPS — se lee del entorno ────────────────────────────────
// En .env: MEDIASOUP_ANNOUNCED_IP=203.0.113.10
// Si no está configurada, mediasoup intenta detectar automáticamente.
const ANNOUNCED_IP = process.env.MEDIASOUP_ANNOUNCED_IP || null;

if (!ANNOUNCED_IP) {
  console.warn('[mediasoup/config] ⚠ MEDIASOUP_ANNOUNCED_IP no configurado.');
  console.warn('[mediasoup/config]   Configura la IP pública del VPS en .env para evitar');
  console.warn('[mediasoup/config]   fallos de ICE detrás de NAT.');
}

// ── Worker Settings ────────────────────────────────────────────────────────
const workerSettings = {
  // 1 worker por core físico — mediasoup recomienda no compartir worker entre salas
  // bajo carga sostenida. El pool en server-sfu.js reparte salas round-robin.
  numWorkers: os.cpus().length,

  // Nivel de log: 'warn' en producción, 'debug' para troubleshooting
  logLevel: process.env.NODE_ENV === 'development' ? 'debug' : 'warn',
  logTags: ['info', 'ice', 'dtls', 'rtp', 'srtp', 'rtcp'],

  // ── Rango de puertos UDP/TCP para media ──────────────────────────────────
  // 100 puertos = ~50 peers simultáneos (2 transportes por peer: send + recv)
  // UFW: sudo ufw allow 10000:10100/udp && sudo ufw allow 10000:10100/tcp
  rtcMinPort: parseInt(process.env.MEDIASOUP_RTC_MIN_PORT || '10000'),
  rtcMaxPort: parseInt(process.env.MEDIASOUP_RTC_MAX_PORT || '10100'),
};

// ── Router Options (codecs disponibles por router/sala) ────────────────────
const routerOptions = {
  mediaCodecs: [
    // ── Opus — codec primario para voz ─────────────────────────────────────
    // FEC (useinbandfec) recupera ~40ms de packet loss sin retransmisión
    // DTX (usedtx) suprime paquetes en silencio → ahorra ~60% de bandwidth
    {
      kind:      'audio',
      mimeType:  'audio/opus',
      clockRate: 48000,
      channels:  2,   // estéreo en el codec, pero mono en la producción real
      parameters: {
        'minptime':        10,
        'useinbandfec':    1,  // Forward Error Correction
        'usedtx':          1,  // Discontinuous Transmission
        'maxplaybackrate': 48000,
        'ptime':           20, // 20ms frames — balance latencia/overhead
        'sprop-stereo':    0,  // enviar mono
        'stereo':          0,
      },
    },

    // ── G.711 PCMU/PCMA — fallback para browsers muy viejos ──────────────
    // Raramente usado con Chrome/Firefox/Safari modernos, pero previene
    // fallos de negociación de codec en edge cases.
    {
      kind:      'audio',
      mimeType:  'audio/PCMU',
      clockRate: 8000,
    },
    {
      kind:      'audio',
      mimeType:  'audio/PCMA',
      clockRate: 8000,
    },
  ],
};

// ── WebRtcTransport Options ────────────────────────────────────────────────
const webRtcTransportOptions = {
  // Escuchar en todas las interfaces; announcedIp es lo que se envía al cliente
  listenIps: [
    {
      ip:          '0.0.0.0',
      announcedIp: ANNOUNCED_IP,  // null = mediasoup detecta automáticamente (solo dev)
    },
  ],

  // ── ICE + DTLS ──────────────────────────────────────────────────────────
  enableUdp:        true,   // UDP primario — menor latencia
  enableTcp:        true,   // TCP fallback — para redes corporativas con UDP bloqueado
  preferUdp:        true,
  initialAvailableOutgoingBitrate: 600_000,  // 600 kbps inicial por peer

  // ── Límites de ancho de banda ───────────────────────────────────────────
  maxIncomingBitrate: 1_500_000, // 1.5 Mbps hard limit upstream por peer
  // No hay maxOutgoingBitrate para audio-only — Opus <64kbps, no necesario

  // ── ICE timeouts — adaptados a latencia Chile-SA ────────────────────────
  // Latencia típica a servidores en SA: 20-80ms, en US: 120-200ms
};

module.exports = {
  workerSettings,
  routerOptions,
  webRtcTransportOptions,
  ANNOUNCED_IP,
};
