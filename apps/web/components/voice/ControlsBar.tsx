'use client';
import { Mic, MicOff, Headphones, HeadphoneOff, Monitor, MonitorOff, PhoneOff, Settings } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useVoiceStore }      from '@/stores/useVoiceStore';
import { useSocket }          from '@/hooks/useSocket';
import { useScreenShare }     from '@/hooks/useScreenShare';
import { GlassTooltip }       from '@/components/glass/GlassTooltip';

interface ControlsBarProps {
  onLeave: () => void;
}

export function ControlsBar({ onLeave }: ControlsBarProps) {
  const { isMuted, isDeafened, setMuted, setDeafened } = useVoiceStore();
  const { toggleMute, toggleDeafen }                   = useSocket();
  const { startShare, stopShare, isSharingScreen }     = useScreenShare();

  const handleMute = () => {
    const next = !isMuted;
    setMuted(next);
    toggleMute(next);
  };

  const handleDeafen = () => {
    const next = !isDeafened;
    setDeafened(next);
    toggleDeafen(next);
  };

  const handleScreen = () => {
    isSharingScreen ? stopShare() : startShare();
  };

  return (
    <div className="flex items-center justify-center gap-2 py-3 px-4 border-t border-white/8 bg-black/20">
      <GlassTooltip content={isMuted ? 'Activar micrófono' : 'Silenciar'}>
        <button
          onClick={handleMute}
          className={cn(
            'w-10 h-10 rounded-full border flex items-center justify-center transition-all',
            isMuted
              ? 'bg-red-500/20 border-red-500/40 text-red-400 hover:bg-red-500/30'
              : 'bg-white/8 border-white/10 text-white/70 hover:bg-white/14'
          )}
        >
          {isMuted ? <MicOff size={16} /> : <Mic size={16} />}
        </button>
      </GlassTooltip>

      <GlassTooltip content={isDeafened ? 'Dejar de ensordecerse' : 'Ensordecerse'}>
        <button
          onClick={handleDeafen}
          className={cn(
            'w-10 h-10 rounded-full border flex items-center justify-center transition-all',
            isDeafened
              ? 'bg-red-500/20 border-red-500/40 text-red-400 hover:bg-red-500/30'
              : 'bg-white/8 border-white/10 text-white/70 hover:bg-white/14'
          )}
        >
          {isDeafened ? <HeadphoneOff size={16} /> : <Headphones size={16} />}
        </button>
      </GlassTooltip>

      <GlassTooltip content={isSharingScreen ? 'Dejar de compartir' : 'Compartir pantalla'}>
        <button
          onClick={handleScreen}
          className={cn(
            'w-10 h-10 rounded-full border flex items-center justify-center transition-all',
            isSharingScreen
              ? 'bg-[hsl(var(--accent)/0.2)] border-[hsl(var(--accent)/0.4)] text-[hsl(var(--accent))] hover:bg-[hsl(var(--accent)/0.3)]'
              : 'bg-white/8 border-white/10 text-white/70 hover:bg-white/14'
          )}
        >
          {isSharingScreen ? <MonitorOff size={16} /> : <Monitor size={16} />}
        </button>
      </GlassTooltip>

      <GlassTooltip content="Salir del canal">
        <button
          onClick={onLeave}
          className="w-10 h-10 rounded-full border bg-red-500/15 border-red-500/30 text-red-400 hover:bg-red-500/25 flex items-center justify-center transition-all ml-2"
        >
          <PhoneOff size={16} />
        </button>
      </GlassTooltip>
    </div>
  );
}
