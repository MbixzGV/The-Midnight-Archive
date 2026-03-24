'use client';
/**
 * P2P WebRTC fallback usando simple-peer.
 * Se activa cuando el SFU (Mediasoup) no está disponible.
 * Replica exactamente la lógica de offer/answer/ice-candidate del server.js v7.8.
 */
import { useEffect, useRef, useCallback } from 'react';
import SimplePeer, { type Instance } from 'simple-peer';
import { useSocket }     from './useSocket';
import { useVoiceStore } from '@/stores/useVoiceStore';
import { useAuthStore }  from '@/stores/useAuthStore';
import { ICE_SERVERS }   from '@/lib/constants';

interface PeerMap {
  [peerId: string]: Instance;
}

export function useWebRTCPeer(enabled: boolean) {
  const { socket }         = useSocket();
  const { user }           = useAuthStore();
  const voiceStore         = useVoiceStore();
  const peersRef           = useRef<PeerMap>({});
  const localStreamRef     = useRef<MediaStream | null>(null);

  // ── Clean up all peers ────────────────────────────────────────────────
  const destroyAll = useCallback(() => {
    Object.values(peersRef.current).forEach((p) => p.destroy());
    peersRef.current = {};
  }, []);

  // ── Create a peer connection ──────────────────────────────────────────
  const createPeer = useCallback((
    peerId: string,
    initiator: boolean,
    stream: MediaStream,
  ): Instance => {
    const peer = new SimplePeer({
      initiator,
      stream,
      config: { iceServers: ICE_SERVERS as RTCIceServer[] },
      trickle: true,
    });

    peer.on('signal', (signal) => {
      if (!socket || !user) return;
      if (signal.type === 'offer') {
        socket.emit('offer', { to: peerId, offer: signal });
      } else if (signal.type === 'answer') {
        socket.emit('answer', { to: peerId, answer: signal });
      } else {
        // ICE candidate
        socket.emit('ice-candidate', { to: peerId, candidate: signal });
      }
    });

    peer.on('stream', (remoteStream: MediaStream) => {
      voiceStore.addPeer(peerId, {
        username: peerId, color: '#5b8cff', avatar: null,
        stream: remoteStream, muted: false, deafened: false,
        speaking: false, sharing: false,
      });
    });

    peer.on('close', () => {
      voiceStore.removePeer(peerId);
      delete peersRef.current[peerId];
    });

    peer.on('error', (err) => {
      console.warn(`[P2P] peer ${peerId} error:`, err.message);
      peer.destroy();
      delete peersRef.current[peerId];
    });

    peersRef.current[peerId] = peer;
    return peer;
  }, [socket, user, voiceStore]);

  // ── Socket signaling listeners ────────────────────────────────────────
  useEffect(() => {
    if (!enabled || !socket || !localStreamRef.current) return;

    const onOffer = ({ from, offer }: any) => {
      const stream = localStreamRef.current;
      if (!stream) return;
      const peer = createPeer(from, false, stream);
      peer.signal(offer);
    };

    const onAnswer = ({ from, answer }: any) => {
      peersRef.current[from]?.signal(answer);
    };

    const onIce = ({ from, candidate }: any) => {
      peersRef.current[from]?.signal(candidate);
    };

    const onPeerLeft = ({ socketId }: any) => {
      peersRef.current[socketId]?.destroy();
      delete peersRef.current[socketId];
      voiceStore.removePeer(socketId);
    };

    socket.on('offer',          onOffer);
    socket.on('answer',         onAnswer);
    socket.on('ice-candidate',  onIce);
    socket.on('peer-left-room', onPeerLeft);

    return () => {
      socket.off('offer',          onOffer);
      socket.off('answer',         onAnswer);
      socket.off('ice-candidate',  onIce);
      socket.off('peer-left-room', onPeerLeft);
    };
  }, [enabled, socket, createPeer, voiceStore]);

  // ── Public API ────────────────────────────────────────────────────────
  const startWithStream = useCallback((
    stream: MediaStream,
    existingPeerIds: string[],
  ) => {
    localStreamRef.current = stream;
    // Initiate connections to all existing peers
    existingPeerIds.forEach((peerId) => {
      if (!peersRef.current[peerId]) {
        createPeer(peerId, true, stream);
      }
    });
  }, [createPeer]);

  const setMuted = useCallback((muted: boolean) => {
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !muted;
    });
  }, []);

  return { startWithStream, setMuted, destroyAll };
}
