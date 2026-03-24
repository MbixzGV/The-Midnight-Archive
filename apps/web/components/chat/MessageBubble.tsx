'use client';
import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Trash2, Pin, SmilePlus } from 'lucide-react';
import { cn, formatTime } from '@/lib/utils';
import { useAuthStore }  from '@/stores/useAuthStore';
import type { Message }  from '@/lib/types';
import { ROLE_INFO }     from '@/lib/types';

const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🔥'];

interface MessageBubbleProps {
  message:    Message;
  onReact:    (emoji: string) => void;
  onDelete?:  () => void;
  onPin?:     () => void;
}

export function MessageBubble({ message, onReact, onDelete, onPin }: MessageBubbleProps) {
  const { user }      = useAuthStore();
  const [hover, setHover]   = useState(false);
  const [emojiBar, setEmojiBar] = useState(false);
  const isOwn = user?.username === message.from;
  const canDelete = isOwn || user?.role === 'admin' || user?.role === 'moderador';

  return (
    <motion.div
      className="group relative flex gap-3 px-4 py-1.5 hover:bg-white/[0.02] rounded-xl transition-colors"
      initial={{ opacity: 0, x: -8 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.2 }}
      onHoverStart={() => setHover(true)}
      onHoverEnd={() => { setHover(false); setEmojiBar(false); }}
    >
      {/* Avatar */}
      <div className="shrink-0 w-8 h-8 rounded-full overflow-hidden bg-white/10 flex items-center justify-center text-sm font-bold mt-0.5"
        style={{ color: message.from ? '#5b8cff' : undefined }}>
        {message.from?.[0]?.toUpperCase()}
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline gap-2 mb-0.5">
          <span className="text-sm font-semibold text-white/90">{message.from}</span>
          <span className="text-[10px] text-white/30">{formatTime(message.ts)}</span>
          {message.pinned && (
            <span className="text-[10px] text-[hsl(var(--accent))] flex items-center gap-0.5">
              <Pin size={9} />pinned
            </span>
          )}
        </div>

        {message.text && (
          <p className="text-sm text-white/80 leading-relaxed break-words">{message.text}</p>
        )}
        {message.image && (
          <img src={message.image} alt="imagen" className="mt-1.5 max-w-xs max-h-60 rounded-xl object-cover border border-white/10" />
        )}
        {message.sticker && (
          <img src={message.sticker} alt="sticker" className="mt-1 w-20 h-20 object-contain" />
        )}
        {message.audio && (
          <audio controls src={message.audio} className="mt-1.5 h-8 max-w-xs" />
        )}

        {/* Reactions */}
        {Object.entries(message.reactions).filter(([, users]) => users.length > 0).length > 0 && (
          <div className="flex flex-wrap gap-1 mt-1.5">
            {Object.entries(message.reactions).filter(([, users]) => users.length > 0).map(([emoji, users]) => (
              <button
                key={emoji}
                onClick={() => onReact(emoji)}
                className={cn(
                  'flex items-center gap-1 px-2 py-0.5 rounded-full text-xs border transition-all',
                  users.includes(user?.username || '')
                    ? 'bg-[hsl(var(--accent)/0.2)] border-[hsl(var(--accent)/0.4)] text-[hsl(var(--accent))]'
                    : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10'
                )}
              >
                {emoji} <span>{users.length}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Action bar */}
      <AnimatePresence>
        {hover && (
          <motion.div
            className="absolute right-3 top-1 flex gap-1 bg-black/70 backdrop-blur-md border border-white/10 rounded-xl p-1 shadow-xl"
            initial={{ opacity: 0, scale: 0.88 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.88 }}
            transition={{ duration: 0.12 }}
          >
            <button
              onClick={() => setEmojiBar((v) => !v)}
              className="p-1.5 rounded-lg text-white/50 hover:text-white/90 hover:bg-white/10 transition-all"
            >
              <SmilePlus size={13} />
            </button>
            {onPin && (
              <button
                onClick={onPin}
                className="p-1.5 rounded-lg text-white/50 hover:text-white/90 hover:bg-white/10 transition-all"
              >
                <Pin size={13} />
              </button>
            )}
            {canDelete && onDelete && (
              <button
                onClick={onDelete}
                className="p-1.5 rounded-lg text-red-400/70 hover:text-red-400 hover:bg-red-500/10 transition-all"
              >
                <Trash2 size={13} />
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Quick emoji bar */}
      <AnimatePresence>
        {emojiBar && (
          <motion.div
            className="absolute right-3 top-9 flex gap-1 bg-black/80 backdrop-blur-md border border-white/10 rounded-xl p-1.5 shadow-xl z-10"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.14 }}
          >
            {QUICK_EMOJIS.map((e) => (
              <button key={e} onClick={() => { onReact(e); setEmojiBar(false); }}
                className="text-lg hover:scale-125 transition-transform leading-none p-0.5">
                {e}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
