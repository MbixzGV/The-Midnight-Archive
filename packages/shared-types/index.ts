/**
 * Shared types — usados tanto por apps/web como apps/server
 * Re-exporta los tipos canónicos desde web/lib/types.ts
 */

export type Role     = 'admin' | 'moderador' | 'vip' | 'member';
export type MsgType  = 'global' | 'room' | 'dm';

export interface RoleInfo { label: string; color: string; badge: string; }

export interface User {
  username:   string; color: string; role: Role; roleInfo: RoleInfo;
  avatar: string | null; avatarPos: { x: number; y: number };
  banner: string | null; bannerPos: { x: number; y: number };
  bio: string; tag: string | null; tagColor: string | null;
  friends: string[]; friendRequests: string[];
}

export interface Message {
  id: string; from: string; to?: string | null; text: string;
  image?: string; sticker?: string; audio?: string;
  ts: number; reactions: Record<string, string[]>;
  pinned: boolean; type: MsgType; room?: string; dmKey?: string;
}

export interface Room {
  id: string; name: string; system: boolean; creator?: string; users: string[];
}
