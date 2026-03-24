'use client';
import { useEffect, useState, useCallback } from 'react';
import { useParams }        from 'next/navigation';
import { Hash }             from 'lucide-react';
import { useSocket }        from '@/hooks/useSocket';
import { useVoiceStore }    from '@/stores/useVoiceStore';
import { useAuthStore }     from '@/stores/useAuthStore';
import { useMediasoup }     from '@/hooks/useMediasoup';
import { useWebRTCPeer }    from '@/hooks/useWebRTCPeer';
import { useAudioProcessing }  from '@/hooks/useAudioProcessing';
import { useVoiceActivity }    from '@/hooks/useVoiceActivity';
import { VoiceGrid }        from '@/components/voice/VoiceGrid';
import { ControlsBar }      from '@/components/voice/ControlsBar';
import { MessageList }      from '@/components/chat/MessageList';
import { MessageInput }     from '@/components/chat/MessageInput';
import { useUIStore }       from '@/stores/useUIStore';
import { useChat }          from '@/hooks/useChat';

const SYSTEM_ROOMS = ['void', 'archive', 'depths', 'static'];

export default function RoomPage() {
  const params  = useParams<{ id: string }>();
  const roomId  = params.id;

  const { user }                          = useAuthStore();
  const { joinRoom, leaveRoom, sendRoom } = useSocket();
  const voiceStore                        = useVoiceStore();
  const { addToast }                      = useUIStore();

  const [inVoice, setInVoice] = useState(false);
  const [loading, setLoading] = useState(false);
  const [usingSFU, setUsingSFU] = useState(false);

  const audioProc = useAudioProcessing();
  const mediasoup = useMediasoup(inVoice && usingSFU ? roomId : null);
  const p2p       = useWebRTCPeer(inVoice && !usingSFU);

  // VAD — broadcasts "speaking" via socket
  useVoiceActivity({ getVADLevel: audioProc.getVADLevel, enabled: inVoice });

  // Chat via TanStack Query
  const { messages, sendMessage, channelKey } = useChat({ type: 'room', roomId });

  // Join room on mount (for chat + presence)
  useEffect(() => {
    joinRoom(roomId);
    return () => { leaveRoom(); };
  }, [roomId]); // eslint-disable-line

  const handleJoinVoice = useCallback(async () => {
    if (inVoice || loading) return;
    setLoading(true);
    try {
      const rawStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, sampleRate: 48000 },
        video: false,
      });
      const processed = await audioProc.init(rawStream);
      voiceStore.joinRoom(roomId);
      setInVoice(true);

      // Try SFU first, fall back to P2P
      const sfuOk = await mediasoup.join(processed);
      if (sfuOk) {
        setUsingSFU(true);
        voiceStore.setSfuAvailable(true);
      } else {
        // P2P fallback — signal existing peers
        setUsingSFU(false);
        voiceStore.setSfuAvailable(false);
        const onlinePeers = voiceStore.peers;
        p2p.startWithStream(processed, Array.from(onlinePeers.keys()));
        addToast('SFU no disponible, usando P2P', 'info');
      }
    } catch (e) {
      addToast('No se pudo acceder al micrófono', 'error');
      setInVoice(false);
    } finally {
      setLoading(false);
    }
  }, [inVoice, loading, roomId, audioProc, mediasoup, p2p, voiceStore, addToast]);

  const handleLeaveVoice = useCallback(() => {
    if (usingSFU) mediasoup.leave();
    else          p2p.destroyAll();
    audioProc.destroy();
    voiceStore.leaveRoom();
    setInVoice(false);
    setUsingSFU(false);
  }, [usingSFU, mediasoup, p2p, audioProc, voiceStore]);

  const handleSend = useCallback((payload: any) => {
    sendRoom(roomId, payload);
  }, [sendRoom, roomId]);

  const isSystem = SYSTEM_ROOMS.includes(roomId);

  return (
    <div className="flex h-full">
      {/* ── Voice panel ──────────────────────────────────────────────── */}
      <div className="flex flex-col w-56 shrink-0 border-r border-white/8 bg-black/10">
        {/* Room header */}
        <div className="flex items-center gap-2 px-3 py-3 border-b border-white/8">
          <div className="w-6 h-6 rounded-lg bg-[hsl(var(--accent)/0.15)] flex items-center justify-center">
            <span className="text-[hsl(var(--accent))] text-xs">🔊</span>
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white/80 truncate">{roomId}</p>
            {inVoice && (
              <p className="text-[9px] text-white/30">{usingSFU ? 'SFU' : 'P2P'}</p>
            )}
          </div>
          {isSystem && (
            <span className="ml-auto text-[9px] text-white/20 bg-white/5 border border-white/8 px-1.5 py-0.5 rounded shrink-0">
              sistema
            </span>
          )}
        </div>

        {/* Peer grid or join prompt */}
        {inVoice ? (
          <>
            <VoiceGrid />
            <ControlsBar onLeave={handleLeaveVoice} />
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 p-4">
            <p className="text-xs text-white/25 text-center">Únete al canal de voz</p>
            <button
              onClick={handleJoinVoice}
              disabled={loading}
              className="px-4 py-2 rounded-xl bg-[hsl(var(--accent)/0.2)] border border-[hsl(var(--accent)/0.35)] text-[hsl(var(--accent))] text-sm hover:bg-[hsl(var(--accent)/0.3)] transition-all disabled:opacity-40 flex items-center gap-2"
            >
              {loading && (
                <span className="w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" />
              )}
              {loading ? 'Conectando…' : '🎙 Unirse'}
            </button>
          </div>
        )}
      </div>

      {/* ── Chat panel ───────────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Chat header */}
        <div className="flex items-center gap-2 px-4 py-3 border-b border-white/8 shrink-0">
          <Hash size={14} className="text-white/40 shrink-0" />
          <span className="text-sm font-semibold text-white/70">{roomId}</span>
        </div>

        <MessageList type="room" channelKey={channelKey} roomId={roomId} />
        <MessageInput
          channelKey={channelKey}
          placeholder={`Mensaje en #${roomId}`}
          onSend={handleSend}
        />
      </div>
    </div>
  );
}
