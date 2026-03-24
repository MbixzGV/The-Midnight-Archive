import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { immer } from 'zustand/middleware/immer';
import type { User } from '@/lib/types';

interface AuthState {
  user:            User | null;
  isAuthenticated: boolean;
  adminToken:      string | null;

  login:         (user: User) => void;
  logout:        () => void;
  setAdminToken: (token: string) => void;
  updateProfile: (fields: Partial<User>) => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    immer((set) => ({
      user:            null,
      isAuthenticated: false,
      adminToken:      null,

      login: (user) =>
        set((s) => {
          s.user            = user;
          s.isAuthenticated = true;
        }),

      logout: () =>
        set((s) => {
          s.user            = null;
          s.isAuthenticated = false;
          s.adminToken      = null;
        }),

      setAdminToken: (token) =>
        set((s) => {
          s.adminToken = token;
        }),

      updateProfile: (fields) =>
        set((s) => {
          if (s.user) Object.assign(s.user, fields);
        }),
    })),
    {
      name:       'midnight-auth',
      storage:    createJSONStorage(() => localStorage),
      partialize: (s) => ({ user: s.user, isAuthenticated: s.isAuthenticated }),
    }
  )
);
