import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { Message } from '@/lib/types';
import { dmKey } from '@/lib/utils';

interface ChatState {
  // global messages
  global: Message[];
  // room messages keyed by roomId
  rooms: Record<string, Message[]>;
  // DM messages keyed by dmKey
  dms: Record<string, Message[]>;
  // pinned messages per channel
  pins: Record<string, Message[]>;

  addMessage:      (type: 'global' | 'room', roomId: string | null, msg: Message) => void;
  addDM:           (msg: Message) => void;
  deleteMessage:   (msgId: string, channelKey: string) => void;
  updateReaction:  (msgId: string, channelKey: string, emoji: string, users: string[]) => void;
  pinMessage:      (channelKey: string, msg: Message) => void;
  unpinMessage:    (channelKey: string, msgId: string) => void;
  clearChannel:    (channelKey: string) => void;
  prependMessages: (type: 'global' | 'room' | 'dm', key: string | null, msgs: Message[]) => void;
}

export const useChatStore = create<ChatState>()(
  immer((set) => ({
    global: [],
    rooms:  {},
    dms:    {},
    pins:   {},

    addMessage: (type, roomId, msg) =>
      set((s) => {
        if (type === 'global') {
          if (!s.global.find((m) => m.id === msg.id)) s.global.push(msg);
        } else if (roomId) {
          if (!s.rooms[roomId]) s.rooms[roomId] = [];
          if (!s.rooms[roomId].find((m) => m.id === msg.id)) s.rooms[roomId].push(msg);
        }
      }),

    addDM: (msg) =>
      set((s) => {
        const key = msg.dmKey || dmKey(msg.from, msg.to || '');
        if (!s.dms[key]) s.dms[key] = [];
        if (!s.dms[key].find((m) => m.id === msg.id)) s.dms[key].push(msg);
      }),

    deleteMessage: (msgId, channelKey) =>
      set((s) => {
        const del = (arr: Message[]) => arr.filter((m) => m.id !== msgId);
        if (channelKey === 'global') {
          s.global = del(s.global);
        } else if (s.rooms[channelKey]) {
          s.rooms[channelKey] = del(s.rooms[channelKey]);
        } else if (s.dms[channelKey]) {
          s.dms[channelKey] = del(s.dms[channelKey]);
        }
        if (s.pins[channelKey]) s.pins[channelKey] = del(s.pins[channelKey]);
      }),

    updateReaction: (msgId, channelKey, emoji, users) =>
      set((s) => {
        const update = (arr: Message[]) => {
          const m = arr.find((x) => x.id === msgId);
          if (m) m.reactions[emoji] = users;
        };
        if (channelKey === 'global')  update(s.global);
        else if (s.rooms[channelKey]) update(s.rooms[channelKey]);
        else if (s.dms[channelKey])   update(s.dms[channelKey]);
      }),

    pinMessage: (channelKey, msg) =>
      set((s) => {
        if (!s.pins[channelKey]) s.pins[channelKey] = [];
        if (!s.pins[channelKey].find((m) => m.id === msg.id))
          s.pins[channelKey].push({ ...msg, pinned: true });
        // mark in lists
        const mark = (arr: Message[]) => {
          const m = arr.find((x) => x.id === msg.id);
          if (m) m.pinned = true;
        };
        if (channelKey === 'global')  mark(s.global);
        else if (s.rooms[channelKey]) mark(s.rooms[channelKey]);
        else if (s.dms[channelKey])   mark(s.dms[channelKey]);
      }),

    unpinMessage: (channelKey, msgId) =>
      set((s) => {
        if (s.pins[channelKey]) s.pins[channelKey] = s.pins[channelKey].filter((m) => m.id !== msgId);
        const unmark = (arr: Message[]) => {
          const m = arr.find((x) => x.id === msgId);
          if (m) m.pinned = false;
        };
        if (channelKey === 'global')  unmark(s.global);
        else if (s.rooms[channelKey]) unmark(s.rooms[channelKey]);
        else if (s.dms[channelKey])   unmark(s.dms[channelKey]);
      }),

    clearChannel: (channelKey) =>
      set((s) => {
        if (channelKey === 'global') s.global = [];
        else if (s.rooms[channelKey]) s.rooms[channelKey] = [];
        else if (s.dms[channelKey])   s.dms[channelKey]   = [];
      }),

    prependMessages: (type, key, msgs) =>
      set((s) => {
        if (type === 'global') {
          s.global = [...msgs, ...s.global];
        } else if (type === 'room' && key) {
          if (!s.rooms[key]) s.rooms[key] = [];
          s.rooms[key] = [...msgs, ...s.rooms[key]];
        } else if (type === 'dm' && key) {
          if (!s.dms[key]) s.dms[key] = [];
          s.dms[key] = [...msgs, ...s.dms[key]];
        }
      }),
  }))
);
