/**
 * The Midnight Archive — Music Bot ♪ Aria  (v7 — Multi-Source Edition)
 *
 * ──────────────────────────────────────────────────────────────────────────
 * NUEVAS FUNCIONALIDADES v7
 * ──────────────────────────────────────────────────────────────────────────
 *
 * 1. SPOTIFY  (Tracks, Albums, Playlists)
 *    · Detección via playDl.sp_validate(url)
 *    · Track   → busca en YouTube con "Official Audio" para mejor calidad
 *    · Album/Playlist → extrae TODOS los tracks y los añade a la cola en bulk
 *    · Metadatos originales: carátula, artista y álbum preservados en la UI
 *
 * 2. APPLE MUSIC  (Tracks, Playlists, Albums)
 *    · Detección via regex music.apple.com  (play-dl no soporta AM nativamente)
 *    · Scraping de JSON-LD / meta tags de la página para extraer título + artista
 *    · Búsqueda automática en YouTube con preferencia de calidad
 *    · Metadatos originales preservados (carátula de Apple Music)
 *
 * 3. GESTIÓN DE METADATOS PREMIUM
 *    · Cada track en la cola lleva: source, originalThumb, originalArtist, originalAlbum
 *    · El evento bot-state expone la fuente de origen
 *    · La UI puede mostrar la carátula original aunque el audio venga de YouTube
 *
 * 4. DEEP SEARCH (búsqueda de calidad)
 *    · Para orígenes externos (Spotify/Apple Music), la búsqueda en YouTube prioriza:
 *        "Artista - Canción Official Audio"
 *        "Artista - Canción High Quality"
 *        fallback: búsqueda básica
 *    · Filtros negativos opcionales para evitar versiones live / covers
 *
 * ──────────────────────────────────────────────────────────────────────────
 * ARQUITECTURA: Fan-out broadcast (sin cambios desde v6)
 *   ONE YouTube fetch → PassThrough bus → N HTTP response objects
 * ──────────────────────────────────────────────────────────────────────────
 */

'use strict';
const { PassThrough } = require('stream');
const https           = require('https');
const http            = require('http');

let ytdl   = null;
let playDl = null;
try { ytdl   = require('@distube/ytdl-core'); } catch {}
try { playDl = require('play-dl');           } catch {}

// ── Constants ────────────────────────────────────────────────────────────────

const BOT_USERNAME = '♪ Aria';
const BOT_COLOR    = '#9b3dff';
const BOT_ID       = 'music-bot';

/**
 * MPEG1 Layer3, 128 kbps, 44100 Hz, Stereo — Silent Frame (417 bytes)
 * Mantiene Cloudflare Tunnel vivo durante pausas/buffering del source stream.
 */
const SILENT_FRAME = (() => {
  const buf = Buffer.alloc(417, 0);
  buf[0] = 0xFF;
  buf[1] = 0xFB;
  buf[2] = 0x90;
  buf[3] = 0x00;
  return buf;
})();

const HEARTBEAT_INTERVAL = 8_000;

// Cuántos tracks se añaden a la cola desde un álbum/playlist (0 = sin límite)
const BULK_QUEUE_LIMIT = 50;

// ─────────────────────────────────────────────────────────────────────────────

class MusicBot {
  constructor(io) {
    this.io             = io;
    this.queue          = [];
    this.current        = null;
    this.room           = null;
    this.playing        = false;
    this.paused         = false;
    this.startedAt      = 0;
    this._currentUrl    = null;

    /** @type {Set<import('http').ServerResponse>} */
    this._streamClients = new Set();
    /** @type {PassThrough|null} */
    this._broadcast     = null;
    /** @type {import('stream').Readable|null} */
    this._sourceStream  = null;

    this._heartbeatTimer = null;

    this.available = !!(ytdl || playDl);
  }

  // ── Heartbeat (Cloudflare keep-alive) ────────────────────────────────────

  _startHeartbeat() {
    this._stopHeartbeat();
    this._heartbeatTimer = setInterval(() => {
      if (this._streamClients.size === 0) return;
      for (const res of this._streamClients) {
        try {
          if (!res.writableEnded && !res.destroyed) {
            res.write(SILENT_FRAME);
          } else {
            this._streamClients.delete(res);
          }
        } catch {
          this._streamClients.delete(res);
        }
      }
    }, HEARTBEAT_INTERVAL);
  }

  _stopHeartbeat() {
    if (this._heartbeatTimer) {
      clearInterval(this._heartbeatTimer);
      this._heartbeatTimer = null;
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // ── DEEP SEARCH — Búsqueda YouTube con preferencia de calidad ────────────
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * Realiza una búsqueda en YouTube con estrategia de calidad progresiva.
   *
   * Para fuentes externas (Spotify / Apple Music), intenta en orden:
   *   1. "<query> Official Audio"
   *   2. "<query> High Quality Audio"
   *   3. "<query>" (búsqueda básica, sin filtro)
   *
   * Para búsquedas directas del usuario, usa la búsqueda básica directamente.
   *
   * @param {string}  query       - Texto de búsqueda (ej: "Artista - Canción")
   * @param {boolean} deepSearch  - true para aplicar filtros de calidad
   * @param {number}  limit       - Número máximo de resultados
   * @returns {Promise<Array>} Lista de resultados de YouTube
   */
  async _deepYouTubeSearch(query, deepSearch = false, limit = 1) {
    if (!playDl) return [];

    const searchOpts = { source: { youtube: 'video' }, limit };

    if (deepSearch) {
      // Intento 1: Official Audio (evita versiones live, covers, remixes)
      const res1 = await playDl
        .search(`${query} Official Audio`, searchOpts)
        .catch(() => []);
      if (res1.length) return res1;

      // Intento 2: High Quality Audio
      const res2 = await playDl
        .search(`${query} High Quality Audio`, searchOpts)
        .catch(() => []);
      if (res2.length) return res2;
    }

    // Fallback: búsqueda básica (o primera llamada para búsquedas normales)
    return playDl.search(query, searchOpts).catch(() => []);
  }

  // ══════════════════════════════════════════════════════════════════════════
  // ── SPOTIFY — Resolución SIN credenciales (scraping) ─────────────────────
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * Procesa una URL de Spotify usando scraping HTML público.
   * NO requiere cuenta Premium ni credenciales de developer.
   *
   * Estrategia:
   *   1. oEmbed API de Spotify (pública, sin auth) → title + thumbnail
   *   2. Scraping de og:description → "Track · Artist · Album · Year"
   *   3. JSON-LD embebido en la página → metadatos estructurados
   *   4. Para álbumes/playlists → extrae tracks del JSON embebido en la página
   *
   * @param {string} url   - URL de Spotify (track, album o playlist)
   * @param {string} reqBy - Usuario que pidió la canción
   */
  async _resolveSpotifyUrl(url, reqBy = '') {
    const spType = _detectSpotifyType(url);
    if (!spType) return { ok: false, error: 'URL de Spotify no reconocida' };

    // ── Track individual ──────────────────────────────────────────────────
    if (spType === 'track') {
      const meta = await _scrapeSpotifyMeta(url);
      if (!meta) return { ok: false, error: 'No se pudieron obtener metadatos de Spotify' };

      const searchQuery = `${meta.name} ${meta.artist}`.trim();
      const ytResults   = await this._deepYouTubeSearch(searchQuery, true, 1);
      if (!ytResults.length) {
        return { ok: false, error: `No se encontró audio en YouTube para: ${searchQuery}` };
      }

      const yt = ytResults[0];
      return {
        ok:   true,
        type: 'single',
        track: {
          ok:             true,
          url:            yt.url,
          title:          meta.name,
          duration:       dur(yt.durationInSec || 0),
          thumb:          meta.thumb || yt.thumbnails?.[0]?.url || null,
          source:         'spotify',
          originalTitle:  meta.name,
          originalArtist: meta.artist,
          originalAlbum:  meta.album  || '',
          originalThumb:  meta.thumb  || null,
          ytChannel:      yt.channel?.name || '',
          requestedBy:    reqBy,
          id:             Date.now().toString(36),
        },
      };
    }

    // ── Álbum o Playlist (carga masiva) ──────────────────────────────────
    if (spType === 'album' || spType === 'playlist') {
      // Scrapear la página para obtener la lista de tracks del JSON embebido
      let html = '';
      try { html = await _fetchHtml(url); } catch (e) {
        return { ok: false, error: `No se pudo acceder a Spotify: ${e.message}` };
      }

      const collection = _extractSpotifyCollectionMeta(html, url);
      if (!collection) {
        return { ok: false, error: 'No se pudieron extraer tracks de Spotify. La colección puede ser privada.' };
      }

      if (!collection.tracks.length) {
        // Spotify carga la lista de tracks vía JS — no disponible en HTML inicial.
        // Añadimos la colección como entrada única buscable.
        const searchQuery = collection.name;
        const ytResults   = await this._deepYouTubeSearch(searchQuery, false, 1);
        if (!ytResults.length) {
          return { ok: false, error: `No se encontró en YouTube: ${searchQuery}` };
        }
        const yt = ytResults[0];
        return {
          ok:   true,
          type: 'single',
          track: {
            ok:             true,
            url:            yt.url,
            title:          collection.name,
            duration:       dur(yt.durationInSec || 0),
            thumb:          collection.thumb || yt.thumbnails?.[0]?.url || null,
            source:         'spotify',
            originalTitle:  collection.name,
            originalArtist: collection.artist || '',
            originalAlbum:  '',
            originalThumb:  collection.thumb  || null,
            ytChannel:      yt.channel?.name  || '',
            requestedBy:    reqBy,
            id:             Date.now().toString(36),
          },
          note: 'Spotify no expone la lista de tracks sin autenticación. Se añadió la colección como búsqueda única.',
        };
      }

      const limited = BULK_QUEUE_LIMIT > 0
        ? collection.tracks.slice(0, BULK_QUEUE_LIMIT)
        : collection.tracks;

      const resolvedTracks = await this._resolveTracksInBatches(
        limited,
        (t) => ({
          name:   t.name,
          artist: t.artist || collection.artist,
          thumb:  collection.thumb,
          album:  collection.name,
        }),
        reqBy,
        'spotify'
      );

      return {
        ok:             true,
        type:           'bulk',
        collectionName: collection.name,
        collectionThumb:collection.thumb,
        tracks:         resolvedTracks,
        totalFound:     collection.tracks.length,
        totalLoaded:    resolvedTracks.length,
      };
    }

    return { ok: false, error: `Tipo de Spotify no soportado: ${spType}` };
  }

  // ══════════════════════════════════════════════════════════════════════════
  // ── APPLE MUSIC — Resolución mediante scraping de metadatos ──────────────
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * play-dl NO soporta Apple Music nativo. Esta implementación:
   *   1. Detecta el tipo de URL (track / album / playlist)
   *   2. Hace un fetch HTTP de la página de Apple Music
   *   3. Extrae los metadatos del JSON-LD embebido o meta tags
   *   4. Busca el audio en YouTube con Deep Search
   *
   * @param {string} url   - URL de music.apple.com
   * @param {string} reqBy - Usuario que solicitó la canción
   */
  async _resolveAppleMusicUrl(url, reqBy = '') {
    // Detectar tipo por la estructura de la URL
    // Ejemplos:
    //   track   → music.apple.com/us/album/song-name/id?i=trackid
    //   album   → music.apple.com/us/album/album-name/id
    //   playlist→ music.apple.com/us/playlist/name/plid
    const amType = _detectAppleMusicType(url);

    let html = '';
    try {
      html = await _fetchHtml(url);
    } catch (e) {
      return { ok: false, error: `No se pudo acceder a Apple Music: ${e.message}` };
    }

    if (amType === 'track') {
      const meta = _extractAppleMusicTrackMeta(html, url);
      if (!meta) {
        return { ok: false, error: 'No se pudo extraer metadatos del track de Apple Music' };
      }

      const searchQuery = `${meta.name} ${meta.artist}`.trim();
      const ytResults   = await this._deepYouTubeSearch(searchQuery, true, 1);
      if (!ytResults.length) {
        return { ok: false, error: `No se encontró audio en YouTube para: ${searchQuery}` };
      }

      const yt = ytResults[0];
      const track = {
        ok:             true,
        url:            yt.url,
        title:          meta.name,
        duration:       dur(yt.durationInSec || 0),
        thumb:          meta.thumb || yt.thumbnails?.[0]?.url || null,
        source:         'apple_music',
        originalTitle:  meta.name,
        originalArtist: meta.artist,
        originalAlbum:  meta.album || '',
        originalThumb:  meta.thumb,
        ytChannel:      yt.channel?.name || '',
        requestedBy:    reqBy,
        id:             Date.now().toString(36),
      };
      return { ok: true, type: 'single', track };
    }

    if (amType === 'album' || amType === 'playlist') {
      const collectionMeta = _extractAppleMusicCollectionMeta(html, url);
      if (!collectionMeta || !collectionMeta.tracks.length) {
        return { ok: false, error: 'No se pudieron extraer tracks de Apple Music. La colección puede ser privada o requerir autenticación.' };
      }

      const limited = BULK_QUEUE_LIMIT > 0
        ? collectionMeta.tracks.slice(0, BULK_QUEUE_LIMIT)
        : collectionMeta.tracks;

      const resolvedTracks = await this._resolveTracksInBatches(
        limited,
        (t) => ({
          name:   t.name,
          artist: t.artist || collectionMeta.artist,
          thumb:  t.thumb  || collectionMeta.thumb,
          album:  collectionMeta.name,
        }),
        reqBy,
        'apple_music'
      );

      return {
        ok:             true,
        type:           'bulk',
        collectionName: collectionMeta.name,
        collectionThumb:collectionMeta.thumb,
        tracks:         resolvedTracks,
        totalFound:     collectionMeta.tracks.length,
        totalLoaded:    resolvedTracks.length,
      };
    }

    return { ok: false, error: 'Tipo de URL de Apple Music no reconocido' };
  }

  // ══════════════════════════════════════════════════════════════════════════
  // ── Bulk Track Resolver — Resuelve listas de tracks en batches paralelos ─
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * Resuelve una lista de tracks en batches de 5 en paralelo para evitar
   * rate limiting de YouTube, preservando los metadatos originales.
   *
   * @param {Array}    items       - Lista de items de la fuente
   * @param {Function} getMeta     - Extrae { name, artist, thumb, album } de cada item
   * @param {string}   reqBy       - Usuario solicitante
   * @param {string}   source      - 'spotify' | 'apple_music'
   * @returns {Promise<Array>}     - Lista de tracks resueltos (los fallidos se omiten)
   */
  async _resolveTracksInBatches(items, getMeta, reqBy, source) {
    const BATCH_SIZE = 5;
    const resolved   = [];

    for (let i = 0; i < items.length; i += BATCH_SIZE) {
      const batch   = items.slice(i, i + BATCH_SIZE);
      const results = await Promise.allSettled(
        batch.map(async (item) => {
          const meta       = getMeta(item);
          const searchQ    = `${meta.name} ${meta.artist}`.trim();
          const ytResults  = await this._deepYouTubeSearch(searchQ, true, 1);
          if (!ytResults.length) return null;

          const yt = ytResults[0];
          return {
            ok:             true,
            url:            yt.url,
            title:          meta.name,
            duration:       dur(yt.durationInSec || 0),
            thumb:          meta.thumb || yt.thumbnails?.[0]?.url || null,
            source,
            originalTitle:  meta.name,
            originalArtist: meta.artist,
            originalAlbum:  meta.album || '',
            originalThumb:  meta.thumb || null,
            ytChannel:      yt.channel?.name || '',
            requestedBy:    reqBy,
            id:             `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          };
        })
      );

      for (const r of results) {
        if (r.status === 'fulfilled' && r.value) {
          resolved.push(r.value);
        }
      }

      // Pequeña pausa entre batches para no saturar la API de YouTube
      if (i + BATCH_SIZE < items.length) {
        await new Promise(res => setTimeout(res, 300));
      }
    }

    return resolved;
  }

  // ══════════════════════════════════════════════════════════════════════════
  // ── SEARCH — Punto de entrada unificado ──────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * Busca una canción. Detecta automáticamente el origen:
   *   · Spotify URL → sp_validate + metadata
   *   · Apple Music URL → scraping + metadata
   *   · YouTube URL → resolución directa
   *   · Texto libre → búsqueda en YouTube
   *
   * @param {string} query - URL o texto de búsqueda
   */
  async search(query) {
    if (!this.available) {
      return { ok: false, error: 'Dependencias no instaladas: npm install' };
    }

    try {
      // ── Spotify ────────────────────────────────────────────────────────
      if (playDl && _isSpotifyUrl(query)) {
        const spType = _detectSpotifyType(query);
        if (spType === 'track') {
          const meta = await _scrapeSpotifyMeta(query);
          if (meta) {
            const searchQuery = `${meta.name} ${meta.artist}`.trim();
            const ytResults   = await this._deepYouTubeSearch(searchQuery, true, 5);
            return {
              ok:          true,
              results:     ytResults.map(fmtYt),
              source:      'spotify',
              spotifyMeta: meta,
            };
          }
        }
        if (spType === 'album' || spType === 'playlist') {
          // Para colecciones solo mostramos info básica — scraping de página
          let collectionName  = _spotifyUrlToName(query);
          let collectionThumb = null;
          try {
            const html = await _fetchHtml(query);
            collectionName  = _metaContent(html, 'og:title')  || collectionName;
            collectionThumb = _metaContent(html, 'og:image')  || null;
          } catch {}
          return {
            ok:              true,
            results:         [],
            source:          'spotify',
            isBulk:          true,
            bulkType:        spType,
            collectionName,
            collectionThumb,
            collectionUrl:   query,
            hint:            `Usa /add para añadir todo el ${spType} a la cola`,
          };
        }
      }

      // ── Apple Music ────────────────────────────────────────────────────
      if (_isAppleMusicUrl(query)) {
        const amType = _detectAppleMusicType(query);
        let html = '';
        try { html = await _fetchHtml(query); } catch { /* continúa sin meta */ }

        if (amType === 'track') {
          const meta = html ? _extractAppleMusicTrackMeta(html, query) : null;
          const searchQuery = meta
            ? `${meta.name} ${meta.artist}`.trim()
            : _appleUrlToSearchQuery(query);
          const ytResults = await this._deepYouTubeSearch(searchQuery, true, 5);
          return {
            ok:         true,
            results:    ytResults.map(fmtYt),
            source:     'apple_music',
            appleMeta:  meta || null,
          };
        }

        if (amType === 'album' || amType === 'playlist') {
          const meta = html ? _extractAppleMusicCollectionMeta(html, query) : null;
          return {
            ok:              true,
            results:         [],
            source:          'apple_music',
            isBulk:          true,
            bulkType:        amType,
            collectionName:  meta?.name || _appleUrlToSearchQuery(query),
            collectionThumb: meta?.thumb || null,
            collectionUrl:   query,
            hint:            `Usa /add para añadir todo el ${amType} a la cola`,
          };
        }
      }

      // ── Búsqueda general (YouTube / texto) ─────────────────────────────
      if (playDl) {
        const results = await this._deepYouTubeSearch(query, false, 5);
        return { ok: true, results: results.map(fmtYt), source: 'youtube' };
      }

      return { ok: false, error: 'play-dl no disponible' };

    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // ── RESOLVE URL — Resolución de URL/título a track reproducible ───────────
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * Resuelve cualquier entrada (URL de Spotify, Apple Music, YouTube o texto)
   * a un track reproducible con todos sus metadatos.
   *
   * Para álbumes/playlists, usa addBulkToQueue() directamente.
   *
   * @param {string} urlOrTitle - URL o texto de búsqueda
   * @param {string} reqBy      - Usuario solicitante (para metadata)
   */
  async resolveUrl(urlOrTitle, reqBy = '') {
    if (!this.available) return { ok: false, error: 'npm install requerido' };

    try {
      // ── Spotify ──────────────────────────────────────────────────────────
      if (_isSpotifyUrl(urlOrTitle)) {
        const spType = _detectSpotifyType(urlOrTitle);

        if (spType === 'track') {
          const result = await this._resolveSpotifyUrl(urlOrTitle, reqBy);
          if (result.ok && result.type === 'single') return result.track;
          return result;
        }

        if (spType === 'album' || spType === 'playlist') {
          return { ok: false, isBulk: true, bulkUrl: urlOrTitle, bulkType: spType };
        }

        return { ok: false, error: 'URL de Spotify no reconocida' };
      }

      // ── Apple Music ──────────────────────────────────────────────────────
      if (_isAppleMusicUrl(urlOrTitle)) {
        const amType = _detectAppleMusicType(urlOrTitle);

        if (amType === 'track') {
          const result = await this._resolveAppleMusicUrl(urlOrTitle, reqBy);
          if (result.ok && result.type === 'single') return result.track;
          return result;
        }

        if (amType === 'album' || amType === 'playlist') {
          return { ok: false, isBulk: true, bulkUrl: urlOrTitle, bulkType: amType };
        }

        return { ok: false, error: 'URL de Apple Music no reconocida' };
      }

      // ── YouTube URL directa ──────────────────────────────────────────────
      if (_isUrl(urlOrTitle)) {
        if (playDl) {
          const info = await playDl.video_info(urlOrTitle).catch(() => null);
          if (info) {
            const v = info.video_details;
            return {
              ok:       true,
              url:      v.url,
              title:    v.title,
              duration: dur(v.durationInSec || 0),
              thumb:    v.thumbnails?.slice(-1)[0]?.url || null,
              source:   'youtube',
              requestedBy: reqBy,
              id:       Date.now().toString(36),
            };
          }
        }
        if (ytdl) {
          const info = await ytdl.getBasicInfo(urlOrTitle).catch(() => null);
          if (info) {
            const v = info.videoDetails;
            if (v.isPrivate)      return { ok: false, error: 'Video privado o eliminado' };
            if (v.age_restricted) return { ok: false, error: 'Video restringido por edad' };
            return {
              ok:       true,
              url:      v.video_url,
              title:    v.title,
              duration: dur(parseInt(v.lengthSeconds) || 0),
              thumb:    v.thumbnails?.slice(-1)[0]?.url || null,
              source:   'youtube',
              requestedBy: reqBy,
              id:       Date.now().toString(36),
            };
          }
        }
        return { ok: true, url: urlOrTitle, title: urlOrTitle, duration: '?', thumb: null, source: 'youtube', id: Date.now().toString(36) };
      }

      // ── Búsqueda de texto en YouTube ─────────────────────────────────────
      if (playDl) {
        const results = await this._deepYouTubeSearch(urlOrTitle, false, 1);
        if (results.length) {
          const r = results[0];
          return {
            ok:       true,
            url:      r.url,
            title:    r.title || urlOrTitle,
            duration: dur(r.durationInSec || 0),
            thumb:    r.thumbnails?.[0]?.url || null,
            source:   'youtube',
            requestedBy: reqBy,
            id:       Date.now().toString(36),
          };
        }
      }

      return { ok: false, error: 'No se encontró la canción' };

    } catch (e) {
      return { ok: false, error: 'Error: ' + e.message };
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // ── QUEUE MANAGEMENT ─────────────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * Añade UN track a la cola. Para álbumes/playlists usa addBulkToQueue().
   */
  async addToQueue(urlOrTitle, requestedBy) {
    if (!this.available) return { ok: false, error: 'npm install requerido' };

    // Detectar si es bulk (álbum/playlist)
    if ((_isSpotifyUrl(urlOrTitle) && playDl) || _isAppleMusicUrl(urlOrTitle)) {
      const isSp = _isSpotifyUrl(urlOrTitle) && playDl;
      const type = isSp
        ? playDl.sp_validate(urlOrTitle)
        : _detectAppleMusicType(urlOrTitle);

      if (type === 'album' || type === 'playlist') {
        return this.addBulkToQueue(urlOrTitle, requestedBy);
      }
    }

    const resolved = await this.resolveUrl(urlOrTitle, requestedBy);
    if (!resolved.ok) return resolved;

    const track = { ...resolved, requestedBy, id: resolved.id || Date.now().toString(36) };
    this.queue.push(track);
    this.io.emit('bot-state', this.getState());
    this.io.emit('bot-queue', { queue: this.queue });
    if (!this.playing && this.room) this._playNext();

    return { ok: true, track };
  }

  /**
   * Añade TODOS los tracks de un álbum o playlist (Spotify / Apple Music).
   * Emite progreso por Socket.IO para que la UI pueda mostrar una barra.
   *
   * @param {string} url        - URL del álbum/playlist
   * @param {string} requestedBy
   */
  async addBulkToQueue(url, requestedBy) {
    if (!this.available) return { ok: false, error: 'npm install requerido' };

    this.io.emit('bot-bulk-start', { url, requestedBy, message: '⏳ Cargando colección...' });

    let result;
    if (_isSpotifyUrl(url) && playDl) {
      result = await this._resolveSpotifyUrl(url, requestedBy);
    } else if (_isAppleMusicUrl(url)) {
      result = await this._resolveAppleMusicUrl(url, requestedBy);
    } else {
      return { ok: false, error: 'URL no es de Spotify ni de Apple Music' };
    }

    if (!result.ok) return result;
    if (result.type !== 'bulk') {
      // Es un track individual — añadir normalmente
      this.queue.push(result.track);
      this.io.emit('bot-state', this.getState());
      if (!this.playing && this.room) this._playNext();
      return { ok: true, added: 1, collectionName: result.track.title };
    }

    // Añadir todos los tracks a la cola
    for (const track of result.tracks) {
      this.queue.push(track);
    }

    this.io.emit('bot-state', this.getState());
    this.io.emit('bot-queue', { queue: this.queue });
    this.io.emit('bot-bulk-done', {
      collectionName:  result.collectionName,
      collectionThumb: result.collectionThumb,
      added:           result.tracks.length,
      totalFound:      result.totalFound,
      skipped:         result.totalFound - result.tracks.length,
    });

    if (!this.playing && this.room) this._playNext();

    return {
      ok:             true,
      added:          result.tracks.length,
      totalFound:     result.totalFound,
      collectionName: result.collectionName,
    };
  }

  // ══════════════════════════════════════════════════════════════════════════
  // ── PLAYBACK ─────────────────────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════

  _playNext() {
    this._destroyInternalStream();

    if (!this.queue.length) {
      this.playing     = false;
      this.current     = null;
      this._currentUrl = null;
      this.io.emit('bot-state', this.getState());
      this.io.emit('bot-stream-changed', { url: null, track: null });
      return;
    }

    const track      = this.queue.shift();
    this.current     = track;
    this.playing     = true;
    this.paused      = false;
    this.startedAt   = Date.now();
    this._currentUrl = track.url;

    this.io.emit('bot-state', this.getState());
    this.io.emit('bot-queue', { queue: this.queue });
    this.io.to(this.room).emit('bot-now-playing', {
      track,
      botName:  BOT_USERNAME,
      botColor: BOT_COLOR,
    });
    this.io.emit('bot-stream-changed', {
      url:   `/bot/stream?t=${Date.now()}`,
      track,
    });

    this._startInternalStream();
  }

  // ── Fan-out: ONE YouTube fetch → broadcast to all HTTP clients ────────────

  async _startInternalStream() {
    if (!this._currentUrl || !this.available) return;

    const broadcast  = new PassThrough({ highWaterMark: 256 * 1024 });
    this._broadcast  = broadcast;

    broadcast.on('data', chunk => {
      for (const res of this._streamClients) {
        try {
          if (!res.writableEnded && !res.destroyed) {
            res.write(chunk);
          } else {
            this._streamClients.delete(res);
          }
        } catch {
          this._streamClients.delete(res);
        }
      }
    });

    broadcast.on('end', () => {
      this._endAllClients();
      if (this.playing && !this.paused) this._playNext();
    });

    broadcast.on('error', err => {
      console.error('[MusicBot] Broadcast error:', err.message);
      this._endAllClients();
      if (this.playing) this._playNext();
    });

    this._startHeartbeat();

    let sourceStream = null;
    try {
      if (playDl) {
        const streamInfo = await playDl.stream(this._currentUrl, { quality: 2 });
        sourceStream = streamInfo.stream;
      } else if (ytdl) {
        sourceStream = ytdl(this._currentUrl, {
          filter:         'audioonly',
          quality:        'highestaudio',
          highWaterMark:  256 * 1024,
        });
      }
    } catch (e) {
      console.warn('[MusicBot] play-dl failed, trying ytdl fallback:', e.message);
      if (ytdl) {
        try {
          sourceStream = ytdl(this._currentUrl, {
            filter:        'audioonly',
            quality:       'highestaudio',
            highWaterMark: 256 * 1024,
          });
        } catch (e2) {
          console.error('[MusicBot] ytdl fallback also failed:', e2.message);
          this.io.emit('bot-play-err', { error: `No se pudo reproducir: ${e2.message}` });
          this._playNext();
          return;
        }
      } else {
        this.io.emit('bot-play-err', { error: `Error de stream: ${e.message}` });
        this._playNext();
        return;
      }
    }

    if (!sourceStream) {
      this.io.emit('bot-play-err', { error: 'Sin motor de audio disponible' });
      this._playNext();
      return;
    }

    this._sourceStream = sourceStream;

    sourceStream.on('error', err => {
      const msg     = err.message || '';
      let friendly  = 'Error de stream: ' + msg;
      if      (msg.includes('age') || msg.includes('sign in'))
        friendly = 'Video restringido por edad';
      else if (msg.includes('private') || msg.includes('unavailable'))
        friendly = 'Video privado o no disponible';
      else if (msg.includes('429'))
        friendly = 'Demasiadas peticiones — intenta en unos segundos';
      console.error('[MusicBot] Source error:', msg);
      this.io.emit('bot-play-err', { error: friendly });
      if (!broadcast.destroyed) broadcast.destroy(err);
    });

    sourceStream.pipe(broadcast);
  }

  // ── HTTP Endpoint — client joins the fan-out broadcast ───────────────────

  pipeAudioStream(req, res) {
    res.setHeader('Access-Control-Allow-Origin',   '*');
    res.setHeader('Access-Control-Allow-Methods',  'GET, OPTIONS');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Type');

    res.setHeader('Content-Type',           'audio/mpeg');
    res.setHeader('Transfer-Encoding',      'chunked');
    res.setHeader('Connection',             'keep-alive');
    res.setHeader('Keep-Alive',             'timeout=120, max=1000');
    res.setHeader('X-Accel-Buffering',      'no');
    res.setHeader('X-Robots-Tag',           'noindex');
    res.setHeader('Cache-Control',          'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma',                 'no-cache');
    res.setHeader('Expires',               '0');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    res.flushHeaders();

    if (req.socket) {
      req.socket.setKeepAlive(true, 10_000);
      req.socket.setTimeout(0);
      req.socket.setNoDelay(true);
    }

    if (!this.current || !this._currentUrl || !this._broadcast || this._broadcast.destroyed) {
      res.status(204).end();
      return;
    }

    this._streamClients.add(res);
    console.log(`[MusicBot] Client joined. Active: ${this._streamClients.size}`);

    req.on('close', () => {
      this._streamClients.delete(res);
      try { if (!res.writableEnded) res.end(); } catch {}
      console.log(`[MusicBot] Client left. Active: ${this._streamClients.size}`);
    });

    res.on('close', () => this._streamClients.delete(res));
  }

  // ── Controls ─────────────────────────────────────────────────────────────

  skip() {
    this._destroyInternalStream();
    this._endAllClients();
    this._playNext();
  }

  pause() {
    this.paused = !this.paused;
    this.io.emit('bot-state', this.getState());
    this.io.emit('bot-pause-state', { paused: this.paused });
    return this.paused;
  }

  stop() {
    this._stopHeartbeat();
    this._destroyInternalStream();
    this._endAllClients();
    this.queue   = [];
    this.current = null;
    this.playing = false;
    this.paused  = false;
    this._currentUrl = null;
    this.io.emit('bot-state', this.getState());
    this.io.emit('bot-stream-changed', { url: null, track: null });
  }

  setRoom(room) {
    this.room = room;
    this.io.emit('bot-state', this.getState());
  }

  /**
   * Estado completo del bot, incluyendo fuente de origen del track actual.
   */
  getState() {
    return {
      available: this.available,
      room:      this.room,
      playing:   this.playing,
      paused:    this.paused,
      current:   this.current
        ? {
            ...this.current,
            // Campos de UI enriquecidos
            displayThumb:  this.current.originalThumb || this.current.thumb,
            displayArtist: this.current.originalArtist || this.current.ytChannel || '',
            displayAlbum:  this.current.originalAlbum  || '',
            sourceLabel:   _sourceLabel(this.current.source),
          }
        : null,
      queue:     this.queue.map(t => ({
        ...t,
        displayThumb:  t.originalThumb || t.thumb,
        displayArtist: t.originalArtist || t.ytChannel || '',
        displayAlbum:  t.originalAlbum  || '',
        sourceLabel:   _sourceLabel(t.source),
      })),
      botName:   BOT_USERNAME,
      botColor:  BOT_COLOR,
      streamUrl: (this.playing && this._currentUrl)
        ? `/bot/stream?t=${this.startedAt}`
        : null,
    };
  }

  // ── Internal helpers ──────────────────────────────────────────────────────

  _endAllClients() {
    for (const res of this._streamClients) {
      try { if (!res.writableEnded) res.end(); } catch {}
    }
    this._streamClients.clear();
  }

  _destroyInternalStream() {
    this._stopHeartbeat();
    if (this._sourceStream) {
      try { this._sourceStream.unpipe(); this._sourceStream.destroy(); } catch {}
      this._sourceStream = null;
    }
    if (this._broadcast) {
      try { this._broadcast.destroy(); } catch {}
      this._broadcast = null;
    }
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// ── PURE HELPERS ─────────────────────────────────────────────────────────────
// ══════════════════════════════════════════════════════════════════════════════

/** Formatea un resultado de YouTube para la respuesta de search() */
function fmtYt(r) {
  return {
    title:    r.title    || 'Sin título',
    url:      r.url,
    duration: dur(r.durationInSec || 0),
    channel:  r.channel?.name || '',
    thumb:    r.thumbnails?.[0]?.url || null,
  };
}

/** Convierte segundos a "M:SS" */
function dur(secs) {
  if (!secs) return '0:00';
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** Detecta si una cadena es una URL válida */
function _isUrl(s) {
  return /^https?:\/\//i.test(s)
    || s.includes('youtube.com')
    || s.includes('youtu.be')
    || s.includes('spotify.com')
    || s.includes('music.apple.com');
}

function _isSpotifyUrl(s) {
  return /open\.spotify\.com/i.test(s) || s.includes('spotify.com');
}

function _isAppleMusicUrl(s) {
  return /music\.apple\.com/i.test(s);
}

/**
 * Detecta el tipo de URL de Apple Music:
 *   · track    → /album/.../...?i=trackid  o  /song/
 *   · album    → /album/   (sin ?i= param)
 *   · playlist → /playlist/
 */
function _detectAppleMusicType(url) {
  if (/\/playlist\//i.test(url)) return 'playlist';
  if (/\/album\//i.test(url)) {
    // Si lleva parámetro ?i= es un track dentro de un álbum
    return /[?&]i=\d+/.test(url) ? 'track' : 'album';
  }
  if (/\/song\//i.test(url)) return 'track';
  return 'unknown';
}

/**
 * Extrae un texto de búsqueda legible desde una URL de Apple Music
 * cuando no se puede hacer scraping.
 * Ejemplo: music.apple.com/us/album/bohemian-rhapsody/...  → "bohemian rhapsody"
 */
function _appleUrlToSearchQuery(url) {
  const match = url.match(/\/(?:album|song|playlist)\/([^/]+)\//i);
  if (match) return match[1].replace(/-/g, ' ');
  return url;
}

/** Etiqueta legible de la fuente de origen */
function _sourceLabel(source) {
  switch (source) {
    case 'spotify':     return '🎵 Spotify';
    case 'apple_music': return '🍎 Apple Music';
    default:            return '▶ YouTube';
  }
}

// ── Apple Music Scraping ─────────────────────────────────────────────────────

/**
 * Descarga el HTML de una URL usando http/https nativo.
 * Sigue redirects (máx 3).
 */
function _fetchHtml(url, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    if (redirectCount > 3) return reject(new Error('Too many redirects'));
    const mod = url.startsWith('https') ? https : http;
    const req = mod.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; MusicBot/7.0)',
        'Accept':     'text/html',
      },
      timeout: 8000,
    }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return _fetchHtml(res.headers.location, redirectCount + 1)
          .then(resolve).catch(reject);
      }
      if (res.statusCode !== 200) {
        return reject(new Error(`HTTP ${res.statusCode}`));
      }
      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { data += chunk; });
      res.on('end',  ()    => resolve(data));
    });
    req.on('error',   reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
  });
}

/**
 * Extrae metadatos de un track de Apple Music desde el HTML de la página.
 * Estrategia: JSON-LD → og: meta tags → title tag
 */
function _extractAppleMusicTrackMeta(html, url) {
  try {
    // 1. JSON-LD (estructura más fiable)
    const ldMatch = html.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i);
    if (ldMatch) {
      const json = JSON.parse(ldMatch[1]);
      const entity = Array.isArray(json) ? json[0] : json;
      if (entity) {
        const name     = entity.name || '';
        const artist   = entity.byArtist?.name || entity.author?.name || '';
        const album    = entity.inAlbum?.name || '';
        const thumbRaw = entity.image || entity.thumbnailUrl || '';
        const thumb    = Array.isArray(thumbRaw) ? thumbRaw[0] : thumbRaw || null;
        if (name) return { name, artist, album, thumb };
      }
    }

    // 2. Open Graph meta tags
    const og = {
      title:  _metaContent(html, 'og:title'),
      image:  _metaContent(html, 'og:image'),
      desc:   _metaContent(html, 'og:description'),
    };
    if (og.title) {
      // Formato típico: "Song Name — Artist Name"
      const parts = og.title.split(/\s[—–-]\s/);
      return {
        name:   parts[0]?.trim() || og.title,
        artist: parts[1]?.trim() || '',
        album:  '',
        thumb:  og.image || null,
      };
    }

    // 3. <title> como último recurso
    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    if (titleMatch) {
      const t = titleMatch[1].replace(/\s*[-–|].*$/, '').trim();
      return { name: t, artist: '', album: '', thumb: null };
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Extrae los tracks de una página de álbum/playlist de Apple Music.
 * Apple Music renderiza el contenido con JS, así que obtenemos lo que
 * esté disponible en el HTML inicial (JSON-LD o meta tags de la colección).
 *
 * NOTA: Apple Music carga la lista de tracks vía JS, por lo que es posible
 * que no podamos obtener todos. En ese caso devolvemos la info de la colección
 * sin tracks individuales, y la UI debe informar al usuario.
 */
function _extractAppleMusicCollectionMeta(html, url) {
  try {
    const ldMatch = html.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i);
    if (ldMatch) {
      const json   = JSON.parse(ldMatch[1]);
      const entity = Array.isArray(json) ? json[0] : json;
      if (entity) {
        const name  = entity.name || '';
        const artist = entity.byArtist?.name || '';
        const thumb  = entity.image || entity.thumbnailUrl || null;
        const tracks = (entity.track || entity.tracks || []).map(t => ({
          name:   t.name || '',
          artist: t.byArtist?.name || artist,
          thumb:  thumb,
        })).filter(t => t.name);
        return { name, artist, thumb, tracks };
      }
    }

    // Fallback: sólo metadatos de la colección sin tracks individuales
    const name  = _metaContent(html, 'og:title') || _appleUrlToSearchQuery(url);
    const thumb = _metaContent(html, 'og:image') || null;
    return { name, artist: '', thumb, tracks: [] };

  } catch {
    return null;
  }
}

/** Extrae el contenido de un meta tag por property o name */
function _metaContent(html, key) {
  const m = html.match(new RegExp(
    `<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']+)["']`,
    'i'
  )) || html.match(new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${key}["']`,
    'i'
  ));
  return m ? m[1].trim() : null;
}

// ── Spotify Scraping (sin credenciales) ──────────────────────────────────────

/**
 * Detecta el tipo de URL de Spotify.
 * Ejemplos:
 *   open.spotify.com/track/xxx       → 'track'
 *   open.spotify.com/album/xxx       → 'album'
 *   open.spotify.com/playlist/xxx    → 'playlist'
 */
function _detectSpotifyType(url) {
  if (/spotify\.com\/track\//i.test(url))    return 'track';
  if (/spotify\.com\/album\//i.test(url))    return 'album';
  if (/spotify\.com\/playlist\//i.test(url)) return 'playlist';
  return null;
}

/**
 * Extrae metadatos de un track de Spotify usando dos fuentes públicas:
 *
 * 1. oEmbed endpoint (https://open.spotify.com/oembed?url=...)
 *    → Devuelve: { title, thumbnail_url, provider_name }
 *    → title suele ser solo el nombre de la canción (sin artista)
 *
 * 2. Scraping de og:description de la página pública
 *    → Formato típico: "Song · Artist · Album · Year · Stream on Spotify."
 *    → De ahí extraemos nombre y artista con mayor precisión
 *
 * @param {string} url - URL del track de Spotify
 * @returns {Promise<{name, artist, album, thumb}|null>}
 */
async function _scrapeSpotifyMeta(url) {
  // ── Intento 1: oEmbed API (más rápido, sin parsear HTML) ──────────────
  try {
    const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`;
    const oembedHtml = await _fetchHtml(oembedUrl);
    const oembed = JSON.parse(oembedHtml);
    if (oembed?.title) {
      // El título de oEmbed puede ser "Song - Artist" o solo "Song"
      // Intentamos obtener el artista del og:description también
      let name   = oembed.title;
      let artist = '';
      let album  = '';
      const thumb = oembed.thumbnail_url || null;

      // ── Intento 2: página principal para artista y álbum ──────────────
      try {
        const html = await _fetchHtml(url);
        const desc = _metaContent(html, 'og:description') || '';
        // Formato: "Song · Artist · Album · Year · Stream on Spotify."
        const parts = desc.split('·').map(s => s.trim());
        if (parts.length >= 2) {
          name   = parts[0] || name;
          artist = parts[1] || '';
          album  = parts[2] || '';
          // Limpiar "Stream on Spotify." del último elemento
          album  = album.replace(/\s*·?\s*Stream on Spotify\.?$/i, '').trim();
        }
        // Si og:title es más preciso que el oEmbed title, usarlo
        const ogTitle = _metaContent(html, 'og:title');
        if (ogTitle && !artist) {
          // A veces og:title es "Song - Artist"
          const dash = ogTitle.match(/^(.+?)\s+[-–]\s+(.+)$/);
          if (dash) { name = dash[1].trim(); artist = dash[2].trim(); }
        }
      } catch { /* usar datos de oEmbed */ }

      return { name: name.trim(), artist: artist.trim(), album: album.trim(), thumb };
    }
  } catch { /* continuar con scraping directo */ }

  // ── Intento 3: scraping directo de la página ──────────────────────────
  try {
    const html = await _fetchHtml(url);
    return _extractSpotifyTrackFromHtml(html);
  } catch {
    return null;
  }
}

/**
 * Extrae metadatos de un track de Spotify directamente desde el HTML de la página.
 * Usa JSON-LD → og:description → og:title en cascada.
 */
function _extractSpotifyTrackFromHtml(html) {
  // 1. JSON-LD
  try {
    const ldMatch = html.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i);
    if (ldMatch) {
      const json   = JSON.parse(ldMatch[1]);
      const entity = Array.isArray(json) ? json[0] : json;
      if (entity?.name) {
        return {
          name:   entity.name,
          artist: entity.byArtist?.name || entity.author?.name || '',
          album:  entity.inAlbum?.name  || '',
          thumb:  entity.image || entity.thumbnailUrl || null,
        };
      }
    }
  } catch {}

  // 2. og:description → "Track · Artist · Album · Year · Stream on Spotify."
  const desc = _metaContent(html, 'og:description') || '';
  if (desc) {
    const parts = desc.split('·').map(s => s.trim());
    if (parts.length >= 2) {
      return {
        name:   parts[0],
        artist: parts[1],
        album:  (parts[2] || '').replace(/\s*Stream on Spotify\.?$/i, '').trim(),
        thumb:  _metaContent(html, 'og:image') || null,
      };
    }
  }

  // 3. og:title
  const title = _metaContent(html, 'og:title');
  if (title) {
    return { name: title, artist: '', album: '', thumb: _metaContent(html, 'og:image') || null };
  }

  return null;
}

/**
 * Extrae metadatos de un álbum o playlist de Spotify desde su página HTML.
 * Spotify carga la lista de tracks vía JS, pero los primeros tracks suelen
 * estar en el HTML inicial dentro de un JSON de estado embebido.
 *
 * @param {string} html - HTML de la página de Spotify
 * @param {string} url  - URL original (para fallback)
 */
function _extractSpotifyCollectionMeta(html, url) {
  let name   = '';
  let artist = '';
  let thumb  = null;
  let tracks = [];

  // 1. og: meta tags para nombre y carátula
  name  = _metaContent(html, 'og:title')       || '';
  thumb = _metaContent(html, 'og:image')        || null;
  const desc = _metaContent(html, 'og:description') || '';
  // Para álbumes: "Album · Artist · Year · N songs"
  // Para playlists: "Playlist · Owner · N songs"
  const descParts = desc.split('·').map(s => s.trim());
  artist = descParts[1] || '';

  // 2. Buscar tracks en el JSON de estado inicial embebido por Spotify
  // Spotify inyecta datos en: <script id="initial-state" ...> (base64 o JSON directo)
  // O en: window.__SPOTIFY_INITIAL_STATE__ = {...}
  try {
    // Formato moderno: <script id="initial-state">BASE64</script>
    const stateMatch = html.match(/<script id=["']initial-state["'][^>]*>([\s\S]*?)<\/script>/i);
    if (stateMatch) {
      const decoded = Buffer.from(stateMatch[1].trim(), 'base64').toString('utf8');
      const state   = JSON.parse(decoded);
      // Navegar el árbol para encontrar tracks
      tracks = _extractTracksFromSpotifyState(state, artist, thumb);
    }
  } catch {}

  // Si no hay tracks del JSON, intentar JSON-LD
  if (!tracks.length) {
    try {
      const ldMatch = html.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i);
      if (ldMatch) {
        const json   = JSON.parse(ldMatch[1]);
        const entity = Array.isArray(json) ? json[0] : json;
        if (entity?.name) {
          name   = entity.name   || name;
          artist = entity.byArtist?.name || artist;
          thumb  = entity.image  || thumb;
          tracks = (entity.track || []).map(t => ({
            name:   t.name || '',
            artist: t.byArtist?.name || artist,
          })).filter(t => t.name);
        }
      }
    } catch {}
  }

  if (!name) name = _spotifyUrlToName(url);
  return { name, artist, thumb, tracks };
}

/**
 * Intenta extraer la lista de tracks del objeto de estado inicial de Spotify.
 * La estructura varía según la versión, así que navegamos recursivamente.
 */
function _extractTracksFromSpotifyState(state, fallbackArtist, fallbackThumb) {
  const tracks = [];
  try {
    // Buscar claves que contengan listas de tracks
    JSON.stringify(state, (key, value) => {
      if (
        key === 'tracks' && Array.isArray(value) && value.length > 0 &&
        value[0]?.name
      ) {
        for (const t of value) {
          if (t.name && tracks.length < BULK_QUEUE_LIMIT) {
            tracks.push({
              name:   t.name,
              artist: t.artists?.[0]?.name || t.artist?.name || fallbackArtist,
              thumb:  t.album?.images?.[0]?.url || fallbackThumb,
            });
          }
        }
      }
      return value;
    });
  } catch {}
  return tracks;
}

/** Convierte una URL de Spotify en un texto de búsqueda legible */
function _spotifyUrlToName(url) {
  const m = url.match(/spotify\.com\/(?:track|album|playlist)\/[^/]+\/([^/?]+)/i)
           || url.match(/spotify\.com\/(?:track|album|playlist)\/([^/?]+)/i);
  return m ? decodeURIComponent(m[1]).replace(/-/g, ' ') : 'Spotify';
}

// ─────────────────────────────────────────────────────────────────────────────

module.exports = { MusicBot, BOT_USERNAME, BOT_COLOR, BOT_ID };
