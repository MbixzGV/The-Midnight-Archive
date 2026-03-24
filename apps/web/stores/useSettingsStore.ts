import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface SettingsState {
  noiseSuppression: 'rnnoise' | 'browser' | 'none';
  highPassFilter:   boolean;
  compressor:       boolean;
  inputVolume:      number;
  outputVolume:     number;
  pushToTalk:       boolean;
  pushToTalkKey:    string;
  echoCancellation: boolean;
  autoGainControl:  boolean;

  set: (fields: Partial<Omit<SettingsState, 'set'>>) => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      noiseSuppression: 'rnnoise',
      highPassFilter:   true,
      compressor:       true,
      inputVolume:      100,
      outputVolume:     100,
      pushToTalk:       false,
      pushToTalkKey:    'Space',
      echoCancellation: true,
      autoGainControl:  true,

      set: (fields) => set(fields),
    }),
    { name: 'midnight-settings' }
  )
);
