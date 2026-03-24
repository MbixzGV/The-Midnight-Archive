/**
 * Singleton AudioContext manager.
 * Reuses the same context across the app to avoid the 6-context browser limit.
 */

let ctx: AudioContext | null = null;

export function getAudioContext(): AudioContext {
  if (!ctx || ctx.state === 'closed') {
    ctx = new (window.AudioContext || (window as any).webkitAudioContext)({
      sampleRate:  48000,
      latencyHint: 'interactive',
    });
  }
  return ctx;
}

export async function resumeAudioContext(): Promise<void> {
  const c = getAudioContext();
  if (c.state === 'suspended') await c.resume();
}

export function closeAudioContext(): void {
  ctx?.close().catch(() => {});
  ctx = null;
}
