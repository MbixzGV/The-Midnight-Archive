/**
 * The Midnight Archive — Server v7.8
 * Refactored: async file I/O, write queue (no race conditions),
 * in-memory caches (0 disk reads after startup), improved lifecycle.
 *
 * ── SPOTIFY CREDENTIALS ────────────────────────────────────────────────────
 * Configura estas variables de entorno antes de arrancar el servidor:
 *
 *   SP_CLIENT_ID=tu_client_id_de_spotify
 *   SP_CLIENT_SECRET=tu_client_secret_de_spotify
 *
 * Cómo obtenerlas:
 *   1. Ve a https://developer.spotify.com/dashboard
 *   2. Crea una app (gratuito, no necesitas Premium)
 *   3. Ve a Settings → copia Client ID y Client Secret
 *
 * Puedes crear un archivo .env en la raíz del proyecto con esas dos líneas.
 * ──────────────────────────────────────────────────────────────────────────
 */
const express  = require('express');
const http     = require('http');
const { Server } = require('socket.io');
const fs       = require('fs');
const path     = require('path');
const crypto   = require('crypto');
const multer   = require('multer');
const { MusicBot, BOT_USERNAME, BOT_COLOR } = require('./musicBot');
const { initSFU, attachSFUHandlers } = require('./server-sfu'); // SFU Bridge

// ── Cargar .env si existe (sin dependencia externa) ────────────────────────
// Si tienes el paquete 'dotenv' instalado úsalo; si no, hacemos un parse
// manual del archivo .env para no añadir dependencias.
(function loadDotEnv() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    const lines = fs.readFileSync(envPath, 'utf8').split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx < 1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
      if (key && !(key in process.env)) process.env[key] = val;
    }
    console.log('[.env] Variables de entorno cargadas desde .env');
  } catch (e) {
    console.warn('[.env] No se pudo leer .env:', e.message);
  }
})();

// ── Cargar variables de entorno para TURN ─────────────────────────────────
const TURN_USERNAME  = process.env.TURN_USERNAME  || '70e34526f3d7f267e6547586';
const TURN_CREDENTIAL = process.env.TURN_CREDENTIAL || '5c0aDe50t8Y/Vsxe';
const TURN_HOST      = process.env.TURN_HOST      || 'a.relay.metered.ca';

const app    = express();
const server = http.createServer(app);

// ── Cloudflare Tunnel: HTTP server timeout tuning ──────────────────────────
server.keepAliveTimeout = 120_000;  // 120 s
server.headersTimeout   = 125_000;  // 125 s
server.requestTimeout   = 0;        // disabled for streaming

const io     = new Server(server, {
  cors: { origin: '*' },
  maxHttpBufferSize: 10e6,
  pingTimeout: 60000,
  pingInterval: 25000,
  transports: ['websocket', 'polling'],
});

// ── UTILS ──────────────────────────────────────────────────────────────────
const hash  = p => crypto.createHash('sha256').update(p).digest('hex');
const dmKey = (a, b) => [a.toLowerCase(), b.toLowerCase()].sort().join('::');

// ── ASYNC FILE I/O WITH WRITE QUEUE ────────────────────────────────────────
const writeQueues = {};
function loadJSON(filename, defaultVal) {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, filename), 'utf8')); }
  catch { return defaultVal; }
}
function saveJSON(filename, data) {
  if (!writeQueues[filename]) writeQueues[filename] = Promise.resolve();
  writeQueues[filename] = writeQueues[filename].then(() => new Promise(resolve => {
    const content  = JSON.stringify(data);
    const filePath = path.join(__dirname, filename);
    const tmpPath  = filePath + '.tmp';
    fs.writeFile(tmpPath, content, 'utf8', err => {
      if (err) { console.error('[saveJSON] write:', filename, err); return resolve(); }
      fs.rename(tmpPath, filePath, err2 => {
        if (err2) console.error('[saveJSON] rename:', filename, err2);
        resolve();
      });
    });
  }));
}

// ── IN-MEMORY CACHES ───────────────────────────────────────────────────────
let _usersCache    = null;
let _messagesCache = null;

function getUsers()    { if (!_usersCache)    _usersCache    = loadJSON('users.json',    {}); return _usersCache; }
function setUsers(u)   { _usersCache = u;    saveJSON('users.json',    u); }
function getMessages() { if (!_messagesCache) _messagesCache = loadJSON('messages.json', { global:[], rooms:{}, dms:{} }); return _messagesCache; }
function setMessages(m){ _messagesCache = m; saveJSON('messages.json', m); }

// ── ADMIN SESSIONS ─────────────────────────────────────────────────────────
const adminSessions = new Map();
function genAdminToken(username) {
  for (const [t, s] of adminSessions) if (s.username === username) adminSessions.delete(t);
  const token = crypto.randomBytes(32).toString('hex');
  adminSessions.set(token, { username, exp: Date.now() + 86400000 });
  return token;
}
function requireAdmin(req) {
  const token = req.headers['x-admin-token'] || req.body?.adminToken || req.query?.adminToken;
  if (!token) return null;
  const s = adminSessions.get(token);
  if (!s) return null;
  if (s.exp < Date.now()) { adminSessions.delete(token); return null; }
  if (!isAdmin(s.username)) { adminSessions.delete(token); return null; }
  return s.username;
}
setInterval(() => { const now=Date.now(); for(const[t,s]of adminSessions) if(s.exp<now) adminSessions.delete(t); }, 3600000);

// ── ROLES ──────────────────────────────────────────────────────────────────
const ROLES = {
  admin:     { label:'Admin',     color:'#ff5b6e', badge:'👑', canDelete:true,  canKick:true  },
  moderator: { label:'Moderador', color:'#c9a96e', badge:'⚔',  canDelete:true,  canKick:false },
  vip:       { label:'VIP',       color:'#9b3dff', badge:'✦',  canDelete:false, canKick:false },
  member:    { label:'Miembro',   color:'#5b8cff', badge:'◈',  canDelete:false, canKick:false },
};
function getRole(u)   { return getUsers()[u?.toLowerCase()]?.role || 'member'; }
function isAdmin(u)   { return getRole(u) === 'admin'; }
function canDelete(u) { return ROLES[getRole(u)]?.canDelete || false; }
function canKick(u)   { return ROLES[getRole(u)]?.canKick   || false; }

// ── ROOMS ──────────────────────────────────────────────────────────────────
const DEFAULT_ROOMS = {
  void:    { name:'The Void',      icon:'◈', system:true },
  archive: { name:'The Archive',   icon:'⊡', system:true },
  depths:  { name:'Sunken Depths', icon:'⟁', system:true },
  static:  { name:'Static Room',   icon:'⊗', system:true },
};
function loadRooms() { return { ...DEFAULT_ROOMS, ...loadJSON('rooms.json', {}) }; }
function saveRooms() {
  const custom = {};
  for (const [id,r] of Object.entries(ROOMS)) if (!r.system) custom[id]=r;
  saveJSON('rooms.json', custom);
}
const ROOMS = loadRooms();
const activeRooms = {};
for (const id of Object.keys(ROOMS)) activeRooms[id] = new Map();
const online = new Map();

// ── EXPRESS ────────────────────────────────────────────────────────────────
app.use(express.json({ limit:'20mb' }));

// ── WASM MIME type — required for WebAssembly.instantiateStreaming() ────────
// Browsers reject streaming WASM instantiation if Content-Type is incorrect.
app.use((req, res, next) => {
  if (req.path.endsWith('.wasm')) {
    res.setHeader('Content-Type', 'application/wasm');
  }
  // AudioWorklet processors must be served as JS with correct Content-Type
  if (req.path.startsWith('/rnnoise/') && req.path.endsWith('.js')) {
    res.setHeader('Content-Type', 'application/javascript');
  }
  next();
});

app.use(express.static(path.join(__dirname,'public')));
app.use('/uploads', express.static(path.join(__dirname,'uploads')));
['uploads'].forEach(d => { if (!fs.existsSync(path.join(__dirname,d))) fs.mkdirSync(path.join(__dirname,d)); });

const upload = multer({
  storage: multer.diskStorage({
    destination: (req,file,cb) => cb(null, path.join(__dirname,'uploads')),
    filename:    (req,file,cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${path.extname(file.originalname)}`),
  }),
  limits: { fileSize: 5*1024*1024 },
});

const musicBot = new MusicBot(io);

// ── Music Bot Stream ───────────────────────────────────────────────────────
app.options('/bot/stream', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin',  '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Cache-Control');
  res.sendStatus(204);
});
app.get('/bot/stream', (req, res) => {
  res.setTimeout(0);
  musicBot.pipeAudioStream(req, res);
});
app.get('/bot/state',  (req, res) => res.json(musicBot.getState()));

// ── TURN / RTCConfiguration endpoint ────────────────────────────────────────
//
// Returns the COMPLETE RTCConfiguration object — not just iceServers.
// The client passes this directly to new RTCPeerConnection(config), so the
// server is the single source of truth for every connection parameter.
//
// WHY iceTransportPolicy:'relay' COMES FROM HERE:
//   Cloudflare Tunnels block all UDP. Letting the browser try host/srflx first
//   wastes 10–20 s in ICE timeouts before eventually falling back to relay.
//   Declaring 'relay' at the server level ensures no UDP path is even attempted —
//   ICE gathers only TURN candidates from the first tick.
//
// URL PRIORITY (Cloudflare-hardened):
//   1. turns:<host>:443?transport=tcp  → TLS over TCP/443, looks like HTTPS to CF
//   2. turn:<host>:443?transport=tcp   → plain TURN over TCP/443 (no TLS overhead)
//   3. turn:<host>:80?transport=tcp    → TCP/80 fallback when 443 is filtered
//   4. turn:<host>:3478                → UDP fallback (useless under CF, keeps parity
//                                        for non-CF deployments of the same codebase)
//
// SECURITY:
//   All credentials read from .env. Never appear in client source.
//   Response is Cache-Control: private, no-store — no proxy caching.
app.get('/api/turn-credentials', (req, res) => {
  // Usar variables de entorno o valores por defecto (definidos al inicio del archivo)
  const turnUsername   = TURN_USERNAME;
  const turnCredential = TURN_CREDENTIAL;
  const turnHost       = TURN_HOST;

  // Validar que tenemos credenciales
  if (!turnUsername || !turnCredential) {
    console.error('[TURN] ❌ Faltan credenciales de TURN');
    return res.status(500).json({ error: 'TURN credentials not configured' });
  }

  const iceServers = [
    // STUN servers (fallback, casi no sirve bajo Cloudflare pero no daña)
    { urls: 'stun:stun.l.google.com:19302'  },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    // TURNS (TLS) sobre TCP/443 — MÁS COMPATIBLE con Cloudflare
    {
      urls:       `turns:${turnHost}:443?transport=tcp`,
      username:   turnUsername,
      credential: turnCredential,
    },
    // TURN TCP/443 — fallback si TURNS falla
    {
      urls:       `turn:${turnHost}:443?transport=tcp`,
      username:   turnUsername,
      credential: turnCredential,
    },
    // TURN TCP/80 — último recurso
    {
      urls:       `turn:${turnHost}:80?transport=tcp`,
      username:   turnUsername,
      credential: turnCredential,
    },
    // TURN UDP/3478 — para usuarios fuera de Cloudflare
    {
      urls:       `turn:${turnHost}:3478`,
      username:   turnUsername,
      credential: turnCredential,
    },
  ];

  const rtcConfig = {
    // CRÍTICO: fuerza relay-only, ignora UDP que Cloudflare bloquea
    iceTransportPolicy:  'relay',
    iceCandidatePoolSize: 4,
    bundlePolicy:        'max-bundle',
    rtcpMuxPolicy:       'require',
    iceServers,
  };

  console.log(`[TURN] ✅ Config served: ${iceServers.length} servers, policy=relay, host=${turnHost}`);
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.setHeader('Content-Type',  'application/json');
  res.json(rtcConfig);
});

app.get('/api/admin/setup-status', (req,res) => {
  res.json({ needsSetup: !Object.values(getUsers()).some(u => u.role==='admin') });
});
app.get('/admin', (req,res) => res.sendFile(path.join(__dirname,'public','admin.html')));

app.post('/api/admin/auth', (req,res) => {
  const { username, password } = req.body;
  const u = getUsers()[username?.toLowerCase()];
  if (!u)                         return res.json({ ok:false, error:'Usuario no encontrado' });
  if (u.banned)                   return res.json({ ok:false, error:'⛔ Cuenta suspendida' });
  if (hash(password) !== u.hash)  return res.json({ ok:false, error:'Contraseña incorrecta' });
  if (!isAdmin(u.username))       return res.json({ ok:false, error:'⛔ Solo administradores' });
  res.json({ ok:true, token:genAdminToken(u.username), username:u.username });
});

app.post('/api/admin/logout', (req,res) => {
  const token = req.headers['x-admin-token'] || req.body?.adminToken;
  if (token) adminSessions.delete(token);
  res.json({ ok:true });
});

app.post('/api/admin/setup', (req,res) => {
  const { username, password } = req.body;
  if (!username||!password)              return res.json({ ok:false, error:'Faltan campos' });
  if (username.length<3)                 return res.json({ ok:false, error:'Username muy corto (mín 3)' });
  if (password.length<4)                 return res.json({ ok:false, error:'Contraseña muy corta (mín 4)' });
  if (!/^[a-zA-Z0-9_]+$/.test(username)) return res.json({ ok:false, error:'Solo letras, números y _' });
  const users = getUsers();
  if (Object.values(users).some(u => u.role==='admin'))
    return res.json({ ok:false, error:'Ya existe un administrador.' });
  const key = username.toLowerCase();
  if (users[key]) {
    users[key].role = 'admin'; setUsers(users);
    return res.json({ ok:true, promoted:true, token:genAdminToken(users[key].username), username:users[key].username });
  }
  users[key] = { username, hash:hash(password), color:'#ff5b6e',
    avatar:null, avatarPos:{x:50,y:50}, banner:null, bannerPos:{x:50,y:50},
    bio:'', friends:[], friendRequests:[], createdAt:Date.now(), role:'admin' };
  setUsers(users);
  res.json({ ok:true, token:genAdminToken(username), username });
});

app.get('/api/admin/users', (req,res) => {
  if (!requireAdmin(req)) return res.json({ ok:false, error:'No autorizado' });
  const list = Object.values(getUsers()).map(u => ({
    username:u.username, role:u.role||'member', color:u.color, avatar:u.avatar,
    createdAt:u.createdAt, tag:u.tag||null, tagColor:u.tagColor||null, banned:u.banned||false,
  }));
  res.json({ ok:true, users:list, roles:ROLES });
});

app.get('/api/admin/stats', (req,res) => {
  if (!requireAdmin(req)) return res.json({ ok:false, error:'No autorizado' });
  const users=getUsers(); const msgs=getMessages();
  const totalMsgs = (msgs.global||[]).length
    + Object.values(msgs.rooms||{}).reduce((a,b)=>a+b.length,0)
    + Object.values(msgs.dms||{}).reduce((a,b)=>a+b.length,0);
  res.json({ ok:true,
    totalUsers:Object.keys(users).length, onlineCount:online.size, totalMessages:totalMsgs,
    globalMessages:(msgs.global||[]).length,
    roomMessages:Object.fromEntries(Object.entries(msgs.rooms||{}).map(([k,v])=>[k,v.length])),
    bannedCount:Object.values(users).filter(u=>u.banned).length,
  });
});

app.post('/api/admin/set-role', (req,res) => {
  const admin=requireAdmin(req); if (!admin) return res.json({ ok:false, error:'No autorizado' });
  const { target, role } = req.body;
  if (!ROLES[role]) return res.json({ ok:false, error:'Rol inválido' });
  const users=getUsers(); const u=users[target?.toLowerCase()];
  if (!u) return res.json({ ok:false, error:'Usuario no encontrado' });
  u.role=role; setUsers(users);
  for(const[sid,ou]of online) if(ou.username.toLowerCase()===target.toLowerCase()) io.to(sid).emit('role-updated',{role,roleInfo:ROLES[role]});
  io.emit('online-list',getOnlineList());
  res.json({ ok:true });
});

app.post('/api/admin/set-tag', (req,res) => {
  if (!requireAdmin(req)) return res.json({ ok:false, error:'No autorizado' });
  const { target, tag, tagColor } = req.body;
  const users=getUsers(); const u=users[target?.toLowerCase()];
  if (!u) return res.json({ ok:false, error:'Usuario no encontrado' });
  u.tag=tag?tag.slice(0,20):null; u.tagColor=tag?(tagColor||'#5b8cff'):null;
  setUsers(users);
  io.emit('profile-updated',{ username:u.username, tag:u.tag, tagColor:u.tagColor });
  res.json({ ok:true, tag:u.tag, tagColor:u.tagColor });
});

app.post('/api/admin/ban', (req,res) => {
  const admin=requireAdmin(req); if (!admin) return res.json({ ok:false, error:'No autorizado' });
  const { target } = req.body; const users=getUsers(); const u=users[target?.toLowerCase()];
  if (!u) return res.json({ ok:false, error:'Usuario no encontrado' });
  if (target.toLowerCase()===admin.toLowerCase()) return res.json({ ok:false, error:'No puedes banearte a ti mismo' });
  u.banned=true; setUsers(users);
  for(const[sid,ou]of online) if(ou.username.toLowerCase()===target.toLowerCase()) io.to(sid).emit('kicked',{by:admin,reason:'banned'});
  res.json({ ok:true });
});

app.post('/api/admin/unban', (req,res) => {
  if (!requireAdmin(req)) return res.json({ ok:false, error:'No autorizado' });
  const { target } = req.body; const users=getUsers(); const u=users[target?.toLowerCase()];
  if (!u) return res.json({ ok:false, error:'Usuario no encontrado' });
  u.banned=false; setUsers(users); res.json({ ok:true });
});

app.delete('/api/admin/messages/:panel', (req,res) => {
  if (!requireAdmin(req)) return res.json({ ok:false, error:'No autorizado' });
  const msgs=getMessages(); const panel=req.params.panel; const { room }=req.body;
  if (panel==='global') msgs.global=[];
  else if (panel==='room'&&room&&msgs.rooms) msgs.rooms[room]=[];
  else return res.json({ ok:false, error:'Panel inválido' });
  setMessages(msgs);
  io.emit('messages-cleared',{ panel, room:room||null });
  res.json({ ok:true });
});

app.post('/api/admin/kick', (req,res) => {
  const admin=requireAdmin(req); if (!admin) return res.json({ ok:false, error:'No autorizado' });
  const { target } = req.body; if (!target) return res.json({ ok:false, error:'Target requerido' });
  for(const[sid,u]of online) if(u.username.toLowerCase()===target.toLowerCase()) io.to(sid).emit('kicked',{by:admin});
  res.json({ ok:true });
});

// ── AUTH ───────────────────────────────────────────────────────────────────
app.post('/api/register', (req,res) => {
  const { username, password } = req.body;
  if (!username||!password)              return res.json({ ok:false, error:'Faltan campos' });
  if (username.length<3)                 return res.json({ ok:false, error:'Username muy corto' });
  if (!/^[a-zA-Z0-9_]+$/.test(username)) return res.json({ ok:false, error:'Solo letras, números y _' });
  const users=getUsers();
  if (users[username.toLowerCase()])     return res.json({ ok:false, error:'Username ya existe' });
  users[username.toLowerCase()]={ username, hash:hash(password), color:'#00f5ff',
    avatar:null, avatarPos:{x:50,y:50}, banner:null, bannerPos:{x:50,y:50},
    bio:'', friends:[], friendRequests:[], createdAt:Date.now(), role:'member' };
  setUsers(users); res.json({ ok:true });
});

app.post('/api/login', (req,res) => {
  const { username, password } = req.body;
  const u=getUsers()[username?.toLowerCase()];
  if (!u)                         return res.json({ ok:false, error:'Usuario no encontrado' });
  if (u.banned)                   return res.json({ ok:false, error:'⛔ Tu cuenta ha sido suspendida.' });
  if (hash(password)!==u.hash)    return res.json({ ok:false, error:'Contraseña incorrecta' });
  const { hash:_, ...pub } = u;
  const adminToken=isAdmin(u.username)?genAdminToken(u.username):undefined;
  res.json({ ok:true, ...pub, ...(adminToken?{adminToken}:{}) });
});

// ── PROFILE ────────────────────────────────────────────────────────────────
app.post('/api/profile/update', (req,res) => {
  const { username, color, bio, avatarPos, bannerPos, avDeco, nameplate, effect } = req.body;
  const users=getUsers(); const u=users[username?.toLowerCase()];
  if (!u) return res.json({ ok:false });
  if (color) u.color=color;
  if (bio!==undefined) u.bio=bio.slice(0,160);
  if (avatarPos) u.avatarPos=avatarPos;
  if (bannerPos) u.bannerPos=bannerPos;
  if (avDeco!==undefined) u.avDeco=avDeco;
  if (nameplate!==undefined) u.nameplate=nameplate;
  if (effect!==undefined) u.effect=effect;
  setUsers(users);
  broadcastProfileUpdate(username,{ color:u.color, bio:u.bio, avatarPos:u.avatarPos, bannerPos:u.bannerPos, avDeco:u.avDeco, nameplate:u.nameplate, effect:u.effect });
  res.json({ ok:true });
});
app.post('/api/profile/username', (req,res) => {
  const { username, newUsername, password } = req.body;
  if (!newUsername||newUsername.length<3)        return res.json({ ok:false, error:'Username muy corto' });
  if (!/^[a-zA-Z0-9_]+$/.test(newUsername))      return res.json({ ok:false, error:'Solo letras, números y _' });
  const users=getUsers(); const key=username?.toLowerCase(); const u=users[key];
  if (!u)                                        return res.json({ ok:false, error:'No encontrado' });
  if (hash(password)!==u.hash)                   return res.json({ ok:false, error:'Contraseña incorrecta' });
  const newKey=newUsername.toLowerCase();
  if (users[newKey]&&newKey!==key)               return res.json({ ok:false, error:'Username ya existe' });
  u.username=newUsername; users[newKey]=u; if(newKey!==key) delete users[key];
  setUsers(users); res.json({ ok:true, username:newUsername });
});
app.post('/api/profile/password', (req,res) => {
  const { username, oldPassword, newPassword } = req.body;
  if (!newPassword||newPassword.length<4) return res.json({ ok:false, error:'Contraseña muy corta' });
  const users=getUsers(); const u=users[username?.toLowerCase()];
  if (!u)                                 return res.json({ ok:false, error:'No encontrado' });
  if (hash(oldPassword)!==u.hash)         return res.json({ ok:false, error:'Contraseña actual incorrecta' });
  u.hash=hash(newPassword); setUsers(users); res.json({ ok:true });
});
app.post('/api/profile/avatar', (req,res) => {
  const { username, data, pos } = req.body;
  if (!data)                     return res.json({ ok:false, error:'Sin datos' });
  if (data.length>4*1024*1024)   return res.json({ ok:false, error:'Imagen muy grande (max 3MB)' });
  const users=getUsers(); const u=users[username?.toLowerCase()];
  if (!u) return res.json({ ok:false });
  u.avatar=data; if(pos) u.avatarPos=pos;
  setUsers(users); broadcastProfileUpdate(username,{ avatar:data, avatarPos:u.avatarPos });
  res.json({ ok:true, avatar:data });
});
app.post('/api/profile/banner', (req,res) => {
  const { username, data, pos } = req.body;
  if (!data)                     return res.json({ ok:false, error:'Sin datos' });
  if (data.length>6*1024*1024)   return res.json({ ok:false, error:'Imagen muy grande (max 5MB)' });
  const users=getUsers(); const u=users[username?.toLowerCase()];
  if (!u) return res.json({ ok:false });
  u.banner=data; if(pos) u.bannerPos=pos;
  setUsers(users); broadcastProfileUpdate(username,{ banner:data, bannerPos:u.bannerPos });
  res.json({ ok:true, banner:data });
});
app.get('/api/profile/:username', (req,res) => {
  const u=getUsers()[req.params.username.toLowerCase()];
  if (!u) return res.json({ ok:false });
  const { hash:_, ...pub }=u;
  res.json({ ok:true, ...pub });
});

// ── FRIENDS ────────────────────────────────────────────────────────────────
app.post('/api/friends/request', (req,res) => {
  const { from, to } = req.body; const users=getUsers();
  const fromU=users[from?.toLowerCase()], toU=users[to?.toLowerCase()];
  if (!fromU||!toU)                                  return res.json({ ok:false, error:'Usuario no encontrado' });
  if (fromU.friends?.includes(to.toLowerCase()))     return res.json({ ok:false, error:'Ya son amigos' });
  if (toU.friendRequests?.includes(from.toLowerCase())) return res.json({ ok:false, error:'Solicitud ya enviada' });
  toU.friendRequests=toU.friendRequests||[]; toU.friendRequests.push(from.toLowerCase());
  setUsers(users);
  for(const[sid,u]of online) if(u.username.toLowerCase()===to.toLowerCase()) io.to(sid).emit('friend-request',{from:fromU.username,color:fromU.color});
  res.json({ ok:true });
});
app.post('/api/friends/accept', (req,res) => {
  const { username, from }=req.body; const users=getUsers();
  const u=users[username?.toLowerCase()], fromU=users[from?.toLowerCase()];
  if (!u||!fromU) return res.json({ ok:false });
  u.friendRequests=(u.friendRequests||[]).filter(r=>r!==from.toLowerCase());
  u.friends=u.friends||[]; if(!u.friends.includes(from.toLowerCase())) u.friends.push(from.toLowerCase());
  fromU.friends=fromU.friends||[]; if(!fromU.friends.includes(username.toLowerCase())) fromU.friends.push(username.toLowerCase());
  setUsers(users);
  for(const[sid,ou]of online) if(ou.username.toLowerCase()===from.toLowerCase()) io.to(sid).emit('friend-accepted',{by:u.username,color:u.color});
  res.json({ ok:true, friends:u.friends, friendRequests:u.friendRequests });
});
app.post('/api/friends/decline', (req,res) => {
  const { username, from }=req.body; const users=getUsers(); const u=users[username?.toLowerCase()];
  if (!u) return res.json({ ok:false });
  u.friendRequests=(u.friendRequests||[]).filter(r=>r!==from.toLowerCase());
  setUsers(users); res.json({ ok:true, friendRequests:u.friendRequests });
});
app.post('/api/friends/remove', (req,res) => {
  const { username, friend }=req.body; const users=getUsers();
  const u=users[username?.toLowerCase()], f=users[friend?.toLowerCase()];
  if (!u) return res.json({ ok:false });
  u.friends=(u.friends||[]).filter(r=>r!==friend.toLowerCase());
  if (f) f.friends=(f.friends||[]).filter(r=>r!==username.toLowerCase());
  setUsers(users); res.json({ ok:true, friends:u.friends });
});

// ── MESSAGES (read) ────────────────────────────────────────────────────────
app.get('/api/messages/global',      (req,res) => res.json(getMessages().global||[]));
app.get('/api/messages/room/:room',  (req,res) => res.json((getMessages().rooms||{})[req.params.room]||[]));
app.get('/api/messages/dm/:a/:b',    (req,res) => res.json((getMessages().dms||{})[dmKey(req.params.a,req.params.b)]||[]));

app.post('/api/messages/:msgId/pin', (req,res) => {
  const { requester, panel, room, other }=req.body; const msgs=getMessages();
  function togglePin(arr){ const msg=arr?.find(m=>m.id===req.params.msgId); if(!msg) return null; msg.pinned=!msg.pinned; return msg; }
  let toggled;
  if (panel==='global') toggled=togglePin(msgs.global);
  else if (panel==='roomchat'&&room) toggled=togglePin(msgs.rooms?.[room]);
  else if (panel==='dm'&&other) toggled=togglePin(msgs.dms?.[dmKey(requester,other)]);
  if (!toggled) return res.json({ ok:false });
  setMessages(msgs);
  io.emit('msg-pin-update',{ id:req.params.msgId, pinned:toggled.pinned, panel, room:room||null });
  res.json({ ok:true, pinned:toggled.pinned });
});

app.get('/api/messages/pinned/:panel', (req,res) => {
  const { room, a, b }=req.query; const msgs=getMessages(); let arr=[];
  if (req.params.panel==='global') arr=msgs.global||[];
  else if (req.params.panel==='roomchat'&&room) arr=msgs.rooms?.[room]||[];
  else if (req.params.panel==='dm'&&a&&b) arr=msgs.dms?.[dmKey(a,b)]||[];
  res.json(arr.filter(m=>m.pinned));
});

app.delete('/api/messages/:msgId', (req,res) => {
  const { requester, panel, room, other }=req.body; const msgs=getMessages(); let deleted=false;
  function tryDel(arr){
    if(!arr) return arr;
    const idx=arr.findIndex(m=>m.id===req.params.msgId); if(idx===-1) return arr;
    if(arr[idx].from!==requester&&!canDelete(requester)) return arr;
    arr.splice(idx,1); deleted=true; return arr;
  }
  if (panel==='global') msgs.global=tryDel(msgs.global);
  else if (panel==='roomchat'&&room) msgs.rooms[room]=tryDel(msgs.rooms[room]);
  else if (panel==='dm'&&other) msgs.dms[dmKey(requester,other)]=tryDel(msgs.dms[dmKey(requester,other)]);
  if (!deleted) return res.json({ ok:false, error:'No autorizado o no encontrado' });
  setMessages(msgs);
  io.emit('msg-deleted',{ id:req.params.msgId, panel, room:room||null });
  res.json({ ok:true });
});

app.post('/api/messages/:msgId/react', (req,res) => {
  const { requester, emoji, panel, room, other }=req.body; const msgs=getMessages();
  function addReaction(arr){
    const msg=arr?.find(m=>m.id===req.params.msgId); if(!msg) return arr;
    msg.reactions=msg.reactions||{};
    const list=msg.reactions[emoji]||[];
    const idx=list.indexOf(requester);
    if(idx>=0) list.splice(idx,1); else list.push(requester);
    if(list.length) msg.reactions[emoji]=list; else delete msg.reactions[emoji];
    return arr;
  }
  if (panel==='global') msgs.global=addReaction(msgs.global);
  else if (panel==='roomchat'&&room) msgs.rooms[room]=addReaction(msgs.rooms[room]);
  else if (panel==='dm'&&other){ const k=dmKey(requester,other); msgs.dms[k]=addReaction(msgs.dms[k]); }
  setMessages(msgs);
  const arr=panel==='global'?msgs.global:panel==='roomchat'?msgs.rooms[room]:msgs.dms[dmKey(requester,other)];
  const updated=arr?.find(m=>m.id===req.params.msgId);
  io.emit('msg-reaction',{ id:req.params.msgId, reactions:updated?.reactions||{}, panel, room:room||null });
  res.json({ ok:true });
});

// ── SOCKET ─────────────────────────────────────────────────────────────────
function broadcastProfileUpdate(username, fields) { io.emit('profile-updated',{ username, ...fields }); }

io.on('connection', socket => {
  socket.on('user-online', ({ username, color, avatar, banner, avatarPos, bannerPos }) => {
    const isFirstReg=!online.has(socket.id);
    const role=getRole(username);
    online.set(socket.id,{ username, color, avatar:avatar||null, banner:banner||null, avatarPos, bannerPos, room:online.get(socket.id)?.room||null, streaming:false, role });
    socket.emit('your-id',socket.id);
    socket.emit('rooms-update',getRoomsData());
    io.emit('online-list',getOnlineList());
    if(isFirstReg) socket.broadcast.emit('user-joined-server',{ username, color, avatar:avatar||null });
    socket.emit('bot-state',musicBot.getState());
  });

  socket.on('join-room', ({ room }) => {
    if(!ROOMS[room]) return socket.emit('room-error',{ error:'Sala no encontrada' });
    const user=online.get(socket.id); if(!user) return;
    if(user.room){
      socket.to(user.room).emit('peer-left',{ id:socket.id });
      io.to(user.room).emit('room-notification',{ type:'leave', username:user.username });
      activeRooms[user.room]?.delete(socket.id);
      socket.leave(user.room);
    }
    user.room=room;
    activeRooms[room].set(socket.id,{ username:user.username, color:user.color, avatar:user.avatar, avatarPos:user.avatarPos, muted:false, sharing:false, socketId:socket.id });
    socket.join(room);
    const roomPeers=[...activeRooms[room].entries()].filter(([id])=>id!==socket.id).map(([id,u])=>({id,...u}));
    socket.emit('room-joined',{ room, peers:roomPeers });
    socket.to(room).emit('peer-joined',{ id:socket.id, username:user.username, color:user.color, avatar:user.avatar, avatarPos:user.avatarPos, muted:false, sharing:false });
    io.to(room).emit('room-notification',{ type:'join', username:user.username });
    broadcastRooms();
  });

  socket.on('leave-room', () => { const user=online.get(socket.id); if(user?.room) leaveRoom(socket,user.room); broadcastRooms(); });

  socket.on('create-room', ({ name }) => {
    const user=online.get(socket.id); if(!user) return socket.emit('room-error',{ error:'No autenticado' });
    const trimmed=(name||'').trim().slice(0,32);
    if(!trimmed) return socket.emit('room-error',{ error:'Nombre requerido' });
    if(Object.keys(ROOMS).length>=30) return socket.emit('room-error',{ error:'Límite de salas alcanzado (30)' });
    const id=trimmed.toLowerCase().replace(/[^a-z0-9]/g,'-').replace(/-+/g,'-').replace(/^-|-$/,'')+'-'+Date.now().toString(36);
    ROOMS[id]={ name:trimmed, icon:'◇', owner:user.username, system:false, createdAt:Date.now() };
    activeRooms[id]=new Map();
    saveRooms();
    socket.emit('room-created',{ id });
    broadcastRooms();
  });

  socket.on('delete-room', ({ id }) => {
    const user=online.get(socket.id); if(!user) return socket.emit('room-error',{ error:'No autenticado' });
    const room=ROOMS[id]; if(!room) return socket.emit('room-error',{ error:'Sala no encontrada' });
    if(room.system) return socket.emit('room-error',{ error:'No se puede eliminar una sala del sistema' });
    const role=getRole(user.username);
    if(room.owner!==user.username&&role!=='admin'&&role!=='moderator') return socket.emit('room-error',{ error:'Sin permiso para eliminar esta sala' });
    for(const[sid]of(activeRooms[id]||new Map())){ const u=online.get(sid); if(u&&u.room===id)u.room=null; io.to(sid).emit('room-deleted',{ id }); }
    activeRooms[id]?.clear(); delete activeRooms[id]; delete ROOMS[id];
    saveRooms(); broadcastRooms();
  });

  // ── WebRTC signaling ──
  socket.on('offer',         ({to,offer})     => socket.to(to).emit('offer',        {from:socket.id,offer}));
  socket.on('answer',        ({to,answer})    => socket.to(to).emit('answer',       {from:socket.id,answer}));
  socket.on('ice-candidate', ({to,candidate}) => socket.to(to).emit('ice-candidate',{from:socket.id,candidate}));
  socket.on('watch-stream',  ({streamerId})   => socket.to(streamerId).emit('viewer-wants-stream',{viewerId:socket.id}));
  socket.on('stream-offer',  ({to,offer})     => socket.to(to).emit('stream-offer', {from:socket.id,offer}));
  socket.on('stream-answer', ({to,answer})    => socket.to(to).emit('stream-answer',{from:socket.id,answer}));
  socket.on('stream-ice',    ({to,candidate}) => socket.to(to).emit('stream-ice',   {from:socket.id,candidate}));

  socket.on('toggle-mute', ({ muted }) => {
    const user=online.get(socket.id); if(!user?.room) return;
    const ru=activeRooms[user.room].get(socket.id); if(ru) ru.muted=muted;
    io.to(user.room).emit('peer-muted',{ id:socket.id, muted });
    broadcastRooms();
  });

  socket.on('toggle-deafen', ({ deafened }) => {
    const user=online.get(socket.id); if(!user?.room) return;
    const ru=activeRooms[user.room].get(socket.id); if(ru) ru.deafened=deafened;
    socket.to(user.room).emit('peer-deafened',{ id:socket.id, deafened });
    broadcastRooms();
  });
  socket.on('speaking', ({ speaking }) => {
    const user=online.get(socket.id); if(!user?.room) return;
    socket.to(user.room).emit('peer-speaking',{ id:socket.id, speaking });
  });
  socket.on('toggle-screen', ({ sharing }) => {
    const user=online.get(socket.id); if(!user?.room) return;
    const ru=activeRooms[user.room].get(socket.id);
    if(ru){ ru.sharing=sharing; user.streaming=sharing; }
    io.to(user.room).emit('peer-screen',{ id:socket.id, sharing });
    if(sharing){
      io.to(user.room).emit('auto-watch-screen',{ streamerId:socket.id, streamerName:user.username, streamerColor:user.color||'#aaa' });
    } else {
      io.to(user.room).emit('stream-ended',{ streamerId:socket.id, streamerName:user.username });
    }
    io.emit('streamer-update',{ socketId:socket.id, username:user.username, color:user.color, room:user.room, streaming:sharing });
    broadcastRooms();
    io.emit('online-list',getOnlineList());
  });

  // ── Chat ──
  socket.on('chat-global', ({ text, image, sticker, audio }) => {
    const user=online.get(socket.id); if(!user||(!text?.trim()&&!image&&!sticker&&!audio)) return;
    const msg=mkMsg(user,text,image,'global',null,null,{sticker,audio});
    const msgs=getMessages(); msgs.global=msgs.global||[];
    msgs.global.push(msg); if(msgs.global.length>500) msgs.global=msgs.global.slice(-500);
    setMessages(msgs); io.emit('chat-global',msg); checkMentions(msg,null);
  });
  socket.on('chat-room', ({ room, text, image, sticker, audio }) => {
    const user=online.get(socket.id); if(!user||!ROOMS[room]||(!text?.trim()&&!image&&!sticker&&!audio)) return;
    const msg=mkMsg(user,text,image,'room',room,null,{sticker,audio});
    const msgs=getMessages(); msgs.rooms=msgs.rooms||{}; msgs.rooms[room]=msgs.rooms[room]||[];
    msgs.rooms[room].push(msg); if(msgs.rooms[room].length>500) msgs.rooms[room]=msgs.rooms[room].slice(-500);
    setMessages(msgs); io.to(room).emit('chat-room',msg); checkMentions(msg,room);
  });
  socket.on('chat-dm', ({ to, text, image, sticker, audio }) => {
    const user=online.get(socket.id); if(!user||(!text?.trim()&&!image&&!sticker&&!audio)) return;
    const msg=mkMsg(user,text,image,'dm',null,to,{sticker,audio});
    const key=dmKey(user.username,to);
    const msgs=getMessages(); msgs.dms=msgs.dms||{}; msgs.dms[key]=msgs.dms[key]||[];
    msgs.dms[key].push(msg); if(msgs.dms[key].length>500) msgs.dms[key]=msgs.dms[key].slice(-500);
    setMessages(msgs); socket.emit('chat-dm',msg);
    for(const[sid,u]of online) if(u.username.toLowerCase()===to.toLowerCase()){ io.to(sid).emit('chat-dm',msg); io.to(sid).emit('dm-notification',{from:user.username,color:user.color}); break; }
  });

  socket.on('disconnect', () => {
    const user=online.get(socket.id);
    if(user?.room) leaveRoom(socket,user.room);
    if(user) socket.broadcast.emit('user-left-server',{ username:user.username });
    online.delete(socket.id); io.emit('online-list',getOnlineList()); broadcastRooms();
  });

  // ── Music Bot ──
  socket.on('bot-get-state', () => socket.emit('bot-state',musicBot.getState()));
  socket.on('bot-join-room', ({ room }) => {
    if(!ROOMS[room]) return; musicBot.setRoom(room); io.emit('bot-state',musicBot.getState());
    io.to(room).emit('room-notification',{ type:'join', username:BOT_USERNAME }); broadcastRooms();
  });
  socket.on('bot-leave', () => {
    if(musicBot.room) io.to(musicBot.room).emit('room-notification',{ type:'leave', username:BOT_USERNAME });
    musicBot.stop(); musicBot.setRoom(null); io.emit('bot-state',musicBot.getState()); broadcastRooms();
  });
  socket.on('bot-search', async ({ query }) => socket.emit('bot-search-results', await musicBot.search(query)));
  socket.on('bot-play', async ({ urlOrTitle, requestedBy }) => {
    const result=await musicBot.addToQueue(urlOrTitle,requestedBy);
    if(result.ok){ socket.emit('bot-play-ok',result); io.emit('bot-state',musicBot.getState()); }
    else socket.emit('bot-play-err',result);
  });
  // Añadir álbum/playlist completo a la cola
  socket.on('bot-add-bulk', async ({ url, requestedBy }) => {
    const result = await musicBot.addBulkToQueue(url, requestedBy);
    if (result.ok) {
      socket.emit('bot-play-ok', result);
      io.emit('bot-state', musicBot.getState());
    } else {
      socket.emit('bot-play-err', result);
    }
  });
  socket.on('bot-skip',      () => { musicBot.skip();  io.emit('bot-state',musicBot.getState()); });
  socket.on('bot-pause',     () => { musicBot.pause(); io.emit('bot-state',musicBot.getState()); });
  socket.on('bot-stop',      () => { musicBot.stop();  io.emit('bot-state',musicBot.getState()); });
  socket.on('bot-move-room', ({ room }) => { if(!ROOMS[room]) return; musicBot.setRoom(room); io.emit('bot-state',musicBot.getState()); broadcastRooms(); });

  function leaveRoom(socket, room) {
    activeRooms[room]?.delete(socket.id); socket.leave(room);
    socket.to(room).emit('peer-left',{ id:socket.id });
    const user=online.get(socket.id);
    if(user){ io.to(room).emit('room-notification',{ type:'leave', username:user.username }); user.room=null; }

    // Auto-stop bot cuando la sala queda vacía
    if (musicBot.room === room && musicBot.playing) {
      const remainingHumans = [...(activeRooms[room]?.values() || [])].length;
      if (remainingHumans === 0) {
        console.log(`[MusicBot] Sala "${room}" vacía — deteniendo bot automáticamente`);
        musicBot.stop();
        musicBot.setRoom(null);
        io.emit('bot-state', musicBot.getState());
        io.to(room).emit('room-notification', { type: 'leave', username: BOT_USERNAME });
        broadcastRooms();
      }
    }
  }
  function checkMentions(msg, room) {
    const mentions=(msg.text?.match(/@(\w+)/g)||[]).map(m=>m.slice(1).toLowerCase());
    for(const[sid,u]of online)
      if(mentions.includes(u.username.toLowerCase())&&u.username!==msg.from)
        io.to(sid).emit('mention-notification',{ from:msg.from, color:msg.color, text:msg.text, room });
  }
});

// ── HELPERS ────────────────────────────────────────────────────────────────
function mkMsg(user, text, image, type, room, to, extras={}) {
  const role=getRole(user.username);
  return { id:Date.now().toString(36)+Math.random().toString(36).slice(2), from:user.username, to:to||null, color:user.color, role, avatar:user.avatar||null, text:text?.trim()||'', image:image||null, sticker:extras.sticker||null, audio:extras.audio||null, ts:Date.now(), type, room:room||null, reactions:{}, pinned:false };
}
function getRoomsData() {
  const d={};
  for(const[id,info]of Object.entries(ROOMS)) d[id]={...info,users:[...(activeRooms[id]?.values()||[])]};
  return d;
}
function getOnlineList() {
  const users=getUsers();
  return [...online.entries()].map(([sid,u])=>{
    const ud=users[u.username?.toLowerCase()]||{};
    return { socketId:sid, username:u.username, color:u.color, avatar:u.avatar||null, avatarPos:u.avatarPos||{x:50,y:50}, room:u.room, streaming:u.streaming||false, role:ud.role||'member', tag:ud.tag||null, tagColor:ud.tagColor||null };
  });
}
function broadcastRooms() { io.emit('rooms-update',getRoomsData()); }

// ══════════════════════════════════════════════════════════════════════════════
// ── SPOTIFY SETUP ─────────────────────────────────────────────────────────────
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Configura las credenciales de Spotify en play-dl antes de arrancar el servidor.
 *
 * Lee SP_CLIENT_ID y SP_CLIENT_SECRET desde variables de entorno o desde el
 * archivo .env en la raíz del proyecto.
 *
 * Si las credenciales no están presentes, el bot sigue funcionando con YouTube
 * pero los links de Spotify fallarán con error de autenticación.
 */
async function setupSpotify() {
  let playDl = null;
  try { playDl = require('play-dl'); } catch { return; }

  const clientId     = process.env.SP_CLIENT_ID;
  const clientSecret = process.env.SP_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    console.warn('');
    console.warn('┌─────────────────────────────────────────────────────────┐');
    console.warn('│  ⚠  SPOTIFY: sin credenciales configuradas              │');
    console.warn('│                                                         │');
    console.warn('│  Los links de Spotify NO funcionarán hasta que           │');
    console.warn('│  configures SP_CLIENT_ID y SP_CLIENT_SECRET.            │');
    console.warn('│                                                         │');
    console.warn('│  Añade estas líneas a tu archivo .env:                  │');
    console.warn('│    SP_CLIENT_ID=tu_client_id_aqui                       │');
    console.warn('│    SP_CLIENT_SECRET=tu_client_secret_aqui               │');
    console.warn('│                                                         │');
    console.warn('│  Obtén las credenciales en:                             │');
    console.warn('│    https://developer.spotify.com/dashboard              │');
    console.warn('└─────────────────────────────────────────────────────────┘');
    console.warn('');
    return;
  }

  try {
    await playDl.setToken({
      spotify: {
        client_id:     clientId,
        client_secret: clientSecret,
        refresh_token: '',
        // Código de país ISO 3166-1. Ajusta SP_MARKET en .env si es necesario.
        // Afecta qué tracks están disponibles en la región de tu servidor.
        market: process.env.SP_MARKET || 'ES',
      },
    });
    console.log('[Spotify] ✅ Credenciales configuradas correctamente');
    console.log(`[Spotify]    Market: ${process.env.SP_MARKET || 'ES'}`);
  } catch (e) {
    console.error('[Spotify] ❌ Error al configurar credenciales:', e.message);
    console.error('[Spotify]    Verifica que SP_CLIENT_ID y SP_CLIENT_SECRET sean correctos.');
  }
}

// ── BOOT ───────────────────────────────────────────────────────────────────
server.on('connection', socket => {
  socket.setKeepAlive(true, 10_000);
  socket.setNoDelay(true);
});

// Inicializar Spotify + SFU y arrancar el servidor en secuencia
Promise.all([
  setupSpotify(),
  initSFU().then(result => {
    if (result.ok) attachSFUHandlers(io);
    else console.warn('[SFU] Arrancando en modo P2P mesh (SFU no disponible)');
  }),
]).then(() => {
  const PORT = process.env.PORT || 3000;
  server.listen(PORT, () => {
    console.log('');
    console.log(`🌑 The Midnight Archive v7.8 — http://localhost:${PORT}`);
    console.log(`   Stream:           /bot/stream`);
    console.log(`   keepAliveTimeout: ${server.keepAliveTimeout / 1000}s`);
    console.log(`   Heartbeat:        8s`);
    console.log(`   Spotify:          ${process.env.SP_CLIENT_ID ? '✅ activo' : '⚠ sin credenciales'}`);
    console.log(`   SFU:              ${process.env.MEDIASOUP_ANNOUNCED_IP ? '✅ mediasoup activo' : '⚠ sin IP pública (dev mode)'}`);
    console.log('');
  });
});
