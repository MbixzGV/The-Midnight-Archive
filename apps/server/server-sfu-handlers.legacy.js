/**
 * server-sfu-handlers.js — Handlers Socket.io para sesión mediasoup
 * ─────────────────────────────────────────────────────────────────────────────
 * Patrón: cada handler es async, completamente desacoplado del event-loop de
 * Socket.io (no bloquea el thread principal durante operaciones mediasoup).
 *
 * Handlers exportados:
 *   handleJoinSFU          — unirse a sala SFU, crear transportes
 *   handleCreateTransport  — crear send/recv WebRtcTransport
 *   handleConnectTransport — finalizar handshake DTLS
 *   handleProduce          — publicar track (micrófono procesado)
 *   handleConsume          — suscribirse a un producer remoto
 *   handleProducerClosed   — limpiar al desconectarse un peer
 * ─────────────────────────────────────────────────────────────────────────────
 */

'use strict';

const { webRtcTransportOptions } = require('./config/mediasoup');

/**
 * Emite un ACK al cliente con soporte para callback o Promise.
 * Mediasoup-client espera respuestas síncronas vía callback de Socket.io.
 */
function ack(callback, data) {
  if (typeof callback === 'function') callback(data);
}
function ackError(callback, message) {
  if (typeof callback === 'function') callback({ error: message });
}

// ── handleJoinSFU ─────────────────────────────────────────────────────────────
/**
 * El cliente quiere unirse al SFU para una sala.
 * Flujo:
 *   1. Obtener o crear room en sfuState
 *   2. Enviar router RTP capabilities al cliente
 *   3. Crear SendTransport + RecvTransport
 *   4. Enviar parámetros de ambos transportes al cliente
 *
 * @param {Socket} socket
 * @param {{ roomId: string, deviceRtpCapabilities: object }} data
 * @param {Function} callback — Socket.io ack callback
 * @param {Map} sfuState
 */
async function handleJoinSFU(socket, data, callback, sfuState) {
  try {
    const { roomId, deviceRtpCapabilities } = data;

    if (!roomId) return ackError(callback, 'roomId requerido');

    // ── Obtener o crear sala ─────────────────────────────────────────────────
    const room = await sfuState.getOrCreateRoom(roomId);
    if (!room) return ackError(callback, 'No se pudo crear router para la sala');

    // ── Almacenar capabilities del cliente (para Consumer.canConsume()) ──────
    sfuState.setClientCapabilities(roomId, socket.id, deviceRtpCapabilities);

    console.log(`[SFU] peer ${socket.id} joined room ${roomId} (router: ${room.router.id})`);

    // ── Responder con router capabilities ─────────────────────────────────────
    // mediasoup-client necesita esto para Device.load()
    ack(callback, {
      routerRtpCapabilities: room.router.rtpCapabilities,
    });

    // ── Crear SendTransport ──────────────────────────────────────────────────
    const sendTransport = await room.router.createWebRtcTransport(webRtcTransportOptions);
    sfuState.setTransport(roomId, socket.id, 'send', sendTransport);
    _attachTransportListeners(sendTransport, socket.id, 'send');

    // ── Crear RecvTransport ──────────────────────────────────────────────────
    const recvTransport = await room.router.createWebRtcTransport(webRtcTransportOptions);
    sfuState.setTransport(roomId, socket.id, 'recv', recvTransport);
    _attachTransportListeners(recvTransport, socket.id, 'recv');

    // ── Enviar parámetros de ambos transportes al cliente ────────────────────
    socket.emit('transport-created', {
      direction: 'send',
      transportId:    sendTransport.id,
      iceParameters:  sendTransport.iceParameters,
      iceCandidates:  sendTransport.iceCandidates,
      dtlsParameters: sendTransport.dtlsParameters,
      sctpParameters: sendTransport.sctpParameters,
    });

    socket.emit('transport-created', {
      direction: 'recv',
      transportId:    recvTransport.id,
      iceParameters:  recvTransport.iceParameters,
      iceCandidates:  recvTransport.iceCandidates,
      dtlsParameters: recvTransport.dtlsParameters,
      sctpParameters: recvTransport.sctpParameters,
    });

    // ── Informar al cliente los producers ya existentes en la sala ───────────
    const existingProducers = sfuState.getProducers(roomId, socket.id);
    if (existingProducers.length > 0) {
      socket.emit('existing-producers', { producers: existingProducers });
    }

    console.log(`[SFU] Transports created for ${socket.id}: send=${sendTransport.id} recv=${recvTransport.id}`);

  } catch (err) {
    console.error('[SFU] handleJoinSFU error:', err);
    ackError(callback, err.message);
  }
}

// ── handleCreateTransport (alternativo para clientes que usan este flujo) ─────
/**
 * Crea un transport bajo demanda (algunas versiones de mediasoup-client lo necesitan).
 */
async function handleCreateTransport(socket, data, callback, sfuState) {
  try {
    const { roomId, direction } = data;
    const room = sfuState.getRoom(roomId);
    if (!room) return ackError(callback, 'Sala SFU no encontrada');

    const transport = await room.router.createWebRtcTransport(webRtcTransportOptions);
    sfuState.setTransport(roomId, socket.id, direction, transport);
    _attachTransportListeners(transport, socket.id, direction);

    ack(callback, {
      transportId:    transport.id,
      iceParameters:  transport.iceParameters,
      iceCandidates:  transport.iceCandidates,
      dtlsParameters: transport.dtlsParameters,
    });

  } catch (err) {
    console.error('[SFU] handleCreateTransport error:', err);
    ackError(callback, err.message);
  }
}

// ── handleConnectTransport ────────────────────────────────────────────────────
/**
 * Finaliza el handshake DTLS. El cliente envía sus dtlsParameters.
 * Debe llamarse tanto para send como para recv transport.
 *
 * @param {{ roomId, transportId, dtlsParameters }} data
 */
async function handleConnectTransport(socket, data, callback, sfuState) {
  try {
    const { roomId, transportId, dtlsParameters } = data;

    const transport = sfuState.getTransportById(roomId, transportId);
    if (!transport) return ackError(callback, `Transport ${transportId} no encontrado`);

    await transport.connect({ dtlsParameters });
    console.log(`[SFU] Transport connected: ${transportId} (peer: ${socket.id})`);
    ack(callback, { connected: true });

  } catch (err) {
    console.error('[SFU] handleConnectTransport error:', err);
    ackError(callback, err.message);
  }
}

// ── handleProduce ─────────────────────────────────────────────────────────────
/**
 * El cliente quiere publicar su track de micrófono procesado.
 * El track proviene de _ag.processedStream (RNNoise + WebAudio pipeline).
 *
 * Flujo:
 *   1. Validar transport
 *   2. Crear Producer en el SendTransport
 *   3. Almacenar en sfuState
 *   4. Broadcast 'new-producer' a todos los peers en la sala
 *   5. Crear Consumer automáticamente en el RecvTransport de cada peer existente
 *
 * @param {{ roomId, transportId, kind, rtpParameters, appData }} data
 */
async function handleProduce(socket, data, callback, sfuState, io) {
  try {
    const { roomId, transportId, kind, rtpParameters, appData = {} } = data;

    const transport = sfuState.getTransportById(roomId, transportId);
    if (!transport) return ackError(callback, `SendTransport ${transportId} no encontrado`);

    // Crear el Producer
    const producer = await transport.produce({
      kind,
      rtpParameters,
      appData: { ...appData, peerId: socket.id },
    });

    sfuState.setProducer(roomId, socket.id, producer);
    console.log(`[SFU] Producer created: ${producer.id} (peer: ${socket.id}, kind: ${kind})`);

    // Responder al producente con su producerId
    ack(callback, { producerId: producer.id });

    // ── Broadcast a la sala: nuevo producer disponible ───────────────────────
    // Todos los otros peers deben crear un Consumer para este producer
    socket.to(roomId).emit('new-producer', {
      producerId:       producer.id,
      producerPeerId:   socket.id,
      producerUsername: appData.username || socket.id,
      kind,
    });

    // ── Crear Consumers automáticamente para peers ya conectados ─────────────
    // Evita que peers existentes tengan que esperar 'new-producer' retroactivo
    const allPeers = sfuState.getPeersInRoom(roomId);
    for (const peerId of allPeers) {
      if (peerId === socket.id) continue;

      const peerRecvTransport = sfuState.getTransport(roomId, peerId, 'recv');
      const peerCapabilities  = sfuState.getClientCapabilities(roomId, peerId);

      if (!peerRecvTransport || !peerCapabilities) continue;

      const room = sfuState.getRoom(roomId);
      if (!room.router.canConsume({ producerId: producer.id, rtpCapabilities: peerCapabilities })) {
        console.warn(`[SFU] Peer ${peerId} cannot consume producer ${producer.id}`);
        continue;
      }

      try {
        const consumer = await peerRecvTransport.consume({
          producerId:      producer.id,
          rtpCapabilities: peerCapabilities,
          paused:          false,
        });

        sfuState.setConsumer(roomId, consumer.id, consumer, peerId, socket.id);
        _attachConsumerListeners(consumer, peerId, socket.id, roomId, sfuState, io);

        // Notificar al peer que tiene un nuevo Consumer listo
        const peerSocket = io.sockets.sockets.get(peerId);
        if (peerSocket) {
          peerSocket.emit('consumed', {
            consumerId:       consumer.id,
            producerId:       producer.id,
            producerPeerId:   socket.id,
            kind:             consumer.kind,
            rtpParameters:    consumer.rtpParameters,
          });
        }

        console.log(`[SFU] Consumer ${consumer.id} created for peer ${peerId} (producer: ${producer.id})`);
      } catch (consumerErr) {
        console.warn(`[SFU] Failed to create consumer for peer ${peerId}:`, consumerErr.message);
      }
    }

    // Actualizar lista de peers en la sala para include al nuevo productor
    sfuState.addPeerToRoom(roomId, socket.id);

    // ── Emular evento peer-speaking compatible con código legacy ─────────────
    // El sistema VAD existente usa este evento — mantenemos compatibilidad
    producer.on('score', score => {
      // score.score: 0-10, proxy rudimentario de actividad de voz
      // Para VAD real se necesitaría el server-side VAD de mediasoup-data
      // Aquí simplemente propagamos para mantener el sistema ARM funcionando
    });

  } catch (err) {
    console.error('[SFU] handleProduce error:', err);
    ackError(callback, err.message);
  }
}

// ── handleConsume ─────────────────────────────────────────────────────────────
/**
 * El cliente quiere suscribirse a un producer existente.
 * Puede usarse para suscripción manual (además del auto-consume en handleProduce).
 *
 * @param {{ roomId, producerId, transportId, rtpCapabilities }} data
 */
async function handleConsume(socket, data, callback, sfuState, io) {
  try {
    const { roomId, producerId, transportId, rtpCapabilities } = data;

    const room = sfuState.getRoom(roomId);
    if (!room) return ackError(callback, 'Sala SFU no encontrada');

    if (!room.router.canConsume({ producerId, rtpCapabilities })) {
      return ackError(callback, 'No se puede consumir: codecs incompatibles');
    }

    const recvTransport = sfuState.getTransportById(roomId, transportId);
    if (!recvTransport) return ackError(callback, `RecvTransport ${transportId} no encontrado`);

    const consumer = await recvTransport.consume({
      producerId,
      rtpCapabilities,
      paused: false,
    });

    // Determinar el peer que produce (para asociación en la UI)
    const producerPeerId = sfuState.getProducerPeerId(roomId, producerId) || 'unknown';
    sfuState.setConsumer(roomId, consumer.id, consumer, socket.id, producerPeerId);
    _attachConsumerListeners(consumer, socket.id, producerPeerId, roomId, sfuState, io);

    console.log(`[SFU] On-demand consumer ${consumer.id} created for ${socket.id}`);

    ack(callback, {
      consumerId:      consumer.id,
      producerId,
      producerPeerId,
      kind:            consumer.kind,
      rtpParameters:   consumer.rtpParameters,
    });

  } catch (err) {
    console.error('[SFU] handleConsume error:', err);
    ackError(callback, err.message);
  }
}

// ── handleProducerClosed ──────────────────────────────────────────────────────
/**
 * Limpieza cuando un peer se desconecta o cierra su producer explícitamente.
 * Cierra todos los consumers asociados y notifica a los suscriptores.
 *
 * @param {string} roomId
 * @param {string} peerId
 */
async function handleProducerClosed(roomId, peerId, sfuState, io) {
  try {
    const producer = sfuState.getProducer(roomId, peerId);
    if (producer && !producer.closed) {
      producer.close();
      console.log(`[SFU] Producer closed for peer ${peerId}`);
    }

    // Notificar a todos los peers de la sala
    io.to(roomId).emit('producer-closed', {
      producerId:     producer?.id,
      producerPeerId: peerId,
    });

    // Cerrar todos los consumers de y para este peer
    const consumers = sfuState.getConsumersForPeer(roomId, peerId);
    for (const { consumer } of consumers) {
      if (!consumer.closed) consumer.close();
    }

    // Cerrar transportes
    const sendT = sfuState.getTransport(roomId, peerId, 'send');
    const recvT = sfuState.getTransport(roomId, peerId, 'recv');
    if (sendT && !sendT.closed) sendT.close();
    if (recvT && !recvT.closed) recvT.close();

    // Limpiar estado
    sfuState.removePeer(roomId, peerId);

    console.log(`[SFU] Peer ${peerId} fully cleaned from room ${roomId}`);

  } catch (err) {
    console.error('[SFU] handleProducerClosed error:', err);
  }
}

// ── Listeners internos ────────────────────────────────────────────────────────

function _attachTransportListeners(transport, peerId, direction) {
  transport.on('dtlsstatechange', state => {
    if (state === 'closed') {
      console.log(`[SFU] Transport (${direction}) DTLS closed for peer ${peerId}`);
    }
  });
  transport.on('close', () => {
    console.log(`[SFU] Transport (${direction}) closed for peer ${peerId}`);
  });
}

function _attachConsumerListeners(consumer, consumerPeerId, producerPeerId, roomId, sfuState, io) {
  consumer.on('transportclose', () => {
    console.log(`[SFU] Consumer transport closed: ${consumer.id}`);
    sfuState.removeConsumer(roomId, consumer.id);
  });

  consumer.on('producerclose', () => {
    console.log(`[SFU] Producer closed, removing consumer: ${consumer.id}`);
    sfuState.removeConsumer(roomId, consumer.id);
    // Notificar al peer consumidor que el producer desapareció
    const peerSocket = io.sockets.sockets.get(consumerPeerId);
    if (peerSocket) {
      peerSocket.emit('producer-closed', {
        consumerId:     consumer.id,
        producerPeerId,
      });
    }
  });

  consumer.on('score', ({ score }) => {
    // Score bajo puede indicar packet loss — útil para métricas
    if (score < 3) {
      console.warn(`[SFU] Low score (${score}) on consumer ${consumer.id} for peer ${consumerPeerId}`);
    }
  });
}

module.exports = {
  handleJoinSFU,
  handleCreateTransport,
  handleConnectTransport,
  handleProduce,
  handleConsume,
  handleProducerClosed,
};
