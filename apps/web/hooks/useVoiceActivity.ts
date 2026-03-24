'use client';
import { useEffect, useRef, useCallback } from 'react';
import { useSocket }     from './useSocket';
import { useVoiceStore } from '@/stores/useVoiceStore';
import { useAuthStore }  from '@/stores/useAuthStore';
import { VAD_THRESHOLD, SPEAKING_DEBOUNCE_MS } from '@/lib/constants';

interface UseVADOptions {
  getVADLevel: () => number;
  enabled: boolean;
}

export function useVoiceActivity({ getVADLevel, enabled }: UseVADOptions) {
  const { setSpeaking } = useSocket();
  const isMuted         = useVoiceStore((s) => s.isMuted);
  const { user }        = useAuthStore();
  const speakingRef     = useRef(false);
  const rafRef          = useRef<number>(0);
  const debounceRef     = useRef<ReturnType<typeof setTimeout>>();

  const tick = useCallback(() => {
    if (!enabled || isMuted) {
      if (speakingRef.current) {
        speakingRef.current = false;
        setSpeaking(false);
      }
      rafRef.current = requestAnimationFrame(tick);
      return;
    }

    const level    = getVADLevel();
    const speaking = level > VAD_THRESHOLD;

    if (speaking !== speakingRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        speakingRef.current = speaking;
        setSpeaking(speaking);
        if (user) useVoiceStore.getState().updatePeer(user.username, { speaking });
      }, speaking ? 0 : SPEAKING_DEBOUNCE_MS);
    }

    rafRef.current = requestAnimationFrame(tick);
  }, [enabled, isMuted, getVADLevel, setSpeaking, user]);

  useEffect(() => {
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafRef.current);
      clearTimeout(debounceRef.current);
    };
  }, [tick]);
}
