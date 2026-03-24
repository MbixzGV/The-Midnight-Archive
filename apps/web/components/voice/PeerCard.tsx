'use client';
import { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { Mic, MicOff, HeadphoneOff, Monitor } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Peer } from '@/lib/types';

interface PeerCardProps {
  peer:      Peer;
  isSelf?:   boolean;
}

export function PeerCard({ peer, isSelf }: PeerCardProps) {
  const audioRef = useRef<HTMLAudioElement>(null);

  // Attach remote stream to <audio> element
  useEffect(() => {
    if (!audioRef.current || isSelf || !peer.stream) return;
    audioRef.current.srcObject = peer.stream;
    audioRef.current.play().catch(() => {});
  }, [peer.stream, isSelf]);

  return (
    <motion.div
      layout
      className={cn(
        'relative flex flex-col items-center justify-center gap-2 p-3 rounded-2xl border transition-all duration-300',
        peer.speaking
          ? 'bg-[hsl(var(--accent)/0.1)] border-[hsl(var(--accent)/0.4)] shadow-[0_0_20px_hsl(var(--accent)/0.15)]'
          : 'bg-white/4 border-white/8',
        isSelf && 'opacity-80'
      )}
      animate={peer.speaking ? { scale: [1, 1.015, 1] } : { scale: 1 }}
      transition={{ duration: 0.4, repeat: peer.speaking ? Infinity : 0 }}
    >
      {!isSelf && <audio ref={audioRef} hidden autoPlay />}

      {/* Avatar */}
      <div
        className={cn(
          'w-12 h-12 rounded-full flex items-center justify-center text-xl font-bold border-2 transition-all',
          peer.speaking ? 'border-[hsl(var(--accent))]' : 'border-white/10'
        )}
        style={{
          background: `linear-gradient(135deg, ${peer.color}22, ${peer.color}44)`,
          color: peer.color,
        }}
      >
        {peer.avatar
          ? <img src={peer.avatar} alt={peer.username} className="w-full h-full object-cover rounded-full" />
          : peer.username[0]?.toUpperCase()
        }
      </div>

      {/* Username */}
      <span className="text-xs font-medium text-white/80 truncate max-w-[96px]">
        {isSelf ? `${peer.username} (tú)` : peer.username}
      </span>

      {/* Status icons */}
      <div className="flex items-center gap-1">
        {peer.muted && (
          <span className="w-5 h-5 rounded-full bg-red-500/20 border border-red-500/40 flex items-center justify-center">
            <MicOff size={10} className="text-red-400" />
          </span>
        )}
        {peer.deafened && (
          <span className="w-5 h-5 rounded-full bg-red-500/20 border border-red-500/40 flex items-center justify-center">
            <HeadphoneOff size={10} className="text-red-400" />
          </span>
        )}
        {peer.sharing && (
          <span className="w-5 h-5 rounded-full bg-[hsl(var(--accent)/0.2)] border border-[hsl(var(--accent)/0.4)] flex items-center justify-center">
            <Monitor size={10} className="text-[hsl(var(--accent))]" />
          </span>
        )}
      </div>
    </motion.div>
  );
}
