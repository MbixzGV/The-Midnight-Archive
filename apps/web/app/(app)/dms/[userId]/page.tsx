'use client';
import { useEffect, useCallback } from 'react';
import { useParams }      from 'next/navigation';
import { MessageCircle }  from 'lucide-react';
import { useSocket }      from '@/hooks/useSocket';
import { useAuthStore }   from '@/stores/useAuthStore';
import { useChatStore }   from '@/stores/useChatStore';
import { MessageList }    from '@/components/chat/MessageList';
import { MessageInput }   from '@/components/chat/MessageInput';
import { dmKey }          from '@/lib/utils';

export default function DMPage() {
  const params    = useParams<{ userId: string }>();
  const otherUser = decodeURIComponent(params.userId);
  const { user }  = useAuthStore();
  const { sendDM } = useSocket();
  const chatStore  = useChatStore();

  const channelKey = user ? dmKey(user.username, otherUser) : '';

  // Load DM history
  useEffect(() => {
    if (!channelKey) return;
    const load = async () => {
      const res  = await fetch(`/api/messages/dm/${otherUser}/me?limit=50`);
      const msgs = await res.json();
      if (Array.isArray(msgs))
        chatStore.prependMessages('dm', channelKey, msgs);
    };
    load();
  }, [channelKey]); // eslint-disable-line

  const handleSend = useCallback((payload: any) => {
    sendDM(otherUser, payload);
  }, [sendDM, otherUser]);

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3 border-b border-white/8 shrink-0">
        <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-sm font-bold text-white/70">
          {otherUser[0]?.toUpperCase()}
        </div>
        <div>
          <p className="text-sm font-semibold text-white/90">{otherUser}</p>
          <p className="text-[11px] text-white/30 flex items-center gap-1">
            <MessageCircle size={10} /> Mensaje directo
          </p>
        </div>
      </div>

      {/* Messages */}
      <MessageList type="dm" channelKey={channelKey} otherUser={otherUser} />

      {/* Input */}
      <MessageInput
        channelKey={channelKey}
        placeholder={`Mensaje a @${otherUser}`}
        onSend={handleSend}
      />
    </div>
  );
}
