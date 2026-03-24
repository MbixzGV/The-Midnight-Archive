'use client';
import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Users, MessageSquare, Shield, Ban, Tag,
  BarChart3, Trash2, Crown, X, ChevronDown,
} from 'lucide-react';
import { GlassCard }    from '@/components/glass/GlassCard';
import { GlassButton }  from '@/components/glass/GlassButton';
import { GlassInput }   from '@/components/glass/GlassInput';
import { GlassModal }   from '@/components/glass/GlassModal';
import { useAuthStore } from '@/stores/useAuthStore';
import { useSocket }    from '@/hooks/useSocket';
import { useUIStore }   from '@/stores/useUIStore';
import { ROLE_INFO }    from '@/lib/types';
import type { Role }    from '@/lib/types';

type Tab = 'users' | 'stats' | 'rooms';

interface AdminUser {
  username: string; color: string; role: Role; banned: boolean;
  tag: string | null; tagColor: string | null; createdAt: string;
}

interface AdminStats {
  users: number;
  messages: { global: number; rooms: number; dms: number };
}

export function AdminPanel() {
  const { user }          = useAuthStore();
  const { socket }        = useSocket();
  const { addToast }      = useUIStore();
  const [tab, setTab]     = useState<Tab>('users');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [search, setSearch] = useState('');
  const [tagModal, setTagModal] = useState<{ user: AdminUser } | null>(null);
  const [tagForm, setTagForm]   = useState({ tag: '', tagColor: '#c084fc' });
  const [loading, setLoading]   = useState(false);

  const isAdmin = user?.role === 'admin';
  if (!isAdmin) return (
    <div className="flex items-center justify-center h-full text-white/30 text-sm">
      Sin permisos de administrador
    </div>
  );

  const fetchUsers = useCallback(async () => {
    const res  = await fetch('/api/admin/users');
    if (res.ok) setUsers(await res.json());
  }, []);

  const fetchStats = useCallback(async () => {
    const res  = await fetch('/api/admin/stats');
    if (res.ok) setStats(await res.json());
  }, []);

  useEffect(() => {
    fetchUsers();
    fetchStats();
  }, [fetchUsers, fetchStats]);

  const act = async (url: string, body: object) => {
    setLoading(true);
    try {
      const res  = await fetch(url, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(body),
      });
      const data = await res.json();
      if (data.ok) {
        addToast('Acción completada', 'success');
        fetchUsers();
        // Notify via socket so UI updates in real time
        socket?.emit('admin-action', { type: 'refresh' });
      } else {
        addToast(data.error || 'Error', 'error');
      }
    } finally {
      setLoading(false);
    }
  };

  const setRole  = (username: string, role: Role) => act('/api/admin/set-role', { username, role });
  const ban      = (username: string)              => act('/api/admin/ban',      { username });
  const unban    = (username: string)              => act('/api/admin/unban',    { username });
  const kick     = (username: string)              => socket?.emit('admin-kick', { username });
  const applyTag = ()                              => act('/api/admin/set-tag',  { username: tagModal?.user.username, ...tagForm });

  const filtered = users.filter((u) =>
    u.username.toLowerCase().includes(search.toLowerCase())
  );

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: 'users', label: 'Usuarios',    icon: <Users size={14} /> },
    { id: 'stats', label: 'Estadísticas', icon: <BarChart3 size={14} /> },
  ];

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-3 px-6 py-4 border-b border-white/8">
        <Shield size={18} className="text-[hsl(var(--accent))]" />
        <h1 className="text-base font-bold text-white/90">Panel de Administración</h1>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 px-6 py-3 border-b border-white/8">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-all ${
              tab === t.id
                ? 'bg-[hsl(var(--accent)/0.15)] text-[hsl(var(--accent))] border border-[hsl(var(--accent)/0.3)]'
                : 'text-white/40 hover:text-white/70 hover:bg-white/5'
            }`}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {/* ── Users tab ──────────────────────────────────────────────────── */}
        {tab === 'users' && (
          <div className="space-y-3">
            <GlassInput
              placeholder="Buscar usuario..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />

            {filtered.map((u) => {
              const roleInfo = ROLE_INFO[u.role];
              return (
                <GlassCard key={u.username} intensity="sm" hover="none" className="p-4">
                  <div className="flex items-center gap-3">
                    {/* Avatar */}
                    <div
                      className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold shrink-0"
                      style={{ background: `${u.color}22`, color: u.color }}
                    >
                      {u.username[0]?.toUpperCase()}
                    </div>

                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-white/90" style={{ color: u.color }}>
                          {u.username}
                        </span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded-md border"
                          style={{ color: roleInfo.color, borderColor: `${roleInfo.color}44`, background: `${roleInfo.color}11` }}>
                          {roleInfo.badge} {roleInfo.label}
                        </span>
                        {u.tag && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-md border"
                            style={{ color: u.tagColor || '#c084fc', borderColor: `${u.tagColor || '#c084fc'}44` }}>
                            {u.tag}
                          </span>
                        )}
                        {u.banned && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-red-500/15 border border-red-500/30 text-red-400">
                            BANEADO
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-white/30 mt-0.5">
                        Desde {new Date(u.createdAt).toLocaleDateString('es-CL')}
                      </p>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-1 shrink-0 flex-wrap justify-end">
                      {/* Role selector */}
                      <select
                        value={u.role}
                        onChange={(e) => setRole(u.username, e.target.value as Role)}
                        disabled={u.username === user?.username}
                        className="bg-white/5 border border-white/10 rounded-lg px-2 py-1 text-xs text-white/70 outline-none focus:border-[hsl(var(--accent)/0.4)] disabled:opacity-30"
                      >
                        <option value="member">◈ Member</option>
                        <option value="vip">✦ VIP</option>
                        <option value="moderador">⚔ Mod</option>
                        <option value="admin">👑 Admin</option>
                      </select>

                      {/* Tag */}
                      <GlassButton size="sm" variant="ghost"
                        onClick={() => { setTagModal({ user: u }); setTagForm({ tag: u.tag || '', tagColor: u.tagColor || '#c084fc' }); }}>
                        <Tag size={11} /> Tag
                      </GlassButton>

                      {/* Kick */}
                      <GlassButton size="sm" variant="ghost" onClick={() => kick(u.username)}
                        disabled={u.username === user?.username}>
                        <X size={11} /> Kick
                      </GlassButton>

                      {/* Ban / Unban */}
                      {u.banned
                        ? <GlassButton size="sm" variant="accent" onClick={() => unban(u.username)}>
                            Desbanear
                          </GlassButton>
                        : <GlassButton size="sm" variant="destructive" onClick={() => ban(u.username)}
                            disabled={u.username === user?.username}>
                            <Ban size={11} /> Ban
                          </GlassButton>
                      }
                    </div>
                  </div>
                </GlassCard>
              );
            })}
          </div>
        )}

        {/* ── Stats tab ─────────────────────────────────────────────────── */}
        {tab === 'stats' && stats && (
          <div className="grid grid-cols-2 gap-4">
            {[
              { label: 'Usuarios registrados', value: stats.users,                   icon: <Users size={20} /> },
              { label: 'Mensajes globales',     value: stats.messages.global,         icon: <MessageSquare size={20} /> },
              { label: 'Mensajes en salas',     value: stats.messages.rooms,          icon: <MessageSquare size={20} /> },
              { label: 'Mensajes directos',     value: stats.messages.dms,            icon: <MessageSquare size={20} /> },
              { label: 'Total mensajes',        value: Object.values(stats.messages).reduce((a, b) => a + b, 0), icon: <BarChart3 size={20} /> },
            ].map((s) => (
              <GlassCard key={s.label} intensity="sm" hover="glow" className="p-5">
                <div className="flex items-center gap-3 mb-2 text-[hsl(var(--accent))]">
                  {s.icon}
                </div>
                <p className="text-2xl font-bold text-white/90">{s.value.toLocaleString('es-CL')}</p>
                <p className="text-xs text-white/40 mt-1">{s.label}</p>
              </GlassCard>
            ))}
          </div>
        )}
      </div>

      {/* Tag modal */}
      <GlassModal
        open={!!tagModal}
        onClose={() => setTagModal(null)}
        title={`Tag para @${tagModal?.user.username}`}
        size="sm"
      >
        <div className="space-y-3">
          <GlassInput
            label="Texto del tag"
            placeholder="Ej: Staff, Fundador…"
            value={tagForm.tag}
            onChange={(e) => setTagForm((f) => ({ ...f, tag: e.target.value }))}
          />
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-white/60 uppercase tracking-wider">Color</label>
            <div className="flex items-center gap-2">
              <input type="color" value={tagForm.tagColor}
                onChange={(e) => setTagForm((f) => ({ ...f, tagColor: e.target.value }))}
                className="w-8 h-8 rounded-lg cursor-pointer bg-transparent border border-white/20" />
              <span className="text-xs font-mono" style={{ color: tagForm.tagColor }}>{tagForm.tagColor}</span>
            </div>
          </div>
          <div className="flex gap-2 pt-1">
            <GlassButton variant="solid" className="flex-1" loading={loading} onClick={() => { applyTag(); setTagModal(null); }}>
              Aplicar tag
            </GlassButton>
            <GlassButton variant="ghost" onClick={() => setTagModal(null)}>Cancelar</GlassButton>
          </div>
        </div>
      </GlassModal>
    </div>
  );
}
