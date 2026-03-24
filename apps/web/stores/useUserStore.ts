import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { User } from '@/lib/types';

interface OnlineUser extends Pick<User, 'username' | 'color' | 'avatar' | 'role' | 'roleInfo'> {
  socketId: string;
  currentRoom: string | null;
}

interface UserState {
  onlineList:         OnlineUser[];
  typingUsers:        Record<string, string[]>; // channelKey → [username, ...]
  notifications:      number;

  setOnlineList:      (list: OnlineUser[]) => void;
  addTyping:          (channelKey: string, username: string) => void;
  removeTyping:       (channelKey: string, username: string) => void;
  incrementNotifications: () => void;
  clearNotifications: () => void;
}

export const useUserStore = create<UserState>()(
  immer((set) => ({
    onlineList:    [],
    typingUsers:   {},
    notifications: 0,

    setOnlineList: (list) => set((s) => { s.onlineList = list; }),

    addTyping: (channelKey, username) =>
      set((s) => {
        if (!s.typingUsers[channelKey]) s.typingUsers[channelKey] = [];
        if (!s.typingUsers[channelKey].includes(username))
          s.typingUsers[channelKey].push(username);
      }),

    removeTyping: (channelKey, username) =>
      set((s) => {
        if (s.typingUsers[channelKey])
          s.typingUsers[channelKey] = s.typingUsers[channelKey].filter((u) => u !== username);
      }),

    incrementNotifications: () => set((s) => { s.notifications++; }),
    clearNotifications:     () => set((s) => { s.notifications = 0; }),
  }))
);
