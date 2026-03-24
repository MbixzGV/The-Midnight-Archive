'use client';
import { motion, AnimatePresence } from 'framer-motion';
import { useVoiceStore } from '@/stores/useVoiceStore';
import { useAuthStore }  from '@/stores/useAuthStore';
import { PeerCard }      from './PeerCard';
import type { Peer }     from '@/lib/types';

export function VoiceGrid() {
  const { peers, isMuted, isDeafened, isSharingScreen, currentRoom } = useVoiceStore();
  const { user } = useAuthStore();

  const peerList = Array.from(peers.values());

  // Self card (virtual peer)
  const selfPeer: Peer | null = user
    ? {
        socketId: 'self',
        username: user.username,
        color:    user.color,
        avatar:   user.avatar,
        stream:   null,
        muted:    isMuted,
        deafened: isDeafened,
        speaking: false,
        sharing:  isSharingScreen,
      }
    : null;

  const allPeers = selfPeer ? [selfPeer, ...peerList] : peerList;

  if (allPeers.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center text-white/20 text-sm">
        Nadie más está en el canal
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-3">
      <motion.div
        layout
        className="grid gap-2"
        style={{
          gridTemplateColumns: `repeat(auto-fill, minmax(${allPeers.length > 4 ? '100px' : '140px'}, 1fr))`,
        }}
      >
        <AnimatePresence>
          {allPeers.map((peer) => (
            <PeerCard
              key={peer.socketId}
              peer={peer}
              isSelf={peer.socketId === 'self'}
            />
          ))}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}
