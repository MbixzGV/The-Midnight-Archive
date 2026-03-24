'use client';
import { useRef, useCallback } from 'react';
import { Device, type Transport, type Producer, type Consumer } from 'mediasoup-client';
import { useSocket }     from './useSocket';
import { useVoiceStore } from '@/stores/useVoiceStore';
import { OPUS_CODEC_OPTIONS } from '@/lib/constants';

interface SFUState {
  device:         Device | null;
  sendTransport:  Transport | null;
  recvTransport:  Transport | null;
  producer:       Producer | null;
  consumers:      Map<string, Consumer>;
}

export function useMediasoup(roomId: string | null) {
  const { socket, isConnected } = useSocket();
  const stateRef  = useRef<SFUState>({
    device: null, sendTransport: null, recvTransport: null,
    producer: null, consumers: new Map(),
  });
  const voiceStore = useVoiceStore();

  const consume = useCallback(async (producerId: string, peerId: string) => {
    const { device, recvTransport } = stateRef.current;
    if (!device || !recvTransport || !socket) return;
    try {
      if (!device.canConsume({ producerId, rtpCapabilities: device.rtpCapabilities })) return;
      const { consumerId, rtpParameters } = await socket.emitWithAck('consume', {
        roomId, transportId: recvTransport.id, producerId,
        rtpCapabilities: device.rtpCapabilities,
      });
      const consumer = await recvTransport.consume({
        id: consumerId, producerId, kind: 'audio', rtpParameters,
      });
      stateRef.current.consumers.set(peerId, consumer);
      const stream = new MediaStream([consumer.track]);
      voiceStore.addPeer(peerId, {
        username: peerId, color: '#5b8cff', avatar: null,
        stream, muted: false, deafened: false, speaking: false, sharing: false,
      });
      await socket.emitWithAck('resume-consumer', { consumerId });
      await consumer.resume();
    } catch (e) {
      console.error('[Mediasoup] consume failed:', e);
    }
  }, [socket, roomId, voiceStore]);

  const join = useCallback(async (processedStream: MediaStream): Promise<boolean> => {
    if (!socket || !roomId || !isConnected) return false;
    try {
      const device = new Device();
      const { rtpCapabilities, sendTransportParams, recvTransportParams } =
        await socket.emitWithAck('join-sfu', { roomId });

      await device.load({ routerRtpCapabilities: rtpCapabilities });
      stateRef.current.device = device;

      const sendTransport = device.createSendTransport(sendTransportParams);
      const recvTransport = device.createRecvTransport(recvTransportParams);
      stateRef.current.sendTransport = sendTransport;
      stateRef.current.recvTransport = recvTransport;

      sendTransport.on('connect', async ({ dtlsParameters }, callback, errback) => {
        try {
          await socket.emitWithAck('connect-transport', {
            roomId, transportId: sendTransport.id, dtlsParameters,
          });
          callback();
        } catch (e) { errback(e as Error); }
      });

      sendTransport.on('produce', async ({ kind, rtpParameters, appData }, callback, errback) => {
        try {
          const { producerId } = await socket.emitWithAck('produce', {
            roomId, transportId: sendTransport.id, kind, rtpParameters, appData,
          });
          callback({ id: producerId });
        } catch (e) { errback(e as Error); }
      });

      recvTransport.on('connect', async ({ dtlsParameters }, callback, errback) => {
        try {
          await socket.emitWithAck('connect-transport', {
            roomId, transportId: recvTransport.id, dtlsParameters,
          });
          callback();
        } catch (e) { errback(e as Error); }
      });

      // Producer de audio
      const audioTrack = processedStream.getAudioTracks()[0];
      if (audioTrack) {
        const producer = await sendTransport.produce({
          track:        audioTrack,
          codecOptions: OPUS_CODEC_OPTIONS,
          appData:      { mediaTag: 'audio' },
        });
        stateRef.current.producer = producer;
      }

      // Escuchar nuevos productores
      socket.on('new-producer', async ({ producerId, peerId }: any) => {
        await consume(producerId, peerId);
      });

      socket.on('producer-closed', ({ producerId, peerId }: any) => {
        const consumer = stateRef.current.consumers.get(peerId);
        if (consumer && consumer.producerId === producerId) {
          consumer.close();
          stateRef.current.consumers.delete(peerId);
          voiceStore.removePeer(peerId);
        }
      });

      // Consumir productores existentes
      const { existingProducers } = await socket.emitWithAck('get-producers', { roomId });
      for (const { producerId, peerId } of existingProducers) {
        await consume(producerId, peerId);
      }

      return true;
    } catch (e) {
      console.error('[Mediasoup] join failed:', e);
      return false;
    }
  }, [socket, roomId, isConnected, voiceStore, consume]);

  const leave = useCallback(() => {
    const { producer, consumers, sendTransport, recvTransport } = stateRef.current;
    producer?.close();
    consumers.forEach((c) => c.close());
    consumers.clear();
    sendTransport?.close();
    recvTransport?.close();
    socket?.off('new-producer');
    socket?.off('producer-closed');
    socket?.emit('leave-sfu', { roomId });
    stateRef.current = {
      device: null, sendTransport: null, recvTransport: null,
      producer: null, consumers: new Map(),
    };
  }, [socket, roomId]);

  const setMuted = useCallback((muted: boolean) => {
    const { producer } = stateRef.current;
    if (!producer) return;
    muted ? producer.pause() : producer.resume();
  }, []);

  return { join, leave, setMuted };
}
