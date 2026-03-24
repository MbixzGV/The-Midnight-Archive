'use client';
import { Mic, MicOff, Settings, LogOut } from 'lucide-react';
import { useAuthStore }  from '@/stores/useAuthStore';
import { useVoiceStore } from '@/stores/useVoiceStore';
import { useSocket }     from '@/hooks/useSocket';
import { useUIStore }    from '@/stores/useUIStore';
import { ROLE_INFO }     from '@/lib/types';

export function UserFooter() {
  const { user, logout }              = useAuthStore();
  const { isMuted, setMuted }         = useVoiceStore();
  const { toggleMute }                = useSocket();
  const { openModal }                 = useUIStore();

  if (!user) return null;

  const roleInfo = ROLE_INFO[user.role];

  const handleMute = () => {
    const next = !isMuted;
    setMuted(next);
    toggleMute(next);
  };

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    logout();
  };

  return (
    <div className="flex items-center gap-2 px-3 py-2.5 border-t border-white/8 bg-black/20">
      {/* Avatar */}
      <div
        className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold shrink-0 overflow-hidden"
        style={{ background: `${user.color}22`, color: user.color }}
      >
        {user.avatar
          ? <img src={user.avatar} alt={user.username} className="w-full h-full object-cover" />
          : user.username[0]?.toUpperCase()
        }
      </div>

      {/* Name + role */}
      <div className="flex-1 min-w-0">
        <p className="text-xs font-semibold text-white/90 truncate" style={{ color: user.color }}>
          {user.username}
        </p>
        <p className="text-[10px] text-white/40">
          {roleInfo.badge} {roleInfo.label}
        </p>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-0.5 shrink-0">
        <button
          onClick={handleMute}
          className={`p-1.5 rounded-lg transition-all ${
            isMuted
              ? 'text-red-400 hover:bg-red-500/10'
              : 'text-white/40 hover:text-white/80 hover:bg-white/8'
          }`}
        >
          {isMuted ? <MicOff size={14} /> : <Mic size={14} />}
        </button>
        <button
          onClick={() => openModal('settings')}
          className="p-1.5 rounded-lg text-white/40 hover:text-white/80 hover:bg-white/8 transition-all"
        >
          <Settings size={14} />
        </button>
        <button
          onClick={handleLogout}
          className="p-1.5 rounded-lg text-white/40 hover:text-red-400 hover:bg-red-500/10 transition-all"
        >
          <LogOut size={14} />
        </button>
      </div>
    </div>
  );
}
