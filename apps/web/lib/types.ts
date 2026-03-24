// ─────────────────────────────────────────────────────────────────────────────
// The Midnight Archive — Global Types
// ─────────────────────────────────────────────────────────────────────────────

export type Role = 'admin' | 'moderador' | 'vip' | 'member';

export interface RoleInfo {
  label:  string;
  color:  string;
  badge:  string;
}

export const ROLE_INFO: Record<Role, RoleInfo> = {
  admin:     { label: 'Admin',      color: '#ff6b6b', badge: '👑' },
  moderador: { label: 'Moderador',  color: '#ffd93d', badge: '⚔' },
  vip:       { label: 'VIP',        color: '#c084fc', badge: '✦' },
  member:    { label: 'Member',     color: '#94a3b8', badge: '◈' },
};

export interface User {
  username:    string;
  color:       string;
  role:        Role;
  roleInfo:    RoleInfo;
  avatar:      string | null;
  avatarPos:   { x: number; y: number };
  banner:      string | null;
  bannerPos:   { x: number; y: number };
  bio:         string;
  tag:         string | null;
  tagColor:    string | null;
  friends:     string[];
  friendRequests: string[];
}

export type MsgType = 'global' | 'room' | 'dm';

export interface Message {
  id:        string;
  from:      string;
  to?:       string | null;
  text:      string;
  image?:    string;
  sticker?:  string;
  audio?:    string;
  ts:        number;
  reactions: Record<string, string[]>; // emoji → [username, ...]
  pinned:    boolean;
  type:      MsgType;
  room?:     string;
  dmKey?:    string;
}

export interface Room {
  id:       string;
  name:     string;
  system:   boolean;
  creator?: string;
  users:    string[];
}

export interface Peer {
  socketId: string;
  username: string;
  color:    string;
  avatar:   string | null;
  stream:   MediaStream | null;
  muted:    boolean;
  deafened: boolean;
  speaking: boolean;
  sharing:  boolean;
}

export interface BotTrack {
  title:        string;
  url:          string;
  thumbnail?:   string;
  requestedBy:  string;
}

export interface BotState {
  playing:       boolean;
  paused:        boolean;
  currentTrack:  BotTrack | null;
  queue:         BotTrack[];
  room:          string | null;
}

export interface Toast {
  id:      string;
  message: string;
  type:    'info' | 'success' | 'error' | 'warning';
}

export interface FriendRequest {
  from:      string;
  to:        string;
  createdAt: number;
}

// Socket.io emitter payloads
export interface JoinRoomPayload  { room: string; }
export interface ChatPayload      { text?: string; image?: string; sticker?: string; audio?: string; ts: number; }
export interface DMPayload        extends ChatPayload { to: string; }
export interface RoomChatPayload  extends ChatPayload { room: string; }
export interface ReactionPayload  { messageId: string; emoji: string; type: MsgType; roomId?: string; otherUser?: string; }

// Mediasoup types (simplified re-exports for consuming code)
export interface SFUJoinResponse {
  rtpCapabilities:    object;
  sendTransportParams: object;
  recvTransportParams: object;
}
