/**
 * JSON file storage — preserva compatibilidad completa con archive-9.zip
 * (users.json, messages.json, rooms.json)
 *
 * Drop-in replacement: mismos métodos que server.js v7.8 usaba.
 * Fase 2: migrar a PostgreSQL con scripts/migrate-json-to-pg.ts
 */

import fs   from 'fs';
import path from 'path';

const DATA_DIR = process.env.DATA_DIR || path.resolve(process.cwd(), '../../archive-9');

function readJson<T>(file: string, fallback: T): T {
  const fp = path.join(DATA_DIR, file);
  try {
    return JSON.parse(fs.readFileSync(fp, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJson(file: string, data: unknown): void {
  const fp = path.join(DATA_DIR, file);
  fs.writeFileSync(fp, JSON.stringify(data, null, 2), 'utf8');
}

// ── Types ──────────────────────────────────────────────────────────────────

export interface DbUser {
  username:   string;
  hash:       string;
  migrated?:  boolean;
  color:      string;
  role:       'admin' | 'moderador' | 'vip' | 'member';
  avatar:     string | null;
  avatarPos:  { x: number; y: number };
  banner:     string | null;
  bannerPos:  { x: number; y: number };
  bio:        string;
  tag:        string | null;
  tagColor:   string | null;
  friends:    string[];
  friendRequests: string[];
  banned:     boolean;
  createdAt:  string;
}

export interface DbMessage {
  id:        string;
  from:      string;
  to?:       string;
  text:      string;
  image?:    string;
  sticker?:  string;
  audio?:    string;
  ts:        number;
  reactions: Record<string, string[]>;
  pinned:    boolean;
  type:      'global' | 'room' | 'dm';
  room?:     string;
  dmKey?:    string;
}

export interface DbRoom {
  id:       string;
  name:     string;
  system:   boolean;
  creator?: string;
  users:    string[];
}

// ── Users ──────────────────────────────────────────────────────────────────

type UsersFile = Record<string, DbUser>;

export const Users = {
  all(): UsersFile {
    return readJson<UsersFile>('users.json', {});
  },
  get(username: string): DbUser | undefined {
    return this.all()[username];
  },
  set(username: string, data: DbUser): void {
    const all = this.all();
    all[username] = data;
    writeJson('users.json', all);
  },
  update(username: string, fields: Partial<DbUser>): DbUser | null {
    const all  = this.all();
    const user = all[username];
    if (!user) return null;
    Object.assign(user, fields);
    writeJson('users.json', all);
    return user;
  },
};

// ── Messages ───────────────────────────────────────────────────────────────

interface MessagesFile {
  global: DbMessage[];
  rooms:  Record<string, DbMessage[]>;
  dms:    Record<string, DbMessage[]>;
}

export const Messages = {
  all(): MessagesFile {
    return readJson<MessagesFile>('messages.json', { global: [], rooms: {}, dms: {} });
  },
  save(data: MessagesFile): void {
    writeJson('messages.json', data);
  },
  addGlobal(msg: DbMessage): void {
    const all = this.all();
    all.global.push(msg);
    // Keep last 5000
    if (all.global.length > 5000) all.global = all.global.slice(-5000);
    this.save(all);
  },
  addRoom(roomId: string, msg: DbMessage): void {
    const all = this.all();
    if (!all.rooms[roomId]) all.rooms[roomId] = [];
    all.rooms[roomId].push(msg);
    if (all.rooms[roomId].length > 2000) all.rooms[roomId] = all.rooms[roomId].slice(-2000);
    this.save(all);
  },
  addDM(key: string, msg: DbMessage): void {
    const all = this.all();
    if (!all.dms[key]) all.dms[key] = [];
    all.dms[key].push(msg);
    if (all.dms[key].length > 1000) all.dms[key] = all.dms[key].slice(-1000);
    this.save(all);
  },
  getGlobal(before?: number, limit = 50): DbMessage[] {
    const msgs = this.all().global;
    const filtered = before ? msgs.filter((m) => m.ts < before) : msgs;
    return filtered.slice(-limit);
  },
  getRoom(roomId: string, before?: number, limit = 50): DbMessage[] {
    const msgs = (this.all().rooms[roomId] || []);
    const filtered = before ? msgs.filter((m) => m.ts < before) : msgs;
    return filtered.slice(-limit);
  },
  getDM(key: string, before?: number, limit = 50): DbMessage[] {
    const msgs = (this.all().dms[key] || []);
    const filtered = before ? msgs.filter((m) => m.ts < before) : msgs;
    return filtered.slice(-limit);
  },
  deleteById(msgId: string): void {
    const all = this.all();
    all.global = all.global.filter((m) => m.id !== msgId);
    for (const r of Object.keys(all.rooms))
      all.rooms[r] = all.rooms[r].filter((m) => m.id !== msgId);
    for (const d of Object.keys(all.dms))
      all.dms[d] = all.dms[d].filter((m) => m.id !== msgId);
    this.save(all);
  },
  updateReaction(msgId: string, emoji: string, users: string[]): void {
    const all = this.all();
    const update = (arr: DbMessage[]) => {
      const m = arr.find((x) => x.id === msgId);
      if (m) m.reactions[emoji] = users;
    };
    update(all.global);
    Object.values(all.rooms).forEach(update);
    Object.values(all.dms).forEach(update);
    this.save(all);
  },
  setPinned(msgId: string, pinned: boolean): void {
    const all = this.all();
    const set = (arr: DbMessage[]) => {
      const m = arr.find((x) => x.id === msgId);
      if (m) m.pinned = pinned;
    };
    set(all.global);
    Object.values(all.rooms).forEach(set);
    Object.values(all.dms).forEach(set);
    this.save(all);
  },
};

// ── Rooms ──────────────────────────────────────────────────────────────────

type RoomsFile = Record<string, DbRoom>;

const DEFAULT_ROOMS: RoomsFile = {
  void:    { id: 'void',    name: 'void',    system: true, users: [] },
  archive: { id: 'archive', name: 'archive', system: true, users: [] },
  depths:  { id: 'depths',  name: 'depths',  system: true, users: [] },
  static:  { id: 'static',  name: 'static',  system: true, users: [] },
};

export const Rooms = {
  all(): RoomsFile {
    return { ...DEFAULT_ROOMS, ...readJson<RoomsFile>('rooms.json', {}) };
  },
  list(): DbRoom[] {
    return Object.values(this.all());
  },
  get(id: string): DbRoom | undefined {
    return this.all()[id];
  },
  create(room: DbRoom): void {
    const all = readJson<RoomsFile>('rooms.json', {});
    all[room.id] = room;
    writeJson('rooms.json', all);
  },
  delete(id: string): boolean {
    if (DEFAULT_ROOMS[id]) return false; // cannot delete system rooms
    const all = readJson<RoomsFile>('rooms.json', {});
    if (!all[id]) return false;
    delete all[id];
    writeJson('rooms.json', all);
    return true;
  },
  addUser(roomId: string, username: string): void {
    const all  = readJson<RoomsFile>('rooms.json', {});
    const room = all[roomId] || DEFAULT_ROOMS[roomId];
    if (!room) return;
    if (!room.users.includes(username)) room.users.push(username);
    if (!DEFAULT_ROOMS[roomId]) all[roomId] = room;
    writeJson('rooms.json', all);
  },
  removeUser(roomId: string, username: string): void {
    const all = readJson<RoomsFile>('rooms.json', {});
    const room = all[roomId];
    if (room) {
      room.users = room.users.filter((u) => u !== username);
      writeJson('rooms.json', all);
    }
  },
};
