/**
 * server-sfu.js — Módulo SFU para The Midnight Archive v7.8
 * ─────────────────────────────────────────────────────────────────────────────
 * Arquitectura: "Mesh-SFU Bridge"
 *   • Worker pool: 1 worker por CPU core, repartición round-robin por sala
 *   • SFUState: encapsula rooms/transports/producers/consumers
 *   • attachSFUHandlers(io): inyecta los event listeners en el socket existente
 *     sin tocar io.on('connection') del server.js principal
 *
 * Integración en server.js:
 *   const { initSFU, attachSFUHandlers } = require('./server-sfu');
 *   initSFU().then(() => attachSFUHandlers(io));
 *
 * Fallback: si mediasoup no está instalado, initSFU() resuelve con { ok: false }
 * y el sistema sigue funcionando en modo P2P mesh sin SFU.
 * ─────────────────────────────────────────────────────────────────────────────
 */

'use strict';

const os = require('os');

// ── mediasoup — carga condicional para fallback graceful ──────────────────────
let mediasoup;
try {
  mediasoup = require('mediasoup');
} catch (e) {
  console.warn('[SFU] ⚠ mediasoup no está instalado. Modo SFU desactivado.');
  console.warn('[SFU]   Instalar con: npm install mediasoup');
  mediasoup = null;
}

const {
  workerSettings,
  routerOptions,
  webRtcTransportOptions,
} = require('./config/mediasoup');

const handlers = require('./server-sfu-handlers');

// ══════════════════════════════════════════════════════════════════════════════
// SFUState — Gestión centralizada de rooms, transports, producers, consumers
// ══════════════════════════════════════════════════════════════════════════════
class SFUState {
  constructor() {
    // roomId → { router, producers, transports, consumers, peers, clientCapabilities }
    this._rooms   = new Map();
    // Referencia al pool de workers para asignación round-robin
    this._workers = [];
    this._workerIdx = 0;
  }

  // ── Workers ─────────────────────────────────────────────────────────────────
  setWorkers(workers) { this._workers = workers; }

  _nextWorker() {
    if (this._workers.length === 0) throw new Error('No hay workers mediasoup disponibles');
    const worker = this._workers[this._workerIdx % this._workers.length];
    this._workerIdx++;
    return worker;
  }

  // ── Room lifecycle ──────────────────────────────────────────────────────────
  getRoom(roomId) { return this._rooms.get(roomId) || null; }

  async getOrCreateRoom(roomId) {
    if (this._rooms.has(roomId)) return this._rooms.get(roomId);

    const worker = this._nextWorker();
    const router = await worker.createRouter(routerOptions);

    const room = {
      router,
      producers:           new Map(), // peerId → Producer
      transports:          new Map(), // peerId → { send?, recv? }
      consumers:           new Map(), // consumerId → { consumer, peerId, producerPeerId }
      peers:               new Set(), // peerIds en esta sala
      clientCapabilities:  new Map(), // peerId → rtpCapabilities
    };

    this._rooms.set(roomId, room);
    console.log(`[SFUState] Room created: ${roomId} on worker ${worker.pid}`);

    router.on('workerclose', () => {
      console.error(`[SFUState] Worker died — cerrando room ${roomId}`);
      this._rooms.delete(roomId);
    });

    return room;
  }

  deleteRoom(roomId) {
    const room = this._rooms.get(roomId);
    if (room) {
      try { room.router.close(); } catch (_) {}
      this._rooms.delete(roomId);
      console.log(`[SFUState] Room deleted: ${roomId}`);
    }
  }

  // ── Peers ───────────────────────────────────────────────────────────────────
  addPeerToRoom(roomId, peerId) {
    this._rooms.get(roomId)?.peers.add(peerId);
  }

  getPeersInRoom(roomId) {
    return [...(this._rooms.get(roomId)?.peers || [])];
  }

  removePeer(roomId, peerId) {
    const room = this._rooms.get(roomId);
    if (!room) return;

    // Cerrar y limpiar producer
    const producer = room.producers.get(peerId);
    if (producer && !producer.closed) { try { producer.close(); } catch (_) {} }
    room.producers.delete(peerId);

    // Cerrar y limpiar transports
    const transports = room.transports.get(peerId);
    if (transports) {
      if (transports.send && !transports.send.closed) { try { transports.send.close(); } catch (_) {} }
      if (transports.recv && !transports.recv.closed) { try { transports.recv.close(); } catch (_) {} }
    }
    room.transports.delete(peerId);

    // Cerrar consumers asociados a este peer (como consumidor o como productor)
    for (const [cid, entry] of room.consumers) {
      if (entry.peerId === peerId || entry.producerPeerId === peerId) {
        if (!entry.consumer.closed) { try { entry.consumer.close(); } catch (_) {} }
        room.consumers.delete(cid);
      }
    }

    room.clientCapabilities.delete(peerId);
    room.peers.delete(peerId);

    // Si la sala quedó vacía, limpiarla
    if (room.peers.size === 0) {
      this.deleteRoom(roomId);
    }
  }

  // ── Client capabilities ────────────────────────────────────────────────────
  setClientCapabilities(roomId, peerId, caps) {
    this._rooms.get(roomId)?.clientCapabilities.set(peerId, caps);
  }
  getClientCapabilities(roomId, peerId) {
    return this._rooms.get(roomId)?.clientCapabilities.get(peerId) || null;
  }

  // ── Transports ─────────────────────────────────────────────────────────────
  setTransport(roomId, peerId, direction, transport) {
    const room = this._rooms.get(roomId);
    if (!room) return;
    if (!room.transports.has(peerId)) room.transports.set(peerId, {});
    room.transports.get(peerId)[direction] = transport;
  }

  getTransport(roomId, peerId, direction) {
    return this._rooms.get(roomId)?.transports.get(peerId)?.[direction] || null;
  }

  getTransportById(roomId, transportId) {
    const room = this._rooms.get(roomId);
    if (!room) return null;
    for (const [, ts] of room.transports) {
      if (ts.send?.id === transportId) return ts.send;
      if (ts.recv?.id === transportId) return ts.recv;
    }
    return null;
  }

  // ── Producers ──────────────────────────────────────────────────────────────
  setProducer(roomId, peerId, producer) {
    this._rooms.get(roomId)?.producers.set(peerId, producer);
  }

  getProducer(roomId, peerId) {
    return this._rooms.get(roomId)?.producers.get(peerId) || null;
  }

  getProducerPeerId(roomId, producerId) {
    const room = this._rooms.get(roomId);
    if (!room) return null;
    for (const [peerId, producer] of room.producers) {
      if (producer.id === producerId) return peerId;
    }
    return null;
  }

  /** Retorna array de { producerId, producerPeerId } excluyendo al peer actual */
  getProducers(roomId, excludePeerId) {
    const room = this._rooms.get(roomId);
    if (!room) return [];
    const result = [];
    for (const [peerId, producer] of room.producers) {
      if (peerId !== excludePeerId && !producer.closed) {
        result.push({ producerId: producer.id, producerPeerId: peerId });
      }
    }
    return result;
  }

  // ── Consumers ──────────────────────────────────────────────────────────────
  setConsumer(roomId, consumerId, consumer, peerId, producerPeerId) {
    this._rooms.get(roomId)?.consumers.set(consumerId, { consumer, peerId, producerPeerId });
  }

  removeConsumer(roomId, consumerId) {
    this._rooms.get(roomId)?.consumers.delete(consumerId);
  }

  /** Todos los consumers en los que este peer participa (como consumidor o productor) */
  getConsumersForPeer(roomId, peerId) {
    const room = this._rooms.get(roomId);
    if (!room) return [];
    return [...room.consumers.values()].filter(
      e => e.peerId === peerId || e.producerPeerId === peerId
    );
  }

  // ── Debug ──────────────────────────────────────────────────────────────────
  getStats() {
    const stats = { rooms: {} };
    for (const [roomId, room] of this._rooms) {
      stats.rooms[roomId] = {
        peers:     room.peers.size,
        producers: room.producers.size,
        consumers: room.consumers.size,
      };
    }
    return stats;
  }
}

// ── Singleton de estado ───────────────────────────────────────────────────────
const sfuState = new SFUState();

// ── Worker pool ───────────────────────────────────────────────────────────────
let _sfuReady = false;

/**
 * Inicializa el pool de workers mediasoup.
 * Llamar una vez al arrancar el servidor, antes de aceptar conexiones.
 *
 * @returns {Promise<{ ok: boolean, workers?: Worker[] }>}
 */
async function initSFU() {
  if (!mediasoup) {
    console.warn('[SFU] initSFU() — mediasoup no disponible, SFU desactivado');
    return { ok: false };
  }

  try {
    const numWorkers = os.cpus().length;
    console.log(`[SFU] Iniciando ${numWorkers} workers mediasoup...`);

    const workers = [];
    for (let i = 0; i < numWorkers; i++) {
      const worker = await mediasoup.createWorker({
        logLevel:   workerSettings.logLevel,
        logTags:    workerSettings.logTags,
        rtcMinPort: workerSettings.rtcMinPort,
        rtcMaxPort: workerSettings.rtcMaxPort,
      });

      worker.on('died', (error) => {
        console.error(`[SFU] Worker ${worker.pid} died:`, error);
        // Reemplazar el worker muerto después de 2s
        setTimeout(async () => {
          try {
            const newWorker = await mediasoup.createWorker({
              logLevel:   workerSettings.logLevel,
              rtcMinPort: workerSettings.rtcMinPort,
              rtcMaxPort: workerSettings.rtcMaxPort,
            });
            const idx = workers.indexOf(worker);
            if (idx >= 0) workers[idx] = newWorker;
            console.log(`[SFU] Worker reemplazado (PID: ${newWorker.pid})`);
          } catch (e) {
            console.error('[SFU] No se pudo reemplazar worker:', e.message);
          }
        }, 2000);
      });

      workers.push(worker);
      console.log(`[SFU]   Worker ${i + 1}/${numWorkers} — PID: ${worker.pid}`);
    }

    sfuState.setWorkers(workers);
    _sfuReady = true;
    console.log(`[SFU] ✅ Pool de ${numWorkers} workers listo`);
    return { ok: true, workers };

  } catch (err) {
    console.error('[SFU] ❌ Error al inicializar workers:', err.message);
    return { ok: false, error: err.message };
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// attachSFUHandlers — inyecta eventos SFU en cada socket
// Llamar con el objeto `io` de Socket.io DESPUÉS de initSFU()
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Registra los handlers SFU en el servidor Socket.io existente.
 * Se llama UNA VEZ con el io global y registra listeners en cada nueva conexión.
 *
 * Compatible con el sistema P2P mesh existente: los eventos SFU son aditivos,
 * no reemplazan los handlers existentes (offer/answer/ice-candidate, etc.).
 *
 * @param {Server} io — instancia de socket.io Server
 */
function attachSFUHandlers(io) {
  if (!_sfuReady) {
    console.warn('[SFU] attachSFUHandlers() llamado pero SFU no está listo — handlers no registrados');
    return;
  }

  // Inyectamos en el evento 'connection' EXISTENTE sin reemplazarlo.
  // Socket.io permite múltiples listeners en 'connection'.
  io.on('connection', (socket) => {
    // Resolver la sala SFU del peer (puede diferir de la sala P2P por timing)
    let _sfuRoomId = null;

    // ── join-sfu ─────────────────────────────────────────────────────────────
    // Cliente obtiene router capabilities + transports se crean automáticamente
    socket.on('join-sfu', async (data, callback) => {
      if (!_sfuReady) return _cbErr(callback, 'SFU no disponible');
      _sfuRoomId = data?.roomId;
      if (_sfuRoomId) {
        sfuState.addPeerToRoom(_sfuRoomId, socket.id);
        socket.join(`sfu:${_sfuRoomId}`); // namespace SFU separado del room P2P
      }
      await handlers.handleJoinSFU(socket, data, callback, sfuState);
    });

    // ── create-transport (on-demand, alternativo a join-sfu automático) ───────
    socket.on('create-transport', async (data, callback) => {
      if (!_sfuReady) return _cbErr(callback, 'SFU no disponible');
      await handlers.handleCreateTransport(socket, data, callback, sfuState);
    });

    // ── connect-transport ─────────────────────────────────────────────────────
    // Finaliza handshake DTLS para send o recv transport
    socket.on('connect-transport', async (data, callback) => {
      await handlers.handleConnectTransport(socket, data, callback, sfuState);
    });

    // ── produce ───────────────────────────────────────────────────────────────
    // Micrófono procesado (RNNoise pipeline) → Producer mediasoup
    socket.on('produce', async (data, callback) => {
      const roomId = _sfuRoomId || data?.roomId;
      if (!roomId) return _cbErr(callback, 'roomId requerido para produce');
      await handlers.handleProduce(socket, { ...data, roomId }, callback, sfuState, io);
    });

    // ── consume ───────────────────────────────────────────────────────────────
    // Suscripción manual a un producer (complementa el auto-consume de handleProduce)
    socket.on('consume', async (data, callback) => {
      const roomId = _sfuRoomId || data?.roomId;
      if (!roomId) return _cbErr(callback, 'roomId requerido para consume');
      await handlers.handleConsume(socket, { ...data, roomId }, callback, sfuState, io);
    });

    // ── resume-consumer ───────────────────────────────────────────────────────
    // El cliente notifica que está listo para recibir media del consumer
    socket.on('resume-consumer', async ({ consumerId }, callback) => {
      try {
        const roomId = _sfuRoomId;
        if (!roomId) return _cbErr(callback, 'No hay roomId SFU activo');
        const room = sfuState.getRoom(roomId);
        const entry = room?.consumers.get(consumerId);
        if (!entry) return _cbErr(callback, `Consumer ${consumerId} no encontrado`);
        await entry.consumer.resume();
        _cbOk(callback);
      } catch (err) {
        console.error('[SFU] resume-consumer error:', err.message);
        _cbErr(callback, err.message);
      }
    });

    // ── sfu-stats (debug) ─────────────────────────────────────────────────────
    socket.on('sfu-stats', (_, callback) => {
      _cbOk(callback, sfuState.getStats());
    });

    // ── Limpieza al desconectarse ─────────────────────────────────────────────
    // Este listener se suma al disconnect handler ya existente en server.js
    socket.on('disconnect', async () => {
      if (_sfuRoomId) {
        await handlers.handleProducerClosed(_sfuRoomId, socket.id, sfuState, io);
        _sfuRoomId = null;
      }
    });

    // ── leave-sfu explícito (complementa leave-room P2P) ─────────────────────
    socket.on('leave-sfu', async (_, callback) => {
      if (_sfuRoomId) {
        await handlers.handleProducerClosed(_sfuRoomId, socket.id, sfuState, io);
        socket.leave(`sfu:${_sfuRoomId}`);
        _sfuRoomId = null;
      }
      _cbOk(callback);
    });
  });

  console.log('[SFU] ✅ Handlers SFU registrados en Socket.io');
}

// ── Helpers internos ──────────────────────────────────────────────────────────
function _cbOk(cb, data = {})     { if (typeof cb === 'function') cb({ ok: true, ...data }); }
function _cbErr(cb, message)      { if (typeof cb === 'function') cb({ error: message }); }

module.exports = { initSFU, attachSFUHandlers, sfuState };
