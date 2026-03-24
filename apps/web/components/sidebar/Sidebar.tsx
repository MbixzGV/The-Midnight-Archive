'use client';
import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Volume2, Users, MessageSquare, UserCheck, Shield } from 'lucide-react';
import { cn }            from '@/lib/utils';
import { useUIStore }    from '@/stores/useUIStore';
import { useAuthStore }  from '@/stores/useAuthStore';
import { RoomList }      from './RoomList';
import { OnlineList }    from './OnlineList';
import { DMList }        from './DMList';
import { FriendsPanel }  from './FriendsPanel';
import { MusicPlayer }   from './MusicPlayer';
import { UserFooter }    from './UserFooter';

type Tab = 'rooms' | 'online' | 'dms' | 'friends';

const TABS: { id: Tab; icon: typeof Volume2; label: string }[] = [
  { id: 'rooms',   icon: Volume2,       label: 'Canales'  },
  { id: 'online',  icon: Users,         label: 'En línea' },
  { id: 'dms',     icon: MessageSquare, label: 'DMs'      },
  { id: 'friends', icon: UserCheck,     label: 'Amigos'   },
];

export function Sidebar() {
  const { sidebarOpen }     = useUIStore();
  const { user }            = useAuthStore();
  const [activeTab, setTab] = useState<Tab>('rooms');

  const isAdmin = user?.role === 'admin';

  return (
    <motion.aside
      animate={{ width: sidebarOpen ? 240 : 0, opacity: sidebarOpen ? 1 : 0 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      className="flex flex-col h-full overflow-hidden border-r border-white/8 bg-black/30 backdrop-blur-xl shrink-0"
    >
      {/* Server header */}
      <div className="px-4 py-3 border-b border-white/8 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-xl bg-[hsl(var(--accent)/0.2)] border border-[hsl(var(--accent)/0.3)] flex items-center justify-center shrink-0">
            <span className="text-[hsl(var(--accent))] text-sm leading-none">🌙</span>
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-white/90 leading-tight truncate">The Midnight Archive</p>
            <p className="text-[10px] text-white/30">Comunidad Chilena</p>
          </div>
          {isAdmin && (
            <a href="/admin"
              className="ml-auto p-1 rounded-lg text-yellow-400/60 hover:text-yellow-400 hover:bg-yellow-400/10 transition-all shrink-0"
              title="Panel Admin"
            >
              <Shield size={13} />
            </a>
          )}
        </div>
      </div>

      {/* Tab bar */}
      <div className="flex border-b border-white/8 shrink-0">
        {TABS.map(({ id, icon: Icon, label }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            title={label}
            className={cn(
              'flex-1 flex items-center justify-center py-2 transition-all relative',
              activeTab === id ? 'text-[hsl(var(--accent))]' : 'text-white/30 hover:text-white/60'
            )}
          >
            <Icon size={14} />
            {activeTab === id && (
              <motion.span
                layoutId="tab-indicator"
                className="absolute bottom-0 left-[15%] right-[15%] h-px bg-[hsl(var(--accent))]"
              />
            )}
          </button>
        ))}
      </div>

      {/* Panel content */}
      <div className="flex-1 overflow-y-auto min-h-0 py-2">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.18 }}
          >
            {activeTab === 'rooms'   && <RoomList />}
            {activeTab === 'online'  && <OnlineList />}
            {activeTab === 'dms'     && <DMList />}
            {activeTab === 'friends' && <FriendsPanel />}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Bot Aria */}
      <MusicPlayer />

      {/* User footer */}
      <UserFooter />
    </motion.aside>
  );
}
