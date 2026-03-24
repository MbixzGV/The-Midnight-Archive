import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { Peer } from '@/lib/types';

interface VoiceState {
  currentRoom:     string | null;
  peers:           Map<string, Peer>;
  isMuted:         boolean;
  isDeafened:      boolean;
  isSharingScreen: boolean;
  sfuAvailable:    boolean;

  joinRoom:      (roomId: string) => void;
  leaveRoom:     () => void;
  addPeer:       (socketId: string, peer: Omit<Peer, 'socketId'> & { stream: MediaStream }) => void;
  removePeer:    (socketId: string) => void;
  updatePeer:    (socketId: string, fields: Partial<Peer>) => void;
  setMuted:      (v: boolean) => void;
  setDeafened:   (v: boolean) => void;
  setSharing:    (v: boolean) => void;
  setSfuAvailable: (v: boolean) => void;
}

export const useVoiceStore = create<VoiceState>()(
  immer((set) => ({
    currentRoom:     null,
    peers:           new Map(),
    isMuted:         false,
    isDeafened:      false,
    isSharingScreen: false,
    sfuAvailable:    false,

    joinRoom:  (roomId) => set((s) => { s.currentRoom = roomId; }),
    leaveRoom: ()       => set((s) => {
      s.currentRoom     = null;
      s.peers           = new Map();
      s.isSharingScreen = false;
    }),

    addPeer: (socketId, peer) =>
      set((s) => { s.peers.set(socketId, { socketId, ...peer }); }),

    removePeer: (socketId) =>
      set((s) => { s.peers.delete(socketId); }),

    updatePeer: (socketId, fields) =>
      set((s) => {
        const peer = s.peers.get(socketId);
        if (peer) Object.assign(peer, fields);
      }),

    setMuted:        (v) => set((s) => { s.isMuted = v; }),
    setDeafened:     (v) => set((s) => { s.isDeafened = v; }),
    setSharing:      (v) => set((s) => { s.isSharingScreen = v; }),
    setSfuAvailable: (v) => set((s) => { s.sfuAvailable = v; }),
  }))
);
