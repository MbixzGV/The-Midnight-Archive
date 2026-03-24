// ─────────────────────────────────────────────────────────────────────────────
// Constants — The Midnight Archive
// ─────────────────────────────────────────────────────────────────────────────

/** System rooms — cannot be deleted */
export const SYSTEM_ROOMS = ['void', 'archive', 'depths', 'static'] as const;
export type SystemRoom = (typeof SYSTEM_ROOMS)[number];

export const MESSAGES_PER_PAGE = 50;

/** ICE servers — TURN relay via Metered */
export const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  {
    urls:       `turn:${process.env.NEXT_PUBLIC_TURN_HOST || 'relay.metered.ca'}:80`,
    username:   process.env.NEXT_PUBLIC_TURN_USERNAME || '',
    credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL || '',
  },
  {
    urls:       `turn:${process.env.NEXT_PUBLIC_TURN_HOST || 'relay.metered.ca'}:443`,
    username:   process.env.NEXT_PUBLIC_TURN_USERNAME || '',
    credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL || '',
  },
];

/** Audio quality presets */
export const AUDIO_PRESETS = {
  voice: {
    echoCancellation:    true,
    noiseSuppression:    true,
    autoGainControl:     true,
    sampleRate:          48000,
    channelCount:        1,
    latency:             0.01,
  },
  music: {
    echoCancellation:    false,
    noiseSuppression:    false,
    autoGainControl:     false,
    sampleRate:          48000,
    channelCount:        2,
  },
} as const;

/** Mediasoup Opus codec options */
export const OPUS_CODEC_OPTIONS = {
  opusStereo:           false,
  opusDtx:              true,
  opusFec:              true,
  opusMaxPlaybackRate:  48000,
} as const;

/** Accent color presets */
export const ACCENT_PRESETS = [
  { name: 'Teal',   hsl: '170 80% 56%', hex: '#2dd4bf' },
  { name: 'Cyan',   hsl: '189 94% 43%', hex: '#06b6d4' },
  { name: 'Purple', hsl: '263 70% 66%', hex: '#a78bfa' },
  { name: 'Pink',   hsl: '330 80% 60%', hex: '#f472b6' },
  { name: 'Orange', hsl: '25 95% 53%',  hex: '#f97316' },
  { name: 'Green',  hsl: '142 76% 36%', hex: '#22c55e' },
  { name: 'Red',    hsl: '0 84% 60%',   hex: '#ef4444' },
  { name: 'Blue',   hsl: '217 91% 60%', hex: '#3b82f6' },
] as const;

export type AccentPreset = (typeof ACCENT_PRESETS)[number];

/** Max image upload size (10 MB — igual que maxHttpBufferSize del backend) */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** Typing indicator debounce ms */
export const TYPING_DEBOUNCE_MS = 2000;

/** VAD threshold 0-1 */
export const VAD_THRESHOLD = 0.12;

/** Speaking debounce */
export const SPEAKING_DEBOUNCE_MS = 200;
