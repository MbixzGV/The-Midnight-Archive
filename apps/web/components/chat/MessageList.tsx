'use client';
import { useRef, useCallback, useEffect } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Loader2 } from 'lucide-react';
import { useChatStore }  from '@/stores/useChatStore';
import { useAuthStore }  from '@/stores/useAuthStore';
import { useSocket }     from '@/hooks/useSocket';
import { useUIStore }    from '@/stores/useUIStore';
import { MessageBubble } from './MessageBubble';
import { PinBar }        from './PinBar';
import type { MsgType }  from '@/lib/types';
import { MESSAGES_PER_PAGE } from '@/lib/constants';

interface MessageListProps {
  type:        MsgType;
  channelKey:  string;       // 'global' | roomId | dmKey
  roomId?:     string;
  otherUser?:  string;
}

export function MessageList({ type, channelKey, roomId, otherUser }: MessageListProps) {
  const parentRef  = useRef<HTMLDivElement>(null);
  const { user }   = useAuthStore();
  const { socket, sendGlobal, sendRoom, sendDM } = useSocket();
  const { addToast }  = useUIStore();
  const chatStore  = useChatStore();

  // Resolve the messages array for this channel
  const messages = (() => {
    if (type === 'global') return chatStore.global;
    if (type === 'room' && roomId) return chatStore.rooms[roomId] || [];
    if (type === 'dm' && channelKey) return chatStore.dms[channelKey] || [];
    return [];
  })();

  const pins = chatStore.pins[channelKey] || [];

  // Reverse for virtualizer (newest at bottom)
  const reversed = [...messages].reverse();

  const virtualizer = useVirtualizer({
    count:           reversed.length,
    getScrollElement: () => parentRef.current,
    estimateSize:    () => 72,
    overscan:        8,
    getItemKey:      (i) => reversed[i]?.id ?? i,
  });

  // Scroll to bottom on new messages
  useEffect(() => {
    if (parentRef.current) {
      parentRef.current.scrollTop = parentRef.current.scrollHeight;
    }
  }, [messages.length]);

  const handleReact = useCallback((msgId: string, emoji: string) => {
    socket?.emit('react-message', { messageId: msgId, emoji, type, roomId, otherUser });
  }, [socket, type, roomId, otherUser]);

  const handleDelete = useCallback((msgId: string) => {
    socket?.emit('delete-message', { messageId: msgId, channelKey });
  }, [socket, channelKey]);

  const handlePin = useCallback((msgId: string) => {
    socket?.emit('pin-message', { messageId: msgId, channelKey });
  }, [socket, channelKey]);

  const virtualItems = virtualizer.getVirtualItems();

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Pin bar */}
      {pins.length > 0 && <PinBar pins={pins} channelKey={channelKey} />}

      {/* Messages */}
      <div
        ref={parentRef}
        className="flex-1 overflow-y-auto py-2"
        onScroll={() => {
          // Load more when near top (infinite scroll)
          if ((parentRef.current?.scrollTop ?? Infinity) < 120) {
            // Could trigger fetch of older page here
          }
        }}
      >
        <div
          style={{ height: virtualizer.getTotalSize(), position: 'relative' }}
        >
          {virtualItems.map((vi) => {
            const msg = reversed[vi.index];
            if (!msg) return null;
            return (
              <div
                key={msg.id}
                data-index={vi.index}
                ref={virtualizer.measureElement}
                style={{ position: 'absolute', top: 0, left: 0, width: '100%', transform: `translateY(${vi.start}px)` }}
              >
                <MessageBubble
                  message={msg}
                  onReact={(emoji) => handleReact(msg.id, emoji)}
                  onDelete={user?.role === 'admin' || user?.role === 'moderador' || user?.username === msg.from
                    ? () => handleDelete(msg.id) : undefined}
                  onPin={() => handlePin(msg.id)}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
