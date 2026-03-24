'use client';
import { useState } from 'react';
import { useRouter }     from 'next/navigation';
import { UserPlus, Check, X, MessageCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn }            from '@/lib/utils';
import { useAuthStore }  from '@/stores/useAuthStore';
import { useUserStore }  from '@/stores/useUserStore';
import { useUIStore }    from '@/stores/useUIStore';

export function FriendsPanel() {
  const router           = useRouter();
  const { user, updateProfile } = useAuthStore();
  const { onlineList }   = useUserStore();
  const { addToast }     = useUIStore();
  const [addInput, setAddInput] = useState('');
  const [loading, setLoading]   = useState<string | null>(null);

  if (!user) return null;

  const friends     = user.friends ?? [];
  const requests    = user.friendRequests ?? [];

  // Enrich friends with online status
  const enriched = friends.map((f) => ({
    username: f,
    isOnline: onlineList.some((u) => u.username === f),
  })).sort((a, b) => (b.isOnline ? 1 : 0) - (a.isOnline ? 1 : 0));

  const sendRequest = async () => {
    const target = addInput.trim();
    if (!target || target === user.username) return;
    setLoading('send');
    try {
      const res  = await fetch('/api/friends/request', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: target }),
      });
      const data = await res.json();
      if (data.ok) { addToast(`Solicitud enviada a ${target}`, 'success'); setAddInput(''); }
      else addToast(data.error || 'Error', 'error');
    } finally { setLoading(null); }
  };

  const accept = async (from: string) => {
    setLoading(from);
    try {
      const res  = await fetch('/api/friends/accept', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from }),
      });
      const data = await res.json();
      if (data.ok) {
        updateProfile({
          friends:        [...friends, from],
          friendRequests: requests.filter((r) => r !== from),
        });
        addToast(`¡Ahora eres amigo de ${from}!`, 'success');
      }
    } finally { setLoading(null); }
  };

  const decline = (from: string) => {
    updateProfile({ friendRequests: requests.filter((r) => r !== from) });
  };

  const remove = async (target: string) => {
    try {
      await fetch('/api/friends/remove', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target }),
      });
      updateProfile({ friends: friends.filter((f) => f !== target) });
    } catch { /* silent */ }
  };

  return (
    <div className="px-2 pb-2">
      <div className="px-1 py-1.5 mb-2">
        <span className="text-[10px] font-semibold text-white/30 uppercase tracking-widest">
          Amigos — {enriched.filter((f) => f.isOnline).length}/{enriched.length} en línea
        </span>
      </div>

      {/* Pending requests */}
      <AnimatePresence>
        {requests.map((from) => (
          <motion.div
            key={from}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="flex items-center gap-2 px-2 py-1.5 mb-1 rounded-xl bg-[hsl(var(--accent)/0.08)] border border-[hsl(var(--accent)/0.2)]"
          >
            <div className="w-6 h-6 rounded-full bg-white/10 flex items-center justify-center text-xs font-bold text-white/70 shrink-0">
              {from[0]?.toUpperCase()}
            </div>
            <p className="flex-1 text-xs text-white/80 truncate">{from}</p>
            <button
              onClick={() => accept(from)}
              disabled={loading === from}
              className="p-1 rounded-lg text-green-400 hover:bg-green-500/10 transition-all"
            >
              <Check size={12} />
            </button>
            <button
              onClick={() => decline(from)}
              className="p-1 rounded-lg text-red-400/70 hover:bg-red-500/10 transition-all"
            >
              <X size={12} />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>

      {/* Friends list */}
      <div className="space-y-0.5 mb-3">
        {enriched.map(({ username, isOnline }) => (
          <div key={username}
            className="flex items-center gap-2 px-2 py-1.5 rounded-xl hover:bg-white/5 group"
          >
            <div className="relative shrink-0">
              <div className="w-6 h-6 rounded-full bg-white/10 flex items-center justify-center text-xs font-bold text-white/70">
                {username[0]?.toUpperCase()}
              </div>
              {isOnline && (
                <span className="absolute -bottom-px -right-px w-2 h-2 rounded-full bg-green-500 border border-black" />
              )}
            </div>
            <p className={cn('flex-1 text-xs truncate', isOnline ? 'text-white/80' : 'text-white/35')}>
              {username}
            </p>
            <div className="hidden group-hover:flex items-center gap-0.5">
              <button
                onClick={() => router.push(`/dms/${encodeURIComponent(username)}`)}
                className="p-1 rounded-lg text-white/30 hover:text-[hsl(var(--accent))] hover:bg-[hsl(var(--accent)/0.1)] transition-all"
              >
                <MessageCircle size={11} />
              </button>
              <button
                onClick={() => remove(username)}
                className="p-1 rounded-lg text-white/30 hover:text-red-400 hover:bg-red-500/10 transition-all"
              >
                <X size={11} />
              </button>
            </div>
          </div>
        ))}
        {enriched.length === 0 && (
          <p className="text-xs text-white/20 px-2 py-1">Sin amigos todavía</p>
        )}
      </div>

      {/* Add friend */}
      <div className="flex gap-1 px-1">
        <input
          value={addInput}
          onChange={(e) => setAddInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && sendRequest()}
          placeholder="Agregar por usuario..."
          className="flex-1 bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-xs text-white/80 outline-none focus:border-[hsl(var(--accent)/0.5)] transition-colors placeholder:text-white/25"
        />
        <button
          onClick={sendRequest}
          disabled={!addInput.trim() || loading === 'send'}
          className="p-1.5 rounded-lg bg-[hsl(var(--accent)/0.15)] border border-[hsl(var(--accent)/0.3)] text-[hsl(var(--accent))] hover:bg-[hsl(var(--accent)/0.25)] disabled:opacity-30 transition-all"
        >
          <UserPlus size={12} />
        </button>
      </div>
    </div>
  );
}
