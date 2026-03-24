'use client';
import { useEffect, useRef, useCallback } from 'react';
import { type Socket } from 'socket.io-client';
import { createSocket, destroySocket, getSocket } from '@/lib/socket-client';
import { useAuthStore }  from '@/stores/useAuthStore';
import { useChatStore }  from '@/stores/useChatStore';
import { useVoiceStore } from '@/stores/useVoiceStore';
import { useUserStore }  from '@/stores/useUserStore';
import { useUIStore }    from '@/stores/useUIStore';
import { dmKey }         from '@/lib/utils';

export function useSocket() {
  const { user }           = useAuthStore();
  const socketRef          = useRef<Socket | null>(null);

  useEffect(() => {
    if (!user) return;

    const serverUrl = process.env.NEXT_PUBLIC_SERVER_URL!;
    const socket    = createSocket(serverUrl);
    socketRef.current = socket;

    if (!socket.connected) socket.connect();

    // ── Presencia inicial ──────────────────────────────────────────────────
    socket.emit('user-online', {
      username:  user.username,
      color:     user.color,
      avatar:    user.avatar,
      banner:    user.banner,
      avatarPos: user.avatarPos,
      bannerPos: user.bannerPos,
    });

    // ── Presencia / rooms ──────────────────────────────────────────────────
    socket.on('online-list', (list: any[]) => {
      useUserStore.getState().setOnlineList(list);
    });

    socket.on('rooms-update', (rooms: any[]) => {
      // rooms-update is handled in the rooms page/store
    });

    socket.on('role-updated', ({ username, role, roleInfo }: any) => {
      if (user.username === username) {
        useAuthStore.getState().updateProfile({ role, roleInfo });
      }
    });

    socket.on('profile-updated', ({ username, ...fields }: any) => {
      if (user.username === username) {
        useAuthStore.getState().updateProfile(fields);
      }
    });

    socket.on('kicked', () => {
      useUIStore.getState().addToast('Has sido expulsado del servidor.', 'error');
      useAuthStore.getState().logout();
    });

    // ── Chat global ────────────────────────────────────────────────────────
    socket.on('chat-global', (msg: any) => {
      useChatStore.getState().addMessage('global', null, msg);
    });

    // ── Chat sala ──────────────────────────────────────────────────────────
    socket.on('chat-room', (msg: any) => {
      useChatStore.getState().addMessage('room', msg.room, msg);
    });

    // ── DMs ────────────────────────────────────────────────────────────────
    socket.on('chat-dm', (msg: any) => {
      useChatStore.getState().addDM(msg);
    });

    // ── Mensajes borrados / reacciones / pins ──────────────────────────────
    socket.on('msg-deleted', ({ id, channelKey }: any) => {
      useChatStore.getState().deleteMessage(id, channelKey);
    });

    socket.on('msg-reaction', ({ messageId, channelKey, emoji, users }: any) => {
      useChatStore.getState().updateReaction(messageId, channelKey, emoji, users);
    });

    socket.on('msg-pin-update', ({ channelKey, message, pinned }: any) => {
      if (pinned) useChatStore.getState().pinMessage(channelKey, message);
      else        useChatStore.getState().unpinMessage(channelKey, message.id);
    });

    socket.on('messages-cleared', ({ channelKey }: any) => {
      useChatStore.getState().clearChannel(channelKey);
    });

    // ── Typing indicators ──────────────────────────────────────────────────
    socket.on('typing-start', ({ username, channelKey }: any) => {
      useUserStore.getState().addTyping(channelKey, username);
    });
    socket.on('typing-stop', ({ username, channelKey }: any) => {
      useUserStore.getState().removeTyping(channelKey, username);
    });

    // ── Voz — estado de peers ──────────────────────────────────────────────
    socket.on('voice-state', ({ socketId, muted, deafened, speaking }: any) => {
      useVoiceStore.getState().updatePeer(socketId, { muted, deafened, speaking });
    });

    socket.on('peer-left-room', ({ socketId }: any) => {
      useVoiceStore.getState().removePeer(socketId);
    });

    return () => {
      socket.off('online-list');
      socket.off('rooms-update');
      socket.off('role-updated');
      socket.off('profile-updated');
      socket.off('kicked');
      socket.off('chat-global');
      socket.off('chat-room');
      socket.off('chat-dm');
      socket.off('msg-deleted');
      socket.off('msg-reaction');
      socket.off('msg-pin-update');
      socket.off('messages-cleared');
      socket.off('typing-start');
      socket.off('typing-stop');
      socket.off('voice-state');
      socket.off('peer-left-room');
    };
  }, [user?.username]); // eslint-disable-line

  // ── Emitters ─────────────────────────────────────────────────────────────
  const emit = useCallback((event: string, payload?: any) => {
    socketRef.current?.emit(event, payload);
  }, []);

  const joinRoom    = useCallback((room: string) => emit('join-room', { room }), [emit]);
  const leaveRoom   = useCallback(()             => emit('leave-room'), [emit]);
  const createRoom  = useCallback((name: string) => emit('create-room', { name }), [emit]);
  const deleteRoom  = useCallback((id: string)   => emit('delete-room', { id }), [emit]);

  const sendGlobal  = useCallback((p: any)                     => emit('chat-global', p), [emit]);
  const sendRoom    = useCallback((room: string, p: any)        => emit('chat-room', { room, ...p }), [emit]);
  const sendDM      = useCallback((to: string, p: any)          => emit('chat-dm', { to, ...p }), [emit]);

  const toggleMute  = useCallback((muted: boolean)    => emit('toggle-mute',   { muted }), [emit]);
  const toggleDeafen= useCallback((deafened: boolean) => emit('toggle-deafen', { deafened }), [emit]);
  const setSpeaking = useCallback((speaking: boolean) => emit('speaking',      { speaking }), [emit]);
  const toggleScreen= useCallback((sharing: boolean)  => emit('toggle-screen', { sharing }), [emit]);

  const typingStart = useCallback((channelKey: string) => emit('typing-start', { channelKey }), [emit]);
  const typingStop  = useCallback((channelKey: string) => emit('typing-stop',  { channelKey }), [emit]);

  // Bot Aria
  const botSearch   = useCallback((query: string)                          => emit('bot-search',   { query }), [emit]);
  const botPlay     = useCallback((urlOrTitle: string, requestedBy: string)=> emit('bot-play',     { urlOrTitle, requestedBy }), [emit]);
  const botAddBulk  = useCallback((url: string, requestedBy: string)       => emit('bot-add-bulk', { url, requestedBy }), [emit]);
  const botSkip     = useCallback(()              => emit('bot-skip'),   [emit]);
  const botPause    = useCallback(()              => emit('bot-pause'),  [emit]);
  const botStop     = useCallback(()              => emit('bot-stop'),   [emit]);
  const botJoinRoom = useCallback((room: string)  => emit('bot-join-room', { room }), [emit]);
  const botLeave    = useCallback(()              => emit('bot-leave'),  [emit]);
  const botMoveRoom = useCallback((room: string)  => emit('bot-move-room', { room }), [emit]);

  return {
    socket:      socketRef.current,
    isConnected: socketRef.current?.connected ?? false,

    joinRoom, leaveRoom, createRoom, deleteRoom,
    sendGlobal, sendRoom, sendDM,
    toggleMute, toggleDeafen, setSpeaking, toggleScreen,
    typingStart, typingStop,
    botSearch, botPlay, botAddBulk, botSkip, botPause, botStop,
    botJoinRoom, botLeave, botMoveRoom,
  };
}
