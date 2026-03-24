'use client';
import { useCallback, useRef } from 'react';
import { useSocket }     from './useSocket';
import { useVoiceStore } from '@/stores/useVoiceStore';
import { useUIStore }    from '@/stores/useUIStore';

export function useScreenShare() {
  const { toggleScreen, socket }          = useSocket();
  const { setSharing, isSharingScreen }   = useVoiceStore();
  const { addToast }                      = useUIStore();
  const screenStreamRef                   = useRef<MediaStream | null>(null);

  const startShare = useCallback(async (): Promise<MediaStream | null> => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 15, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });

      screenStreamRef.current = stream;
      setSharing(true);
      toggleScreen(true);

      // Si el usuario detiene desde el navegador
      stream.getVideoTracks()[0].addEventListener('ended', () => {
        stopShare();
      });

      return stream;
    } catch (e) {
      if ((e as Error).name !== 'NotAllowedError') {
        addToast('Error al compartir pantalla', 'error');
      }
      return null;
    }
  }, [setSharing, toggleScreen, addToast]);

  const stopShare = useCallback(() => {
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    setSharing(false);
    toggleScreen(false);
  }, [setSharing, toggleScreen]);

  return { startShare, stopShare, isSharingScreen, screenStream: screenStreamRef.current };
}
