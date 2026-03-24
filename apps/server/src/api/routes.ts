import { Router, Request, Response } from 'express';
import multer  from 'multer';
import path    from 'path';
import { v4 as uuidv4 } from 'uuid';
import { Users, Messages, Rooms } from '../db/jsonDb';
import { verifyPassword, hashPassword, migrateHashIfNeeded } from '../auth/hash';
import { ROLE_INFO } from '../utils/roles';

const router = Router();

// ── Multer upload (imágenes / audio) ──────────────────────────────────────
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, path.resolve(process.cwd(), '../../archive-9/uploads')),
  filename:    (_req, file, cb) => cb(null, `${Date.now()}-${uuidv4()}${path.extname(file.originalname)}`),
});
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB — igual que maxHttpBufferSize
});

// ── Auth ───────────────────────────────────────────────────────────────────

router.post('/register', async (req: Request, res: Response) => {
  const { username, password } = req.body;
  if (!username || !password) return res.json({ ok: false, error: 'Campos requeridos' });
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) return res.json({ ok: false, error: 'Username inválido' });
  if (password.length < 6) return res.json({ ok: false, error: 'Contraseña muy corta' });
  if (Users.get(username)) return res.json({ ok: false, error: 'Usuario ya existe' });

  const hash = await hashPassword(password);
  const now  = new Date().toISOString();
  const user = {
    username, hash, migrated: true,
    color: '#5b8cff', role: 'member' as const,
    avatar: null, avatarPos: { x: 50, y: 50 },
    banner: null, bannerPos: { x: 50, y: 50 },
    bio: '', tag: null, tagColor: null,
    friends: [], friendRequests: [], banned: false, createdAt: now,
  };
  Users.set(username, user);
  const { hash: _h, ...safeUser } = user;
  res.json({ ok: true, user: { ...safeUser, roleInfo: ROLE_INFO[user.role] } });
});

router.post('/login', async (req: Request, res: Response) => {
  const { username, password } = req.body;
  const user = Users.get(username);
  if (!user) return res.json({ ok: false, error: 'Usuario no encontrado' });
  if (user.banned) return res.json({ ok: false, error: 'Cuenta suspendida' });

  const valid = await verifyPassword(password, user.hash, user.migrated ?? false);
  if (!valid) return res.json({ ok: false, error: 'Contraseña incorrecta' });

  // Migración transparente SHA-256 → bcrypt
  const newHash = await migrateHashIfNeeded(password, user);
  if (newHash) Users.update(username, { hash: newHash, migrated: true });

  const { hash: _h, ...safeUser } = user;
  res.json({ ok: true, user: { ...safeUser, roleInfo: ROLE_INFO[user.role] } });
});

// ── Mensajes ───────────────────────────────────────────────────────────────

router.get('/messages/global', (req: Request, res: Response) => {
  const before = req.query.before ? Number(req.query.before) : undefined;
  const limit  = Number(req.query.limit) || 50;
  res.json(Messages.getGlobal(before, limit));
});

router.get('/messages/room/:id', (req: Request, res: Response) => {
  const before = req.query.before ? Number(req.query.before) : undefined;
  const limit  = Number(req.query.limit) || 50;
  res.json(Messages.getRoom(req.params.id, before, limit));
});

router.get('/messages/dm/:other/me', (req: Request, res: Response) => {
  // dmKey — MUST match client: [a,b].sort().join('::')
  const me    = (req as any).user?.username;
  const other = req.params.other;
  if (!me) return res.status(401).json({ error: 'No autenticado' });
  const key = [me, other].sort().join('::');
  const before = req.query.before ? Number(req.query.before) : undefined;
  const limit  = Number(req.query.limit) || 50;
  res.json(Messages.getDM(key, before, limit));
});

router.delete('/messages/:id', (req: Request, res: Response) => {
  Messages.deleteById(req.params.id);
  res.json({ ok: true });
});

router.post('/messages/:id/react', (req: Request, res: Response) => {
  const { emoji, users } = req.body;
  Messages.updateReaction(req.params.id, emoji, users);
  res.json({ ok: true });
});

router.post('/messages/:id/pin', (req: Request, res: Response) => {
  const { pinned } = req.body;
  Messages.setPinned(req.params.id, pinned);
  res.json({ ok: true });
});

// ── Upload ─────────────────────────────────────────────────────────────────

router.post('/upload', upload.single('file'), (req: Request, res: Response) => {
  if (!req.file) return res.status(400).json({ error: 'No file' });
  const url = `/uploads/${req.file.filename}`;
  res.json({ ok: true, url });
});

// ── Rooms ──────────────────────────────────────────────────────────────────

router.get('/rooms', (_req: Request, res: Response) => {
  res.json(Rooms.list());
});

// ── Profile ────────────────────────────────────────────────────────────────

router.post('/profile/update', upload.fields([
  { name: 'avatar', maxCount: 1 },
  { name: 'banner', maxCount: 1 },
]), (req: Request, res: Response) => {
  const username = (req as any).user?.username;
  if (!username) return res.status(401).json({ error: 'No autenticado' });
  const files = req.files as Record<string, Express.Multer.File[]>;
  const fields: Record<string, any> = {};
  if (req.body.bio      !== undefined) fields.bio      = req.body.bio;
  if (req.body.color    !== undefined) fields.color    = req.body.color;
  if (req.body.avatarPos) fields.avatarPos = JSON.parse(req.body.avatarPos);
  if (req.body.bannerPos) fields.bannerPos = JSON.parse(req.body.bannerPos);
  if (files?.avatar?.[0]) fields.avatar = `/uploads/${files.avatar[0].filename}`;
  if (files?.banner?.[0]) fields.banner = `/uploads/${files.banner[0].filename}`;
  const updated = Users.update(username, fields);
  res.json({ ok: true, user: updated });
});

// ── Friends ────────────────────────────────────────────────────────────────

router.post('/friends/request', (req: Request, res: Response) => {
  const from = (req as any).user?.username;
  const { to } = req.body;
  if (!from || !to) return res.status(400).json({ error: 'Faltan campos' });
  Users.update(to, {
    friendRequests: [...(Users.get(to)?.friendRequests || []), from],
  } as any);
  res.json({ ok: true });
});

router.post('/friends/accept', (req: Request, res: Response) => {
  const me    = (req as any).user?.username;
  const { from } = req.body;
  if (!me || !from) return res.status(400).json({ error: 'Faltan campos' });
  const meUser   = Users.get(me);
  const fromUser = Users.get(from);
  if (!meUser || !fromUser) return res.json({ ok: false, error: 'Usuario no encontrado' });
  Users.update(me,   { friends: [...(meUser.friends || []), from],   friendRequests: (meUser.friendRequests || []).filter((u) => u !== from) } as any);
  Users.update(from, { friends: [...(fromUser.friends || []), me] } as any);
  res.json({ ok: true });
});

router.post('/friends/remove', (req: Request, res: Response) => {
  const me   = (req as any).user?.username;
  const { target } = req.body;
  if (!me || !target) return res.status(400).json({ error: 'Faltan campos' });
  Users.update(me,     { friends: (Users.get(me)?.friends     || []).filter((u) => u !== target) } as any);
  Users.update(target, { friends: (Users.get(target)?.friends || []).filter((u) => u !== me) }    as any);
  res.json({ ok: true });
});

// ── TURN credentials ───────────────────────────────────────────────────────

router.get('/turn-credentials', (_req: Request, res: Response) => {
  res.json({
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      {
        urls:       `turn:${process.env.TURN_HOST}:80`,
        username:   process.env.TURN_USERNAME,
        credential: process.env.TURN_CREDENTIAL,
      },
      {
        urls:       `turn:${process.env.TURN_HOST}:443`,
        username:   process.env.TURN_USERNAME,
        credential: process.env.TURN_CREDENTIAL,
      },
    ],
    iceTransportPolicy: 'all',
  });
});

// ── Admin ──────────────────────────────────────────────────────────────────

function requireAdmin(req: Request, res: Response, next: () => void) {
  const user = Users.get((req as any).user?.username || '');
  if (!user || user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
  next();
}

router.get('/admin/users', requireAdmin, (_req: Request, res: Response) => {
  const all = Users.all();
  res.json(Object.values(all).map(({ hash: _h, ...u }) => u));
});

router.post('/admin/set-role', requireAdmin, (req: Request, res: Response) => {
  const { username, role } = req.body;
  const updated = Users.update(username, { role });
  if (!updated) return res.json({ ok: false, error: 'Usuario no encontrado' });
  res.json({ ok: true, user: updated });
});

router.post('/admin/ban', requireAdmin, (req: Request, res: Response) => {
  const { username } = req.body;
  Users.update(username, { banned: true });
  res.json({ ok: true });
});

router.post('/admin/unban', requireAdmin, (req: Request, res: Response) => {
  const { username } = req.body;
  Users.update(username, { banned: false });
  res.json({ ok: true });
});

router.post('/admin/set-tag', requireAdmin, (req: Request, res: Response) => {
  const { username, tag, tagColor } = req.body;
  Users.update(username, { tag, tagColor });
  res.json({ ok: true });
});

router.get('/admin/stats', requireAdmin, (_req: Request, res: Response) => {
  const users    = Object.keys(Users.all()).length;
  const messages = Messages.all();
  const globalCount = messages.global.length;
  const roomCount   = Object.values(messages.rooms).reduce((s, a) => s + a.length, 0);
  const dmCount     = Object.values(messages.dms).reduce((s, a) => s + a.length, 0);
  res.json({ users, messages: { global: globalCount, rooms: roomCount, dms: dmCount } });
});

export default router;
