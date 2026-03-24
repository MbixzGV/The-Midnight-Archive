'use client';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useCallback } from 'react';
import { useSocket }    from './useSocket';
import { useAuthStore } from '@/stores/useAuthStore';
import type { Message, MsgType } from '@/lib/types';
import { dmKey, tempId }  from '@/lib/utils';
import { MESSAGES_PER_PAGE } from '@/lib/constants';

interface UseChatOptions {
  type:        MsgType;
  roomId?:     string;
  otherUser?:  string;
}

export function useChat({ type, roomId, otherUser }: UseChatOptions) {
  const { socket, sendGlobal, sendRoom, sendDM } = useSocket();
  const { user }    = useAuthStore();
  const queryClient = useQueryClient();

  const channelKey = type === 'global'
    ? 'global'
    : type === 'room'  ? roomId!
    : (user && otherUser ? dmKey(user.username, otherUser) : '');

  const queryKey = ['messages', type, channelKey];

  // ── Infinite fetch ──────────────────────────────────────────────────────
  const {
    data, fetchNextPage, hasNextPage,
    isFetchingNextPage, status,
  } = useInfiniteQuery({
    queryKey,
    queryFn: async ({ pageParam = null }: { pageParam: number | null }) => {
      const endpoint =
        type === 'global' ? '/api/messages/global'
        : type === 'room' ? `/api/messages/room/${roomId}`
        : `/api/messages/dm/${otherUser}/me`;
      const url = `${endpoint}?limit=${MESSAGES_PER_PAGE}${pageParam ? `&before=${pageParam}` : ''}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error('fetch failed');
      return res.json() as Promise<Message[]>;
    },
    getNextPageParam: (lastPage: Message[]) =>
      lastPage.length < MESSAGES_PER_PAGE ? undefined : lastPage[0]?.ts,
    initialPageParam: null,
    staleTime: 30_000,
  });

  // Flatten pages newest-last
  const messages: Message[] = (data?.pages ?? []).flatMap((p) => p).reverse();

  // ── Incoming socket messages ───────────────────────────────────────────
  useEffect(() => {
    if (!socket) return;
    const event =
      type === 'global' ? 'chat-global'
      : type === 'room'  ? 'chat-room'
      :                    'chat-dm';

    const handler = (msg: Message) => {
      // Skip if this msg belongs to a different channel
      if (type === 'room'  && msg.room !== roomId)      return;
      if (type === 'dm'    && msg.dmKey !== channelKey) return;

      queryClient.setQueryData(queryKey, (old: any) => {
        if (!old) return old;
        const firstPage: Message[] = old.pages[0] ?? [];
        if (firstPage.some((m: Message) => m.id === msg.id || m.ts === msg.ts)) return old;
        return { ...old, pages: [[...firstPage, msg], ...old.pages.slice(1)] };
      });
    };

    socket.on(event, handler);
    return () => { socket.off(event, handler); };
  }, [socket, type, roomId, channelKey, queryClient, queryKey]);

  // ── Send message ────────────────────────────────────────────────────────
  const sendMutation = useMutation({
    mutationFn: async (content: {
      text?: string; image?: File; sticker?: string; audio?: string;
    }) => {
      let imageUrl: string | undefined;
      if (content.image) {
        const fd  = new FormData();
        fd.append('file', content.image);
        const r   = await fetch('/api/upload', { method: 'POST', body: fd });
        const { url } = await r.json();
        imageUrl = url;
      }
      const id   = tempId();
      const msg: Partial<Message> = {
        id, text: content.text ?? '', image: imageUrl,
        sticker: content.sticker, ts: Date.now(),
        type, room: roomId, to: otherUser, reactions: {}, pinned: false,
      };

      // Optimistic update — prepend to first page
      queryClient.setQueryData(queryKey, (old: any) => {
        if (!old) return old;
        const firstPage = old.pages[0] ?? [];
        return { ...old, pages: [[...firstPage, msg], ...old.pages.slice(1)] };
      });

      const event =
        type === 'global' ? 'chat-global'
        : type === 'room'  ? 'chat-room'
        :                    'chat-dm';
      socket?.emit(event, msg);
      return id;
    },
  });

  // ── React ───────────────────────────────────────────────────────────────
  const reactMutation = useMutation({
    mutationFn: async ({ messageId, emoji }: { messageId: string; emoji: string }) => {
      socket?.emit('react-message', { messageId, emoji, type, roomId, otherUser });
    },
  });

  return {
    messages,
    channelKey,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading:   status === 'pending',
    sendMessage: sendMutation.mutate,
    addReaction: reactMutation.mutate,
  };
}
