'use client';
import { useState, useEffect } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { Hash, Volume2, Plus, Trash2, Lock } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '@/lib/utils';
import { useSocket }     from '@/hooks/useSocket';
import { useAuthStore }  from '@/stores/useAuthStore';
import { useVoiceStore } from '@/stores/useVoiceStore';
import { GlassTooltip }  from '@/components/glass/GlassTooltip';
import { SYSTEM_ROOMS }  from '@/lib/constants';
import type { Room }     from '@/lib/types';

export function RoomList() {
  const router      = useRouter();
  const pathname    = usePathname();
  const { user }    = useAuthStore();
  const { socket, joinRoom, leaveRoom, createRoom, deleteRoom } = useSocket();
  const voiceStore  = useVoiceStore();
  const [rooms, setRooms]             = useState<Room[]>([]);
  const [showNewRoom, setShowNewRoom] = useState(false);
  const [newName, setNewName]         = useState('');

  useEffect(() => {
    if (!socket) return;
    socket.emit('get-rooms');
    socket.on('rooms-update', setRooms);
    return () => { socket.off('rooms-update', setRooms); };
  }, [socket]);

  const handleJoin = (room: Room) => {
    router.push(`/rooms/${room.id}`);
    joinRoom(room.id);
    voiceStore.joinRoom(room.id);
  };

  const handleCreate = () => {
    const name = newName.trim();
    if (!name) return;
    createRoom(name);
    setNewName('');
    setShowNewRoom(false);
  };

  const handleDelete = (e: React.MouseEvent, roomId: string) => {
    e.stopPropagation();
    deleteRoom(roomId);
  };

  const isAdmin = user?.role === 'admin';
  const currentRoomId = voiceStore.currentRoom;

  return (
    <div className="px-2 pb-2">
      {/* Header */}
      <div className="flex items-center justify-between px-1 py-1.5 mb-1">
        <span className="text-[10px] font-semibold text-white/30 uppercase tracking-widest">Canales</span>
        {isAdmin && (
          <GlassTooltip content="Crear sala">
            <button
              onClick={() => setShowNewRoom((v) => !v)}
              className="p-0.5 rounded text-white/30 hover:text-white/70 hover:bg-white/8 transition-all"
            >
              <Plus size={13} />
            </button>
          </GlassTooltip>
        )}
      </div>

      {/* New room input */}
      <AnimatePresence>
        {showNewRoom && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden mb-1"
          >
            <div className="flex gap-1 px-1">
              <input
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleCreate(); if (e.key === 'Escape') setShowNewRoom(false); }}
                placeholder="nombre-sala"
                className="flex-1 bg-white/8 border border-white/15 rounded-lg px-2 py-1 text-xs text-white/90 outline-none focus:border-[hsl(var(--accent)/0.5)]"
              />
              <button onClick={handleCreate} className="px-2 py-1 rounded-lg bg-[hsl(var(--accent)/0.2)] text-[hsl(var(--accent))] text-xs hover:bg-[hsl(var(--accent)/0.3)] transition-colors">
                OK
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Room list */}
      <div className="space-y-0.5">
        {rooms.map((room) => {
          const isActive   = pathname === `/rooms/${room.id}`;
          const isInRoom   = currentRoomId === room.id;
          const isSystem   = (SYSTEM_ROOMS as readonly string[]).includes(room.id);
          const canDelete  = isAdmin && !isSystem;

          return (
            <button
              key={room.id}
              onClick={() => handleJoin(room)}
              className={cn(
                'w-full flex items-center gap-2 px-2 py-1.5 rounded-xl text-left transition-all group',
                isActive || isInRoom
                  ? 'bg-[hsl(var(--accent)/0.15)] text-[hsl(var(--accent))]'
                  : 'text-white/50 hover:text-white/80 hover:bg-white/6'
              )}
            >
              <Volume2 size={14} className="shrink-0" />
              <span className="flex-1 text-xs font-medium truncate">{room.name}</span>
              {isSystem && <Lock size={10} className="shrink-0 opacity-30" />}
              {room.users?.length > 0 && (
                <span className="text-[10px] opacity-60">{room.users.length}</span>
              )}
              {canDelete && (
                <button
                  onClick={(e) => handleDelete(e, room.id)}
                  className="opacity-0 group-hover:opacity-100 p-0.5 rounded text-red-400/60 hover:text-red-400 hover:bg-red-500/10 transition-all"
                >
                  <Trash2 size={11} />
                </button>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
