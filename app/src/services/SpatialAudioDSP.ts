export type SoundPresetId =
  | 'original'
  | 'spatial-atmos'
  | 'cinema'
  | 'vocal-melody'
  | 'deep-bass'
  | 'late-night';

export type AudioQualityMode = 'auto' | 'lossless' | 'very-high' | 'high' | 'normal';

export interface StreamQualityInfo {
  codec: string;
  bitrateKbps: number | null;
  sampleRateHz: number | null;
  isLossless: boolean;
  isPreview: boolean;
  sourceLabel: string;
  dspMode: 'bit-perfect' | 'web-audio-dsp' | 'native-hardware';
}

export interface AudioDSPSettings {
  preset: SoundPresetId;
  enabled: boolean;
  hrtfEnabled: boolean;
  spatialWidth: number; // 0..100
  roomDepth: number; // 0..100
  eqBands: [number, number, number, number, number]; // dB (-12..+12) for 60, 230, 910, 3600, 14000 Hz
}

export const AUDIO_QUALITY_OPTIONS: Array<{
  id: AudioQualityMode;
  label: string;
  detail: string;
}> = [
  { id: 'auto', label: 'Auto (Adaptive)', detail: '320 kbps on Wi-Fi/4G, adapts down smoothly on slow links' },
  { id: 'lossless', label: 'Lossless / Hi-Res', detail: 'Plays imported FLAC/WAV/ALAC untouched; max 320 kbps online' },
  { id: 'very-high', label: 'Very High (320 kbps)', detail: 'Maximum AAC 320 kbps full-length streams' },
  { id: 'high', label: 'High (160 kbps)', detail: 'Balanced quality and mobile data usage' },
  { id: 'normal', label: 'Data Saver (96 kbps)', detail: 'Fastest load on weak mobile connections' },
];

export const EQ_FREQUENCIES = [60, 230, 910, 3600, 14000] as const;

export const SOUND_PRESETS: Record<
  SoundPresetId,
  {
    label: string;
    subtitle: string;
    enabled: boolean;
    hrtfEnabled: boolean;
    spatialWidth: number;
    roomDepth: number;
    eqBands: [number, number, number, number, number];
  }
> = {
  original: {
    label: 'Bit-Perfect (Original)',
    subtitle: 'True wire bypass: zero EQ, compression, or phase processing',
    enabled: false,
    hrtfEnabled: false,
    spatialWidth: 0,
    roomDepth: 0,
    eqBands: [0, 0, 0, 0, 0],
  },
  'spatial-atmos': {
    label: 'Natural Spatial',
    subtitle: 'Subtle soundstage width without harshness or pumping',
    enabled: true,
    hrtfEnabled: true,
    spatialWidth: 42,
    roomDepth: 12,
    eqBands: [1.5, 0.0, 0.0, 1.5, 1.5],
  },
  cinema: {
    label: 'Theater Surround',
    subtitle: 'Wider room depth and gentle sub-bass warmth',
    enabled: true,
    hrtfEnabled: true,
    spatialWidth: 58,
    roomDepth: 22,
    eqBands: [2.5, 0.5, -0.5, 1.5, 2.0],
  },
  'vocal-melody': {
    label: 'Vocal & Melody',
    subtitle: 'Clear midrange vocals for Telugu, Hindi & acoustic tracks',
    enabled: true,
    hrtfEnabled: false,
    spatialWidth: 28,
    roomDepth: 8,
    eqBands: [0.5, -1.0, 2.0, 2.5, 1.5],
  },
  'deep-bass': {
    label: 'Warm Bass',
    subtitle: 'Controlled low-end lift without muddying vocals',
    enabled: true,
    hrtfEnabled: false,
    spatialWidth: 20,
    roomDepth: 5,
    eqBands: [3.5, 1.5, 0.0, 0.5, 1.0],
  },
  'late-night': {
    label: 'Late Night Leveling',
    subtitle: 'Gentle dynamic leveling for quiet headphone listening',
    enabled: true,
    hrtfEnabled: false,
    spatialWidth: 22,
    roomDepth: 6,
    eqBands: [1.5, 0.5, 1.0, 1.5, 0.5],
  },
};

function createSpatialImpulseBuffer(ctx: AudioContext, durationSec = 0.85): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * durationSec);
  const buffer = ctx.createBuffer(2, length, rate);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);

  const earlyTapsL = [0.008, 0.016, 0.026, 0.038];
  const earlyTapsR = [0.01, 0.019, 0.03, 0.043];
  earlyTapsL.forEach((t, idx) => {
    const sampleIdx = Math.min(length - 1, Math.floor(t * rate));
    left[sampleIdx] += 0.28 * Math.pow(0.72, idx);
  });
  earlyTapsR.forEach((t, idx) => {
    const sampleIdx = Math.min(length - 1, Math.floor(t * rate));
    right[sampleIdx] += 0.28 * Math.pow(0.72, idx);
  });

  let lpL = 0;
  let lpR = 0;
  for (let i = Math.floor(0.015 * rate); i < length; i++) {
    const env = Math.pow(1 - i / length, 3.6) * 0.14;
    const rawL = (Math.random() * 2 - 1) * env;
    const rawR = (Math.random() * 2 - 1) * env;
    lpL = lpL * 0.72 + rawL * 0.28;
    lpR = lpR * 0.72 + rawR * 0.28;
    left[i] += lpL;
    right[i] += lpR;
  }

  return buffer;
}

/**
 * SpatialAudioDSP — Clean Web Audio processing with a true Bit-Perfect hardware wire bypass
 * when disabled, and low-distortion / phase-safe spatialization when enabled.
 */
export class SpatialAudioDSP {
  private ctx: AudioContext;
  public readonly input: GainNode;
  public readonly output: GainNode;

  // True bit-perfect wire bypass (skips EQ, compressor, limiter, splitter, and convolver)
  private bypassGain: GainNode;
  private processedMasterGain: GainNode;

  private eqNodes: BiquadFilterNode[] = [];
  private compressor: DynamicsCompressorNode;
  private limiter: DynamicsCompressorNode;

  private dryGain: GainNode;
  private midGain: GainNode;
  private sideGain: GainNode;
  private sideGainRNode: GainNode;
  private splitter: ChannelSplitterNode;
  private merger: ChannelMergerNode;
  private lInvert: GainNode;
  private rInvert: GainNode;

  private hrtfLeftPanner: PannerNode;
  private hrtfRightPanner: PannerNode;
  private hrtfLeftGain: GainNode;
  private hrtfRightGain: GainNode;

  private convolver: ConvolverNode;
  private convolverWetGain: GainNode;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();

    // True wire bypass path
    this.bypassGain = ctx.createGain();
    this.bypassGain.gain.value = 1;
    this.input.connect(this.bypassGain);
    this.bypassGain.connect(this.output);

    // Processed path output stage
    this.processedMasterGain = ctx.createGain();
    this.processedMasterGain.gain.value = 0;
    this.processedMasterGain.connect(this.output);

    // 1. 5-Band Parametric Equalizer
    this.eqNodes = EQ_FREQUENCIES.map((freq, idx) => {
      const filter = ctx.createBiquadFilter();
      filter.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
      filter.frequency.value = freq;
      filter.Q.value = idx === 0 || idx === EQ_FREQUENCIES.length - 1 ? 0.707 : 1.0;
      filter.gain.value = 0;
      return filter;
    });

    let head: AudioNode = this.input;
    for (const eq of this.eqNodes) {
      head.connect(eq);
      head = eq;
    }

    // 2. Dynamic Leveler (disabled/ratio=1 except in Late Night mode)
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -20;
    this.compressor.knee.value = 24;
    this.compressor.ratio.value = 1;
    this.compressor.attack.value = 0.015;
    this.compressor.release.value = 0.22;
    head.connect(this.compressor);

    // 3. Gentle Soft Limiter (only catches inter-sample peaks above -0.6 dBFS)
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -0.6;
    this.limiter.knee.value = 6;
    this.limiter.ratio.value = 4;
    this.limiter.attack.value = 0.004;
    this.limiter.release.value = 0.12;
    this.limiter.connect(this.processedMasterGain);

    // 4. Dry path inside processed chain
    this.dryGain = ctx.createGain();
    this.dryGain.gain.value = 0;
    this.compressor.connect(this.dryGain);
    this.dryGain.connect(this.limiter);

    // 5. Phase-Safe Mid/Side Matrix
    this.splitter = ctx.createChannelSplitter(2);
    this.merger = ctx.createChannelMerger(2);
    this.midGain = ctx.createGain();
    this.sideGain = ctx.createGain();
    this.lInvert = ctx.createGain();
    this.rInvert = ctx.createGain();
    this.lInvert.gain.value = -1;
    this.rInvert.gain.value = -1;

    this.compressor.connect(this.splitter);

    const midSumL = ctx.createGain();
    const midSumR = ctx.createGain();
    midSumL.gain.value = 0.5;
    midSumR.gain.value = 0.5;
    this.splitter.connect(midSumL, 0);
    this.splitter.connect(midSumR, 1);
    midSumL.connect(this.midGain);
    midSumR.connect(this.midGain);
    this.midGain.connect(this.merger, 0, 0);
    this.midGain.connect(this.merger, 0, 1);

    const sideL = ctx.createGain();
    const sideR = ctx.createGain();
    sideL.gain.value = 0.5;
    sideR.gain.value = 0.5;
    this.splitter.connect(sideL, 0);
    this.splitter.connect(this.rInvert, 1);
    this.rInvert.connect(sideL);

    this.splitter.connect(sideR, 1);
    this.splitter.connect(this.lInvert, 0);
    this.lInvert.connect(sideR);

    const sideGainR = ctx.createGain();
    sideL.connect(this.sideGain);
    sideR.connect(sideGainR);
    this.sideGain.connect(this.merger, 0, 0);
    sideGainR.connect(this.merger, 0, 1);
    this.sideGainRNode = sideGainR;
    this.merger.connect(this.limiter);

    // 6. Subtle HRTF Surround (> 350Hz so vocals & bass keep center clarity)
    const hrtfHP = ctx.createBiquadFilter();
    hrtfHP.type = 'highpass';
    hrtfHP.frequency.value = 350;
    this.compressor.connect(hrtfHP);

    const hrtfSplit = ctx.createChannelSplitter(2);
    hrtfHP.connect(hrtfSplit);

    this.hrtfLeftPanner = ctx.createPanner();
    this.hrtfLeftPanner.panningModel = 'HRTF';
    this.hrtfLeftPanner.distanceModel = 'inverse';
    this.hrtfLeftPanner.positionX.setValueAtTime(-1.5, ctx.currentTime);
    this.hrtfLeftPanner.positionY.setValueAtTime(0.7, ctx.currentTime);
    this.hrtfLeftPanner.positionZ.setValueAtTime(-0.4, ctx.currentTime);

    this.hrtfRightPanner = ctx.createPanner();
    this.hrtfRightPanner.panningModel = 'HRTF';
    this.hrtfRightPanner.distanceModel = 'inverse';
    this.hrtfRightPanner.positionX.setValueAtTime(1.5, ctx.currentTime);
    this.hrtfRightPanner.positionY.setValueAtTime(0.7, ctx.currentTime);
    this.hrtfRightPanner.positionZ.setValueAtTime(-0.4, ctx.currentTime);

    this.hrtfLeftGain = ctx.createGain();
    this.hrtfRightGain = ctx.createGain();
    hrtfSplit.connect(this.hrtfLeftPanner, 0);
    hrtfSplit.connect(this.hrtfRightPanner, 1);
    this.hrtfLeftPanner.connect(this.hrtfLeftGain);
    this.hrtfRightPanner.connect(this.hrtfRightGain);
    this.hrtfLeftGain.connect(this.limiter);
    this.hrtfRightGain.connect(this.limiter);

    // 7. Gentle Spatial Room Convolver
    this.convolver = ctx.createConvolver();
    this.convolver.buffer = createSpatialImpulseBuffer(ctx, 0.85);
    this.convolverWetGain = ctx.createGain();
    this.convolverWetGain.gain.value = 0;

    const convHP = ctx.createBiquadFilter();
    convHP.type = 'highpass';
    convHP.frequency.value = 280;
    this.compressor.connect(convHP);
    convHP.connect(this.convolver);
    this.convolver.connect(this.convolverWetGain);
    this.convolverWetGain.connect(this.limiter);
  }

  public applySettings(settings: AudioDSPSettings): void {
    const now = this.ctx.currentTime;

    if (!settings.enabled) {
      this.bypassGain.gain.setTargetAtTime(1, now, 0.02);
      this.processedMasterGain.gain.setTargetAtTime(0, now, 0.02);
      this.eqNodes.forEach((eq) => eq.gain.setTargetAtTime(0, now, 0.03));
      this.compressor.ratio.setTargetAtTime(1, now, 0.03);
      return;
    }

    this.bypassGain.gain.setTargetAtTime(0, now, 0.02);
    this.processedMasterGain.gain.setTargetAtTime(1, now, 0.02);
    this.dryGain.gain.setTargetAtTime(0, now, 0.03);
    this.compressor.ratio.setTargetAtTime(settings.preset === 'late-night' ? 2.4 : 1, now, 0.03);

    settings.eqBands.forEach((db, idx) => {
      const clamped = Math.max(-10, Math.min(8, db));
      this.eqNodes[idx]?.gain.setTargetAtTime(clamped, now, 0.03);
    });

    // Safe stereo width cap (0.90..1.35) to prevent phase hollowing
    const widthFactor = Math.max(0, Math.min(1, settings.spatialWidth / 100));
    const midVal = 1.0 - widthFactor * 0.06;
    const sideVal = 0.9 + widthFactor * 0.45;
    this.midGain.gain.setTargetAtTime(midVal, now, 0.03);
    this.sideGain.gain.setTargetAtTime(sideVal, now, 0.03);
    this.sideGainRNode.gain.setTargetAtTime(sideVal, now, 0.03);

    const hrtfLevel = settings.hrtfEnabled ? 0.08 + widthFactor * 0.14 : 0;
    this.hrtfLeftGain.gain.setTargetAtTime(hrtfLevel, now, 0.03);
    this.hrtfRightGain.gain.setTargetAtTime(hrtfLevel, now, 0.03);

    const roomLevel = Math.max(0, Math.min(1, settings.roomDepth / 100)) * 0.16;
    this.convolverWetGain.gain.setTargetAtTime(roomLevel, now, 0.03);
  }
}
