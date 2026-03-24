/**
 * Music Bot Bridge — integra el musicBot.js original (legacy JS)
 * con el servidor TypeScript v4. Mantiene API 100% compatible con
 * los eventos socket de server.js v7.8:
 *
 *   bot-get-state, bot-search, bot-play, bot-add-bulk,
 *   bot-skip, bot-pause, bot-stop, bot-join-room,
 *   bot-leave, bot-move-room
 *
 * El stream de audio sigue siendo /bot/stream vía Express.
 */

import { Server, Socket } from 'socket.io';
import type { Application } from 'express';
import path  from 'path';

let musicBot: any = null;

function loadMusicBot(): any {
  if (musicBot) return musicBot;
  try {
    const botPath = path.resolve(__dirname, '../../musicBot.legacy.js');
    musicBot = require(botPath);
    console.log('[Bot] musicBot.js (legacy) cargado');
  } catch (e) {
    console.warn('[Bot] musicBot.js no encontrado — bot desactivado:', (e as Error).message);
    musicBot = null;
  }
  return musicBot;
}

/** Monta el endpoint /bot/stream en Express */
export function mountBotStream(app: Application): void {
  const bot = loadMusicBot();
  if (!bot?.getStream) return;

  // El bot exporta getStream() → PassThrough stream
  // NGINX: proxy_buffering off; proxy_read_timeout 0;
  app.get('/bot/stream', (_req, res) => {
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Transfer-Encoding', 'chunked');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    try {
      const stream = bot.getStream();
      if (!stream) { res.status(204).end(); return; }
      stream.pipe(res);
      res.on('close', () => stream.unpipe(res));
    } catch {
      res.status(204).end();
    }
  });
}

/** Registra los socket events del bot */
export function registerBotHandlers(io: Server): void {
  const bot = loadMusicBot();
  if (!bot) {
    // No bot — responde con estado vacío
    io.on('connection', (socket: Socket) => {
      socket.on('bot-get-state', () => {
        socket.emit('bot-state', {
          playing: false, paused: false,
          currentTrack: null, queue: [], room: null,
        });
      });
    });
    return;
  }

  // Forward bot events to all clients
  bot.on?.('state-change', (state: any) => {
    io.emit('bot-state', state);
  });

  bot.on?.('search-results', (results: any, socketId: string) => {
    io.to(socketId).emit('bot-search-results', results);
  });

  bot.on?.('play-ok', (track: any) => {
    io.emit('bot-play-ok', track);
  });

  bot.on?.('error', (err: string) => {
    io.emit('bot-error', { message: err });
  });

  io.on('connection', (socket: Socket) => {
    socket.on('bot-get-state', ()                               => bot.getState?.().then((s: any) => socket.emit('bot-state', s)));
    socket.on('bot-search',    ({ query }: any)                 => bot.search?.(query, socket.id));
    socket.on('bot-play',      ({ urlOrTitle, requestedBy }: any) => bot.play?.(urlOrTitle, requestedBy));
    socket.on('bot-add-bulk',  ({ url, requestedBy }: any)      => bot.addBulk?.(url, requestedBy));
    socket.on('bot-skip',      ()                               => bot.skip?.());
    socket.on('bot-pause',     ()                               => bot.pause?.());
    socket.on('bot-stop',      ()                               => bot.stop?.());
    socket.on('bot-join-room', ({ room }: any)                  => bot.joinRoom?.(room));
    socket.on('bot-leave',     ()                               => bot.leave?.());
    socket.on('bot-move-room', ({ room }: any)                  => bot.moveRoom?.(room));
  });
}
