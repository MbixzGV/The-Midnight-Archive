'use client';
import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Play, Pause, SkipForward, Square, Music, Search } from 'lucide-react';
import { useSocket }    from '@/hooks/useSocket';
import { useAuthStore } from '@/stores/useAuthStore';
import { GlassCard }    from '@/components/glass/GlassCard';
import type { BotState } from '@/lib/types';

function BotBtn({
  onClick, disabled, danger, children
}: { onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`p-1.5 rounded-lg text-sm transition-all disabled:opacity-30 ${
        danger
          ? 'text-red-400/70 hover:text-red-400 hover:bg-red-500/10'
          : 'text-white/50 hover:text-white/90 hover:bg-white/8'
      }`}
    >
      {children}
    </button>
  );
}

export function MusicPlayer() {
  const { socket, botPlay, botSkip, botPause, botStop, botSearch } = useSocket();
  const { user }             = useAuthStore();
  const [botState, setBotState]       = useState<BotState | null>(null);
  const [searchQuery, setQuery]       = useState('');
  const [searchResults, setResults]   = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    if (!socket) return;
    socket.emit('bot-get-state');
    socket.on('bot-state', setBotState);
    socket.on('bot-search-results', (results) => {
      setResults(results);
      setIsSearching(false);
    });
    return () => {
      socket.off('bot-state', setBotState);
      socket.off('bot-search-results');
    };
  }, [socket]);

  // Stream audio via <audio> — NO usar fetch()
  useEffect(() => {
    if (!audioRef.current || !botState?.playing) return;
    const streamUrl = `${process.env.NEXT_PUBLIC_SERVER_URL}/bot/stream`;
    if (audioRef.current.src !== streamUrl) {
      audioRef.current.src = streamUrl;
      audioRef.current.play().catch(() => {});
    }
  }, [botState?.playing]);

  if (!botState) return null;

  return (
    <GlassCard intensity="sm" hover="none" className="p-3 mx-2 mb-2">
      <audio ref={audioRef} hidden preload="none" />

      {/* Track actual */}
      <AnimatePresence mode="wait">
        {botState.currentTrack && (
          <motion.div
            key={botState.currentTrack.title}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="flex items-center gap-2 mb-2"
          >
            {botState.currentTrack.thumbnail && (
              <img src={botState.currentTrack.thumbnail} alt="thumb"
                className="w-8 h-8 rounded object-cover shrink-0" />
            )}
            {!botState.currentTrack.thumbnail && (
              <div className="w-8 h-8 rounded bg-[hsl(var(--accent)/0.15)] flex items-center justify-center shrink-0">
                <Music size={12} className="text-[hsl(var(--accent))]" />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-medium truncate text-white/90">{botState.currentTrack.title}</p>
              <p className="text-[10px] text-white/40">pedido por {botState.currentTrack.requestedBy}</p>
            </div>
          </motion.div>
        )}
        {!botState.currentTrack && (
          <motion.p key="idle" className="text-xs text-white/30 mb-2 text-center">
            Sin reproducción activa
          </motion.p>
        )}
      </AnimatePresence>

      {/* Controls */}
      <div className="flex items-center gap-1 mb-2">
        <BotBtn onClick={botPause} disabled={!botState.playing}>
          {botState.paused ? <Play size={12} /> : <Pause size={12} />}
        </BotBtn>
        <BotBtn onClick={botSkip}  disabled={!botState.playing}>
          <SkipForward size={12} />
        </BotBtn>
        <BotBtn onClick={botStop}  disabled={!botState.playing} danger>
          <Square size={12} />
        </BotBtn>
        <span className="ml-auto text-[10px] text-white/30">{botState.queue.length} en cola</span>
      </div>

      {/* Search */}
      <div className="flex gap-1">
        <input
          className="flex-1 bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-xs text-white/80 outline-none focus:border-[hsl(var(--accent)/0.5)] transition-colors"
          placeholder="Buscar canción..."
          value={searchQuery}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && searchQuery.trim()) {
              setIsSearching(true);
              botSearch(searchQuery.trim());
            }
          }}
        />
        <button
          onClick={() => { if (searchQuery.trim()) { setIsSearching(true); botSearch(searchQuery.trim()); } }}
          className="px-2 py-1 bg-[hsl(var(--accent)/0.15)] border border-[hsl(var(--accent)/0.3)] rounded-lg text-xs text-[hsl(var(--accent))] hover:bg-[hsl(var(--accent)/0.25)] transition-colors"
        >
          {isSearching ? <span className="w-3 h-3 rounded-full border border-current border-t-transparent animate-spin block" /> : <Search size={11} />}
        </button>
      </div>

      {/* Search results */}
      <AnimatePresence>
        {searchResults.length > 0 && (
          <motion.ul
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="mt-1.5 space-y-0.5 max-h-28 overflow-y-auto"
          >
            {searchResults.slice(0, 5).map((r, i) => (
              <li key={i}>
                <button
                  onClick={() => {
                    if (user) botPlay(r.url || r.title, user.username);
                    setResults([]);
                    setQuery('');
                  }}
                  className="w-full text-left px-2 py-1 rounded-lg text-[11px] text-white/70 hover:bg-white/8 hover:text-white/90 transition-colors truncate"
                >
                  {r.title}
                </button>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </GlassCard>
  );
}
