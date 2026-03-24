'use client';
import { useCallback, useRef } from 'react';
import { useSocket }    from './useSocket';
import { useAuthStore } from '@/stores/useAuthStore';
import { TYPING_DEBOUNCE_MS } from '@/lib/constants';

export function usePresence(channelKey: string) {
  const { typingStart, typingStop } = useSocket();
  const { user }                    = useAuthStore();
  const isTypingRef                 = useRef(false);
  const stopTimerRef                = useRef<ReturnType<typeof setTimeout>>();

  const onKeystroke = useCallback(() => {
    if (!user) return;
    if (!isTypingRef.current) {
      isTypingRef.current = true;
      typingStart(channelKey);
    }
    clearTimeout(stopTimerRef.current);
    stopTimerRef.current = setTimeout(() => {
      isTypingRef.current = false;
      typingStop(channelKey);
    }, TYPING_DEBOUNCE_MS);
  }, [user, channelKey, typingStart, typingStop]);

  const onSubmit = useCallback(() => {
    if (!user) return;
    clearTimeout(stopTimerRef.current);
    if (isTypingRef.current) {
      isTypingRef.current = false;
      typingStop(channelKey);
    }
  }, [user, channelKey, typingStop]);

  return { onKeystroke, onSubmit };
}
