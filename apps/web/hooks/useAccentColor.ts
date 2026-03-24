'use client';
import { useEffect } from 'react';
import { useUIStore }    from '@/stores/useUIStore';
import { ACCENT_PRESETS } from '@/lib/constants';

export function useAccentColor() {
  const { accentColor, setAccentColor } = useUIStore();

  useEffect(() => {
    applyAccentColor(accentColor);
  }, [accentColor]);

  return { accentColor, setAccentColor, presets: ACCENT_PRESETS };
}

/** Aplica color directamente al DOM sin re-render */
export function applyAccentColor(hex: string) {
  const preset = ACCENT_PRESETS.find((p) => p.hex === hex) || ACCENT_PRESETS[0];
  const root   = document.documentElement;
  root.style.setProperty('--accent', preset.hsl);
  const rgb = hex.replace('#', '').match(/.{2}/g)!.map((x) => parseInt(x, 16));
  root.style.setProperty('--accent-rgb', rgb.join(', '));
  useUIStore.setState({ accentColor: hex });
}
