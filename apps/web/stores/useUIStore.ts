import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Toast } from '@/lib/types';

interface UIState {
  sidebarOpen:  boolean;
  accentColor:  string;
  activeModal:  string | null;
  toasts:       Toast[];

  setSidebarOpen: (v: boolean) => void;
  setAccentColor: (color: string) => void;
  openModal:      (id: string) => void;
  closeModal:     () => void;
  addToast:       (msg: string, type?: Toast['type']) => void;
  removeToast:    (id: string) => void;
}

export const useUIStore = create<UIState>()(
  persist(
    (set) => ({
      sidebarOpen: true,
      accentColor: '#2dd4bf',
      activeModal: null,
      toasts:      [],

      setSidebarOpen: (v)     => set({ sidebarOpen: v }),
      setAccentColor: (color) => set({ accentColor: color }),
      openModal:      (id)    => set({ activeModal: id }),
      closeModal:     ()      => set({ activeModal: null }),

      addToast: (message, type = 'info') =>
        set((s) => ({
          toasts: [...s.toasts, { id: `toast-${Date.now()}`, message, type }],
        })),

      removeToast: (id) =>
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
    }),
    {
      name:       'midnight-ui',
      partialize: (s) => ({ accentColor: s.accentColor }),
    }
  )
);
