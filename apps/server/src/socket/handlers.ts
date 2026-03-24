import { Server, Socket } from 'socket.io';
import { v4 as uuidv4 }   from 'uuid';
import { Users, Messages, Rooms } from '../db/jsonDb';
import { ROLE_INFO } from '../utils/roles';

/** Map socketId → username */
const socketToUser = new Map<string, string>();
/** Map username → socketId */
const userToSocket = new Map<string, string>();
/** Map username → currentRoom */
const userRoom     = new Map<string, string>();

function dmKey(a: string, b: string): string {
  return [a, b].sort().join('::');
}

function buildOnlineList(io: Server) {
  const list: any[] = [];
  socketToUser.forEach((username, socketId) => {
    const u = Users.get(username);
    if (!u) return;
    list.push({
      socketId, username,
      color: u.color, avatar: u.avatar, role: u.role,
      roleInfo: ROLE_INFO[u.role],
      currentRoom: userRoom.get(username) || null,
    });
  });
  return list;
}

export function registerSocketHandlers(io: Server) {
  io.on('connection', (socket: Socket) => {
    console.log(`[socket] connect ${socket.id}`);

    // ── Presencia ───────────────────────────────────────────────────────────
    socket.on('user-online', (data: any) => {
      const { username } = data;
      if (!username) return;
      socketToUser.set(socket.id, username);
      userToSocket.set(username, socket.id);
      io.emit('online-list', buildOnlineList(io));
      io.emit('rooms-update', Rooms.list());
    });

    // ── Salas ───────────────────────────────────────────────────────────────
    socket.on('get-rooms', () => {
      socket.emit('rooms-update', Rooms.list());
    });

    socket.on('join-room', ({ room }: { room: string }) => {
      const username = socketToUser.get(socket.id);
      if (!username) return;
      // Leave previous room
      const prev = userRoom.get(username);
      if (prev) {
        socket.leave(prev);
        Rooms.removeUser(prev, username);
      }
      socket.join(room);
      Rooms.addUser(room, username);
      userRoom.set(username, room);
      io.emit('online-list', buildOnlineList(io));
      io.emit('rooms-update', Rooms.list());
    });

    socket.on('leave-room', () => {
      const username = socketToUser.get(socket.id);
      if (!username) return;
      const room = userRoom.get(username);
      if (room) {
        socket.leave(room);
        Rooms.removeUser(room, username);
        userRoom.delete(username);
      }
      io.emit('online-list', buildOnlineList(io));
      io.emit('rooms-update', Rooms.list());
    });

    socket.on('create-room', ({ name }: { name: string }) => {
      const username = socketToUser.get(socket.id);
      const user     = username ? Users.get(username) : null;
      if (!user || (user.role !== 'admin' && user.role !== 'moderador')) return;
      const id = name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
      if (Rooms.get(id)) return;
      Rooms.create({ id, name, system: false, creator: username, users: [] });
      io.emit('rooms-update', Rooms.list());
    });

    socket.on('delete-room', ({ id }: { id: string }) => {
      const username = socketToUser.get(socket.id);
      const user     = username ? Users.get(username) : null;
      if (!user || user.role !== 'admin') return;
      const deleted = Rooms.delete(id);
      if (deleted) io.emit('rooms-update', Rooms.list());
    });

    // ── Chat global ─────────────────────────────────────────────────────────
    socket.on('chat-global', (payload: any) => {
      const username = socketToUser.get(socket.id);
      if (!username) return;
      const msg = {
        id: uuidv4(), from: username, text: payload.text || '',
        image: payload.image, sticker: payload.sticker, audio: payload.audio,
        ts: Date.now(), reactions: {}, pinned: false, type: 'global' as const,
      };
      Messages.addGlobal(msg);
      io.emit('chat-global', msg);

      // Mention notifications
      const mentioned = msg.text.match(/@(\w+)/g)?.map((m) => m.slice(1));
      mentioned?.forEach((name) => {
        const sid = userToSocket.get(name);
        if (sid) io.to(sid).emit('mention', { from: username, text: msg.text, channel: 'global' });
      });
    });

    // ── Chat sala ───────────────────────────────────────────────────────────
    socket.on('chat-room', (payload: any) => {
      const username = socketToUser.get(socket.id);
      const { room } = payload;
      if (!username || !room) return;
      const msg = {
        id: uuidv4(), from: username, text: payload.text || '',
        image: payload.image, sticker: payload.sticker, audio: payload.audio,
        ts: Date.now(), reactions: {}, pinned: false, type: 'room' as const, room,
      };
      Messages.addRoom(room, msg);
      io.to(room).emit('chat-room', msg);
    });

    // ── DMs ─────────────────────────────────────────────────────────────────
    socket.on('chat-dm', (payload: any) => {
      const from = socketToUser.get(socket.id);
      const { to } = payload;
      if (!from || !to) return;
      const key = dmKey(from, to);
      const msg = {
        id: uuidv4(), from, to, text: payload.text || '',
        image: payload.image, sticker: payload.sticker, audio: payload.audio,
        ts: Date.now(), reactions: {}, pinned: false, type: 'dm' as const, dmKey: key,
      };
      Messages.addDM(key, msg);
      socket.emit('chat-dm', msg);
      const toSid = userToSocket.get(to);
      if (toSid) io.to(toSid).emit('chat-dm', msg);
    });

    // ── Mensajes: delete / react / pin ──────────────────────────────────────
    socket.on('delete-message', ({ messageId, channelKey }: any) => {
      const username = socketToUser.get(socket.id);
      const user     = username ? Users.get(username) : null;
      if (!user) return;
      Messages.deleteById(messageId);
      io.emit('msg-deleted', { id: messageId, channelKey });
    });

    socket.on('react-message', ({ messageId, emoji, type, roomId, otherUser }: any) => {
      const username = socketToUser.get(socket.id);
      if (!username) return;
      // Resolve channel key for broadcast
      let channelKey = type === 'global' ? 'global' : roomId || '';
      if (type === 'dm' && otherUser) channelKey = dmKey(username, otherUser);
      // Toggle reaction
      const msgs = Messages.all();
      const find = (arr: any[]) => arr.find((m: any) => m.id === messageId);
      const msg  = find(msgs.global) ||
        Object.values(msgs.rooms).flatMap((a) => a).find((m: any) => m.id === messageId) ||
        Object.values(msgs.dms).flatMap((a) => a).find((m: any) => m.id === messageId);
      if (!msg) return;
      if (!msg.reactions[emoji]) msg.reactions[emoji] = [];
      const idx = msg.reactions[emoji].indexOf(username);
      if (idx >= 0) msg.reactions[emoji].splice(idx, 1);
      else msg.reactions[emoji].push(username);
      Messages.updateReaction(messageId, emoji, msg.reactions[emoji]);
      io.emit('msg-reaction', { messageId, channelKey, emoji, users: msg.reactions[emoji] });
    });

    socket.on('pin-message', ({ messageId, channelKey }: any) => {
      const username = socketToUser.get(socket.id);
      const user     = username ? Users.get(username) : null;
      if (!user || (user.role !== 'admin' && user.role !== 'moderador')) return;
      // Find and toggle pin
      const msgs = Messages.all();
      const find = (arr: any[]) => arr.find((m: any) => m.id === messageId);
      const msg  = find(msgs.global) ||
        Object.values(msgs.rooms).flatMap((a) => a).find((m: any) => m.id === messageId) ||
        Object.values(msgs.dms).flatMap((a) => a).find((m: any) => m.id === messageId);
      if (!msg) return;
      const pinned = !msg.pinned;
      Messages.setPinned(messageId, pinned);
      io.emit('msg-pin-update', { channelKey, message: { ...msg, pinned }, pinned });
    });

    // ── Typing indicators ────────────────────────────────────────────────────
    socket.on('typing-start', ({ channelKey }: any) => {
      const username = socketToUser.get(socket.id);
      if (!username) return;
      socket.broadcast.emit('typing-start', { username, channelKey });
    });

    socket.on('typing-stop', ({ channelKey }: any) => {
      const username = socketToUser.get(socket.id);
      if (!username) return;
      socket.broadcast.emit('typing-stop', { username, channelKey });
    });

    // ── Voz — P2P signaling ──────────────────────────────────────────────────
    socket.on('offer', ({ to, offer }: any) => {
      const toSid = userToSocket.get(to);
      if (toSid) io.to(toSid).emit('offer', { from: socketToUser.get(socket.id), offer });
    });

    socket.on('answer', ({ to, answer }: any) => {
      const toSid = userToSocket.get(to);
      if (toSid) io.to(toSid).emit('answer', { from: socketToUser.get(socket.id), answer });
    });

    socket.on('ice-candidate', ({ to, candidate }: any) => {
      const toSid = userToSocket.get(to);
      if (toSid) io.to(toSid).emit('ice-candidate', { from: socketToUser.get(socket.id), candidate });
    });

    // ── Voz — estado (mute/deafen/speaking) ─────────────────────────────────
    socket.on('toggle-mute',   ({ muted }:    any) => {
      const room = userRoom.get(socketToUser.get(socket.id) || '');
      if (room) io.to(room).emit('voice-state', { socketId: socket.id, muted });
    });

    socket.on('toggle-deafen', ({ deafened }: any) => {
      const room = userRoom.get(socketToUser.get(socket.id) || '');
      if (room) io.to(room).emit('voice-state', { socketId: socket.id, deafened });
    });

    socket.on('speaking', ({ speaking }: any) => {
      const room = userRoom.get(socketToUser.get(socket.id) || '');
      if (room) io.to(room).emit('voice-state', { socketId: socket.id, speaking });
    });

    socket.on('toggle-screen', ({ sharing }: any) => {
      const room = userRoom.get(socketToUser.get(socket.id) || '');
      if (room) io.to(room).emit('voice-state', { socketId: socket.id, sharing });
    });

    // ── Screen share signaling ───────────────────────────────────────────────
    socket.on('viewer-wants-stream', ({ to }: any) => {
      io.to(to).emit('viewer-wants-stream', { from: socket.id });
    });
    socket.on('stream-offer',  ({ to, offer }:     any) => io.to(to).emit('stream-offer',  { from: socket.id, offer }));
    socket.on('stream-answer', ({ to, answer }:    any) => io.to(to).emit('stream-answer', { from: socket.id, answer }));
    socket.on('stream-ice',    ({ to, candidate }: any) => io.to(to).emit('stream-ice',    { from: socket.id, candidate }));

    // ── Admin — kick ─────────────────────────────────────────────────────
    socket.on('admin-kick', ({ username }: any) => {
      const sender = Users.get(socketToUser.get(socket.id) || '');
      if (!sender || sender.role !== 'admin') return;
      const targetSid = userToSocket.get(username);
      if (!targetSid) return;
      io.to(targetSid).emit('kicked');
      io.sockets.sockets.get(targetSid)?.disconnect(true);
    });

    socket.on('admin-action', () => {
      io.emit('online-list', buildOnlineList(io));
    });

    // ── Disconnect ───────────────────────────────────────────────────────────
    socket.on('disconnect', () => {
      const username = socketToUser.get(socket.id);
      if (username) {
        const room = userRoom.get(username);
        if (room) {
          Rooms.removeUser(room, username);
          io.to(room).emit('peer-left-room', { socketId: socket.id, username });
          userRoom.delete(username);
        }
        socketToUser.delete(socket.id);
        userToSocket.delete(username);
        io.emit('online-list', buildOnlineList(io));
        io.emit('rooms-update', Rooms.list());
      }
      console.log(`[socket] disconnect ${socket.id}`);
    });
  });
}
