import * as mediasoup from 'mediasoup';
import { Server }     from 'socket.io';
import type {
  Worker, Router, WebRtcTransport, Producer, Consumer,
} from 'mediasoup/node/lib/types';

// ── Config ─────────────────────────────────────────────────────────────────

const ANNOUNCED_IP   = process.env.MEDIASOUP_ANNOUNCED_IP || '127.0.0.1';
const RTC_MIN_PORT   = Number(process.env.MEDIASOUP_RTC_MIN_PORT) || 10000;
const RTC_MAX_PORT   = Number(process.env.MEDIASOUP_RTC_MAX_PORT) || 10100;

const MEDIA_CODECS: mediasoup.types.RtpCodecCapability[] = [
  {
    kind:      'audio',
    mimeType:  'audio/opus',
    clockRate: 48000,
    channels:  2,
  },
];

const TRANSPORT_OPTIONS = {
  listenIps: [{ ip: '0.0.0.0', announcedIp: ANNOUNCED_IP }],
  enableUdp:     true,
  enableTcp:     true,
  preferUdp:     true,
  initialAvailableOutgoingBitrate: 1_000_000,
};

// ── State ──────────────────────────────────────────────────────────────────

let worker: Worker | null = null;
let router: Router | null = null;

// roomId → { socketId → { sendTransport, recvTransport, producer, consumers } }
const rooms = new Map<string, Map<string, PeerState>>();

interface PeerState {
  sendTransport: WebRtcTransport | null;
  recvTransport: WebRtcTransport | null;
  producer:      Producer | null;
  consumers:     Map<string, Consumer>;
}

// ── Init ───────────────────────────────────────────────────────────────────

export async function initMediasoup(): Promise<void> {
  worker = await mediasoup.createWorker({
    logLevel:   'warn',
    logTags:    ['rtp', 'srtp', 'rtcp'],
    rtcMinPort: RTC_MIN_PORT,
    rtcMaxPort: RTC_MAX_PORT,
  });

  worker.on('died', () => {
    console.error('[Mediasoup] worker died — restarting in 2s');
    setTimeout(() => process.exit(1), 2000);
  });

  router = await worker.createRouter({ mediaCodecs: MEDIA_CODECS });
  console.log(`[Mediasoup] worker ${worker.pid} ready | IP: ${ANNOUNCED_IP}`);
}

// ── Socket handler ─────────────────────────────────────────────────────────

export function registerSFUHandlers(io: Server): void {
  io.on('connection', (socket) => {

    // ── join-sfu ─────────────────────────────────────────────────────────
    socket.on('join-sfu', async ({ roomId }: any, callback: Function) => {
      if (!router) return callback({ error: 'SFU not ready' });

      if (!rooms.has(roomId)) rooms.set(roomId, new Map());
      const room = rooms.get(roomId)!;

      if (!room.has(socket.id)) {
        room.set(socket.id, {
          sendTransport: null, recvTransport: null,
          producer: null, consumers: new Map(),
        });
      }

      const sendTransport = await router.createWebRtcTransport(TRANSPORT_OPTIONS);
      const recvTransport = await router.createWebRtcTransport(TRANSPORT_OPTIONS);
      room.get(socket.id)!.sendTransport = sendTransport;
      room.get(socket.id)!.recvTransport = recvTransport;

      socket.join(`sfu:${roomId}`);

      callback({
        rtpCapabilities: router.rtpCapabilities,
        sendTransportParams: {
          id: sendTransport.id, iceParameters: sendTransport.iceParameters,
          iceCandidates: sendTransport.iceCandidates, dtlsParameters: sendTransport.dtlsParameters,
        },
        recvTransportParams: {
          id: recvTransport.id, iceParameters: recvTransport.iceParameters,
          iceCandidates: recvTransport.iceCandidates, dtlsParameters: recvTransport.dtlsParameters,
        },
      });
    });

    // ── connect-transport ────────────────────────────────────────────────
    socket.on('connect-transport', async ({ roomId, transportId, dtlsParameters }: any, callback: Function) => {
      const room = rooms.get(roomId);
      if (!room) return callback({ error: 'Room not found' });
      const peer = room.get(socket.id);
      if (!peer) return callback({ error: 'Peer not found' });
      const transport = peer.sendTransport?.id === transportId ? peer.sendTransport : peer.recvTransport;
      if (!transport) return callback({ error: 'Transport not found' });
      await transport.connect({ dtlsParameters });
      callback({});
    });

    // ── produce ──────────────────────────────────────────────────────────
    socket.on('produce', async ({ roomId, transportId, kind, rtpParameters, appData }: any, callback: Function) => {
      const room = rooms.get(roomId);
      const peer = room?.get(socket.id);
      if (!peer?.sendTransport) return callback({ error: 'No send transport' });
      const producer = await peer.sendTransport.produce({ kind, rtpParameters, appData });
      peer.producer = producer;
      producer.on('transportclose', () => producer.close());
      // Notify other peers
      socket.to(`sfu:${roomId}`).emit('new-producer', { producerId: producer.id, peerId: socket.id });
      callback({ producerId: producer.id });
    });

    // ── consume ──────────────────────────────────────────────────────────
    socket.on('consume', async ({ roomId, transportId, producerId, rtpCapabilities }: any, callback: Function) => {
      if (!router) return callback({ error: 'No router' });
      const room = rooms.get(roomId);
      const peer = room?.get(socket.id);
      if (!peer?.recvTransport) return callback({ error: 'No recv transport' });
      if (!router.canConsume({ producerId, rtpCapabilities })) return callback({ error: 'Cannot consume' });
      const consumer = await peer.recvTransport.consume({
        producerId, rtpCapabilities, paused: true,
      });
      peer.consumers.set(consumer.id, consumer);
      consumer.on('transportclose', () => consumer.close());
      consumer.on('producerclose',  () => {
        consumer.close();
        peer.consumers.delete(consumer.id);
        socket.emit('producer-closed', { producerId, peerId: socket.id });
      });
      callback({ consumerId: consumer.id, rtpParameters: consumer.rtpParameters });
    });

    // ── resume-consumer ──────────────────────────────────────────────────
    socket.on('resume-consumer', async ({ consumerId }: any, callback: Function) => {
      for (const [, room] of rooms) {
        const peer = room.get(socket.id);
        const consumer = peer?.consumers.get(consumerId);
        if (consumer) { await consumer.resume(); break; }
      }
      if (callback) callback({});
    });

    // ── get-producers ─────────────────────────────────────────────────────
    socket.on('get-producers', ({ roomId }: any, callback: Function) => {
      const room = rooms.get(roomId);
      if (!room) return callback({ existingProducers: [] });
      const existingProducers: { producerId: string; peerId: string }[] = [];
      room.forEach((peer, peerId) => {
        if (peerId !== socket.id && peer.producer && !peer.producer.closed) {
          existingProducers.push({ producerId: peer.producer.id, peerId });
        }
      });
      callback({ existingProducers });
    });

    // ── leave-sfu ─────────────────────────────────────────────────────────
    socket.on('leave-sfu', ({ roomId }: any) => {
      cleanupPeer(roomId, socket.id, io);
    });

    socket.on('disconnect', () => {
      // Cleanup from all SFU rooms
      rooms.forEach((_, roomId) => cleanupPeer(roomId, socket.id, io));
    });
  });
}

function cleanupPeer(roomId: string, socketId: string, io: Server): void {
  const room = rooms.get(roomId);
  if (!room) return;
  const peer = room.get(socketId);
  if (!peer) return;
  peer.producer?.close();
  peer.consumers.forEach((c) => c.close());
  peer.sendTransport?.close();
  peer.recvTransport?.close();
  room.delete(socketId);
  if (room.size === 0) rooms.delete(roomId);
  io.to(`sfu:${roomId}`).emit('producer-closed', { producerId: peer.producer?.id, peerId: socketId });
}
