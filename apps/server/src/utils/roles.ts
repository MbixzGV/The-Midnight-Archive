export type Role = 'admin' | 'moderador' | 'vip' | 'member';

export const ROLE_INFO: Record<Role, { label: string; color: string; badge: string }> = {
  admin:     { label: 'Admin',     color: '#ff6b6b', badge: '👑' },
  moderador: { label: 'Moderador', color: '#ffd93d', badge: '⚔' },
  vip:       { label: 'VIP',       color: '#c084fc', badge: '✦' },
  member:    { label: 'Member',    color: '#94a3b8', badge: '◈' },
};
