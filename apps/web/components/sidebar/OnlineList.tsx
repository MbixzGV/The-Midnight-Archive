'use client';
import { useUserStore }  from '@/stores/useUserStore';
import { useAuthStore }  from '@/stores/useAuthStore';
import { ROLE_INFO }     from '@/lib/types';
import { cn }            from '@/lib/utils';

export function OnlineList() {
  const { onlineList }  = useUserStore();
  const { user }        = useAuthStore();

  return (
    <div className="px-2 pb-2">
      <div className="px-1 py-1.5 mb-1">
        <span className="text-[10px] font-semibold text-white/30 uppercase tracking-widest">
          En línea — {onlineList.length}
        </span>
      </div>
      <div className="space-y-0.5">
        {onlineList.map((u) => {
          const roleInfo = ROLE_INFO[u.role] || ROLE_INFO.member;
          const isMe = u.username === user?.username;
          return (
            <div key={u.username}
              className={cn(
                'flex items-center gap-2 px-2 py-1.5 rounded-xl transition-all',
                isMe ? 'opacity-70' : 'hover:bg-white/5 cursor-pointer'
              )}
            >
              {/* Avatar */}
              <div className="relative shrink-0">
                <div
                  className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold overflow-hidden"
                  style={{ background: `${u.color}22`, color: u.color }}
                >
                  {u.avatar
                    ? <img src={u.avatar} alt={u.username} className="w-full h-full object-cover" />
                    : u.username[0]?.toUpperCase()
                  }
                </div>
                {/* Online dot */}
                <span className="absolute bottom-0 right-0 w-2 h-2 rounded-full bg-green-500 border border-black" />
              </div>
              {/* Name */}
              <div className="flex-1 min-w-0">
                <p className="text-xs font-medium truncate" style={{ color: u.color }}>
                  {u.username}{isMe ? ' (tú)' : ''}
                </p>
                <p className="text-[10px] text-white/30 truncate">
                  {roleInfo.badge} {roleInfo.label}
                </p>
              </div>
              {/* Room indicator */}
              {u.currentRoom && (
                <span className="text-[10px] text-white/20 shrink-0">{u.currentRoom}</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
