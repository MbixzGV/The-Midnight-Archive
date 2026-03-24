'use client';
import { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { MessageCircle, Circle } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn, dmKey }        from '@/lib/utils';
import { useAuthStore }     from '@/stores/useAuthStore';
import { useUserStore }     from '@/stores/useUserStore';
import { useChatStore }     from '@/stores/useChatStore';

export function DMList() {
  const router    = useRouter();
  const pathname  = usePathname();
  const { user }  = useAuthStore();
  const { onlineList }  = useUserStore();
  const { dms }         = useChatStore();

  // Build DM list: union of friends + anyone we've messaged
  const conversations = (() => {
    if (!user) return [];
    const people = new Set<string>();

    // Friends
    user.friends?.forEach((f) => people.add(f));

    // People with existing DM history
    Object.keys(dms).forEach((key) => {
      const parts = key.split('::');
      parts.forEach((p) => { if (p !== user.username) people.add(p); });
    });

    return Array.from(people).map((username) => {
      const key      = dmKey(user.username, username);
      const msgs     = dms[key] || [];
      const last     = msgs[msgs.length - 1];
      const isOnline = onlineList.some((u) => u.username === username);
      const unread   = 0; // TODO: track read state
      return { username, lastMessage: last?.text || '', ts: last?.ts || 0, isOnline, unread };
    }).sort((a, b) => b.ts - a.ts);
  })();

  if (conversations.length === 0) {
    return (
      <div className="px-4 py-3 text-xs text-white/25 text-center">
        Sin mensajes directos aún
      </div>
    );
  }

  return (
    <div className="px-2 pb-2">
      <div className="px-1 py-1.5 mb-1">
        <span className="text-[10px] font-semibold text-white/30 uppercase tracking-widest">
          Mensajes directos
        </span>
      </div>

      <AnimatePresence initial={false}>
        {conversations.map(({ username, lastMessage, isOnline, unread }) => {
          const isActive = pathname === `/dms/${encodeURIComponent(username)}`;
          return (
            <motion.button
              key={username}
              layout
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -8 }}
              onClick={() => router.push(`/dms/${encodeURIComponent(username)}`)}
              className={cn(
                'w-full flex items-center gap-2.5 px-2 py-1.5 rounded-xl text-left transition-all',
                isActive
                  ? 'bg-[hsl(var(--accent)/0.15)] text-[hsl(var(--accent))]'
                  : 'text-white/55 hover:text-white/85 hover:bg-white/6'
              )}
            >
              {/* Avatar + online dot */}
              <div className="relative shrink-0">
                <div className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center text-xs font-bold text-white/70">
                  {username[0]?.toUpperCase()}
                </div>
                {isOnline && (
                  <span className="absolute -bottom-px -right-px w-2.5 h-2.5 rounded-full bg-green-500 border-[1.5px] border-black" />
                )}
              </div>

              {/* Name + last message */}
              <div className="flex-1 min-w-0">
                <p className={cn('text-xs font-medium truncate', unread > 0 && 'text-white/95 font-semibold')}>
                  {username}
                </p>
                {lastMessage && (
                  <p className="text-[10px] text-white/30 truncate">{lastMessage}</p>
                )}
              </div>

              {/* Unread badge */}
              {unread > 0 && (
                <span className="shrink-0 min-w-[18px] h-[18px] rounded-full bg-[hsl(var(--accent))] text-[hsl(var(--accent-foreground))] text-[9px] font-bold flex items-center justify-center px-1">
                  {unread > 9 ? '9+' : unread}
                </span>
              )}
            </motion.button>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
