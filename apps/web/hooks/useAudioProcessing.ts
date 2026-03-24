'use client';
import { useRef, useCallback } from 'react';
import { useSettingsStore } from '@/stores/useSettingsStore';
import { getAudioContext, resumeAudioContext } from '@/lib/audio-context';

interface AudioChain {
  rawStream:       MediaStream | null;
  processedStream: MediaStream | null;
  rnnoiseNode:     AudioWorkletNode | null;
  gateGain:        GainNode | null;
  analyser:        AnalyserNode | null;
}

export function useAudioProcessing() {
  const chainRef   = useRef<AudioChain>({
    rawStream: null, processedStream: null,
    rnnoiseNode: null, gateGain: null, analyser: null,
  });
  const settings   = useSettingsStore();
  const isReadyRef = useRef(false);

  const init = useCallback(async (stream: MediaStream): Promise<MediaStream> => {
    await resumeAudioContext();
    const ctx = getAudioContext();

    chainRef.current.rawStream = stream;

    const source      = ctx.createMediaStreamSource(stream);
    const destination = ctx.createMediaStreamDestination();
    const gateGain    = ctx.createGain();
    gateGain.gain.value = 1;
    chainRef.current.gateGain = gateGain;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.3;
    chainRef.current.analyser = analyser;

    let lastNode: AudioNode = source;

    // 1. RNNoise WASM
    if (settings.noiseSuppression === 'rnnoise' && (window as any).RNNoiseModule) {
      try {
        await ctx.audioWorklet.addModule('/rnnoise/rnnoise-processor.js');
        const rnnoiseNode = new AudioWorkletNode(ctx, 'rnnoise-processor', {
          processorOptions: { modelUrl: '/rnnoise/rnnoise.wasm' },
        });
        lastNode.connect(rnnoiseNode);
        lastNode = rnnoiseNode;
        chainRef.current.rnnoiseNode = rnnoiseNode;
      } catch (e) {
        console.warn('[RNNoise] Failed, fallback to DSP:', e);
      }
    }

    // 2. High-pass filter (corta ruido <80Hz)
    if (settings.highPassFilter) {
      const hpf = ctx.createBiquadFilter();
      hpf.type = 'highpass';
      hpf.frequency.value = 80;
      lastNode.connect(hpf);
      lastNode = hpf;
    }

    // 3. Compressor dinámico
    if (settings.compressor) {
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -24;
      compressor.knee.value      = 30;
      compressor.ratio.value     = 12;
      compressor.attack.value    = 0.003;
      compressor.release.value   = 0.25;
      lastNode.connect(compressor);
      lastNode = compressor;
    }

    // 4. Limiter (siempre activo — previene clipping)
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value      = 0;
    limiter.ratio.value     = 20;
    limiter.attack.value    = 0.001;
    limiter.release.value   = 0.1;
    lastNode.connect(limiter);

    limiter.connect(gateGain);
    gateGain.connect(analyser);
    gateGain.connect(destination);

    chainRef.current.processedStream = destination.stream;

    // Preservar video track si existe (screen share)
    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack) destination.stream.addTrack(videoTrack);

    isReadyRef.current = true;
    return destination.stream;
  }, [settings.noiseSuppression, settings.highPassFilter, settings.compressor]);

  /** Mute/unmute con transición suave (sin clicks) */
  const setMuted = useCallback((muted: boolean) => {
    const { gateGain } = chainRef.current;
    const ctx = getAudioContext();
    if (!gateGain) return;
    // Transición 5ms para evitar pop/click
    gateGain.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.005);
  }, []);

  /** Devuelve nivel 0-1 para VAD */
  const getVADLevel = useCallback((): number => {
    const { analyser } = chainRef.current;
    if (!analyser) return 0;
    const dataArray = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(dataArray);
    let sum = 0;
    for (let i = 0; i < dataArray.length; i++) sum += dataArray[i] * dataArray[i];
    return Math.sqrt(sum / dataArray.length) / 255;
  }, []);

  const destroy = useCallback(() => {
    const chain = chainRef.current;
    chain.rawStream?.getTracks().forEach((t) => t.stop());
    chain.rnnoiseNode?.port?.close();
    chainRef.current = {
      rawStream: null, processedStream: null,
      rnnoiseNode: null, gateGain: null, analyser: null,
    };
    isReadyRef.current = false;
  }, []);

  return {
    init, destroy, setMuted, getVADLevel,
    get isReady() { return isReadyRef.current; },
    get processedStream() { return chainRef.current.processedStream; },
  };
}
