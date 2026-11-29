export type SoundPresetId =
  | 'original'
  | 'spatial-atmos'
  | 'cinema'
  | 'vocal-melody'
  | 'deep-bass'
  | 'late-night';

export interface AudioDSPSettings {
  preset: SoundPresetId;
  enabled: boolean;
  hrtfEnabled: boolean;
  spatialWidth: number; // 0..100
  roomDepth: number; // 0..100
  eqBands: [number, number, number, number, number]; // dB (-12..+12) for 60, 230, 910, 3600, 14000 Hz
}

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
  'spatial-atmos': {
    label: 'Spatial Atmos 3D',
    subtitle: 'HRTF elevation + wide soundstage + studio punch',
    enabled: true,
    hrtfEnabled: true,
    spatialWidth: 78,
    roomDepth: 26,
    eqBands: [4.5, 1.0, 0.5, 3.0, 4.0],
  },
  cinema: {
    label: 'Theater Surround',
    subtitle: 'Deep sub-bass + wide hall reflections',
    enabled: true,
    hrtfEnabled: true,
    spatialWidth: 92,
    roomDepth: 42,
    eqBands: [6.0, 2.0, -0.5, 2.5, 3.5],
  },
  'vocal-melody': {
    label: 'Vocal & Melody',
    subtitle: 'Crystal-clear lead vocals for Telugu, Hindi & acoustic',
    enabled: true,
    hrtfEnabled: true,
    spatialWidth: 55,
    roomDepth: 18,
    eqBands: [2.0, -1.0, 2.5, 4.5, 3.0],
  },
  'deep-bass': {
    label: 'Sub Bass Boost',
    subtitle: 'Tight mono sub-lows + energetic club kick',
    enabled: true,
    hrtfEnabled: false,
    spatialWidth: 45,
    roomDepth: 12,
    eqBands: [8.0, 3.5, 0.0, 1.5, 2.5],
  },
  'late-night': {
    label: 'Late Night Balance',
    subtitle: 'Smooth dynamics for quiet headphone listening',
    enabled: true,
    hrtfEnabled: true,
    spatialWidth: 50,
    roomDepth: 15,
    eqBands: [2.5, 0.5, 1.5, 2.0, 1.0],
  },
  original: {
    label: 'Original (Flat)',
    subtitle: 'Direct unprocessed stream',
    enabled: false,
    hrtfEnabled: false,
    spatialWidth: 0,
    roomDepth: 0,
    eqBands: [0, 0, 0, 0, 0],
  },
};

/**
 * Generates a binaural stereo room Impulse Response with decorrelated early reflections
 * and a high-frequency-damped decay tail for natural 3D soundstage depth.
 */
function createSpatialImpulseBuffer(ctx: AudioContext, durationSec = 1.15): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * durationSec);
  const buffer = ctx.createBuffer(2, length, rate);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);

  // Early discrete reflections (in seconds) mimicking studio/theater side & ceiling bounces
  const earlyTapsL = [0.007, 0.014, 0.023, 0.035, 0.049];
  const earlyTapsR = [0.009, 0.017, 0.027, 0.039, 0.053];
  earlyTapsL.forEach((t, idx) => {
    const sampleIdx = Math.min(length - 1, Math.floor(t * rate));
    left[sampleIdx] += 0.45 * Math.pow(0.76, idx);
  });
  earlyTapsR.forEach((t, idx) => {
    const sampleIdx = Math.min(length - 1, Math.floor(t * rate));
    right[sampleIdx] += 0.45 * Math.pow(0.76, idx);
  });

  // Smooth decorrelated exponential tail with warm low-pass rolloff
  let lpL = 0;
  let lpR = 0;
  for (let i = Math.floor(0.012 * rate); i < length; i++) {
    const env = Math.pow(1 - i / length, 3.2) * 0.24;
    const rawL = (Math.random() * 2 - 1) * env;
    const rawR = (Math.random() * 2 - 1) * env;
    lpL = lpL * 0.62 + rawL * 0.38;
    lpR = lpR * 0.62 + rawR * 0.38;
    left[i] += lpL;
    right[i] += lpR;
  }

  return buffer;
}

/**
 * SpatialAudioDSP — Browser-native Web Audio mastering & HRTF 3D spatialization chain:
 * Input -> 5-Band EQ -> Studio Compressor ->
 *   [Dry/Center Path + Mid/Side Stereo Widener + Elevated HRTF Surround Panners + Spatial Convolver]
 * -> Brickwall Limiter -> Master Gain -> Output
 */
export class SpatialAudioDSP {
  private ctx: AudioContext;
  public readonly input: GainNode;
  public readonly output: GainNode;

  private eqNodes: BiquadFilterNode[] = [];
  private compressor: DynamicsCompressorNode;
  private limiter: DynamicsCompressorNode;

  // Mid/Side + Spatial Field Nodes
  private dryGain: GainNode;
  private midGain: GainNode;
  private sideGain: GainNode;
  private splitter: ChannelSplitterNode;
  private merger: ChannelMergerNode;
  private lInvert: GainNode;
  private rInvert: GainNode;

  // Elevated HRTF Surround Panners (3D Head-Related Transfer Function)
  private hrtfLeftPanner: PannerNode;
  private hrtfRightPanner: PannerNode;
  private hrtfLeftGain: GainNode;
  private hrtfRightGain: GainNode;

  // Acoustic Room Convolver
  private convolver: ConvolverNode;
  private convolverWetGain: GainNode;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();

    // 1. 5-Band Parametric Mastering Equalizer
    this.eqNodes = EQ_FREQUENCIES.map((freq, idx) => {
      const filter = ctx.createBiquadFilter();
      filter.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
      filter.frequency.value = freq;
      filter.Q.value = idx === 0 || idx === EQ_FREQUENCIES.length - 1 ? 0.7 : 1.1;
      filter.gain.value = 0;
      return filter;
    });

    // Chain input -> EQ0 -> EQ1 -> EQ2 -> EQ3 -> EQ4
    let head: AudioNode = this.input;
    for (const eq of this.eqNodes) {
      head.connect(eq);
      head = eq;
    }

    // 2. Studio Mastering Glue Compressor
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -16;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 2.8;
    this.compressor.attack.value = 0.008;
    this.compressor.release.value = 0.18;
    head.connect(this.compressor);

    // 3. Protective Output Brickwall Limiter (prevents clipping on heavy EQ/Spatial boosts)
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -1.5;
    this.limiter.knee.value = 2;
    this.limiter.ratio.value = 14;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.08;
    this.limiter.connect(this.output);

    // 4. Bypass / Dry Path
    this.dryGain = ctx.createGain();
    this.dryGain.gain.value = 0;
    this.compressor.connect(this.dryGain);
    this.dryGain.connect(this.limiter);

    // 5. Mid/Side Stereo Matrix + High-Frequency HRTF Elevation Surround
    this.splitter = ctx.createChannelSplitter(2);
    this.merger = ctx.createChannelMerger(2);
    this.midGain = ctx.createGain();
    this.sideGain = ctx.createGain();
    this.lInvert = ctx.createGain();
    this.rInvert = ctx.createGain();
    this.lInvert.gain.value = -1;
    this.rInvert.gain.value = -1;

    this.compressor.connect(this.splitter);

    // Mid = (L + R) * 0.5 -> centered anchor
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

    // Side L = (L - R) * 0.5, Side R = (R - L) * 0.5 -> psychoacoustic widening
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

    const sideGainL = ctx.createGain();
    const sideGainR = ctx.createGain();
    sideL.connect(this.sideGain);
    sideR.connect(sideGainR);
    // Link sideGain.gain to control both channels via update()
    this.sideGain.connect(this.merger, 0, 0);
    sideGainR.connect(this.merger, 0, 1);
    // Keep reference to right side gain via sideGainL trick -> simpler: wrap sideR through a GainNode
    this.sideGainRNode = sideGainR;
    void sideGainL;

    this.merger.connect(this.limiter);

    // 6. HRTF Elevated Surround Object Panners (High-pass > 280Hz so sub-bass stays pure mono center)
    const hrtfHP = ctx.createBiquadFilter();
    hrtfHP.type = 'highpass';
    hrtfHP.frequency.value = 280;
    this.compressor.connect(hrtfHP);

    const hrtfSplit = ctx.createChannelSplitter(2);
    hrtfHP.connect(hrtfSplit);

    this.hrtfLeftPanner = ctx.createPanner();
    this.hrtfLeftPanner.panningModel = 'HRTF';
    this.hrtfLeftPanner.distanceModel = 'inverse';
    this.hrtfLeftPanner.positionX.setValueAtTime(-1.8, ctx.currentTime);
    this.hrtfLeftPanner.positionY.setValueAtTime(0.95, ctx.currentTime); // Overhead height cue
    this.hrtfLeftPanner.positionZ.setValueAtTime(-0.5, ctx.currentTime);

    this.hrtfRightPanner = ctx.createPanner();
    this.hrtfRightPanner.panningModel = 'HRTF';
    this.hrtfRightPanner.distanceModel = 'inverse';
    this.hrtfRightPanner.positionX.setValueAtTime(1.8, ctx.currentTime);
    this.hrtfRightPanner.positionY.setValueAtTime(0.95, ctx.currentTime);
    this.hrtfRightPanner.positionZ.setValueAtTime(-0.5, ctx.currentTime);

    this.hrtfLeftGain = ctx.createGain();
    this.hrtfRightGain = ctx.createGain();

    hrtfSplit.connect(this.hrtfLeftPanner, 0);
    hrtfSplit.connect(this.hrtfRightPanner, 1);
    this.hrtfLeftPanner.connect(this.hrtfLeftGain);
    this.hrtfRightPanner.connect(this.hrtfRightGain);
    this.hrtfLeftGain.connect(this.limiter);
    this.hrtfRightGain.connect(this.limiter);

    // 7. Spatial Room Convolver
    this.convolver = ctx.createConvolver();
    this.convolver.buffer = createSpatialImpulseBuffer(ctx, 1.15);
    this.convolverWetGain = ctx.createGain();
    this.convolverWetGain.gain.value = 0;

    const convHP = ctx.createBiquadFilter();
    convHP.type = 'highpass';
    convHP.frequency.value = 220;
    this.compressor.connect(convHP);
    convHP.connect(this.convolver);
    this.convolver.connect(this.convolverWetGain);
    this.convolverWetGain.connect(this.limiter);
  }

  private sideGainRNode: GainNode;

  public applySettings(settings: AudioDSPSettings): void {
    const now = this.ctx.currentTime;

    if (!settings.enabled) {
      // Clean bypass
      this.eqNodes.forEach((eq) => eq.gain.setTargetAtTime(0, now, 0.03));
      this.dryGain.gain.setTargetAtTime(1, now, 0.03);
      this.midGain.gain.setTargetAtTime(0, now, 0.03);
      this.sideGain.gain.setTargetAtTime(0, now, 0.03);
      this.sideGainRNode.gain.setTargetAtTime(0, now, 0.03);
      this.hrtfLeftGain.gain.setTargetAtTime(0, now, 0.03);
      this.hrtfRightGain.gain.setTargetAtTime(0, now, 0.03);
      this.convolverWetGain.gain.setTargetAtTime(0, now, 0.03);
      this.compressor.ratio.setTargetAtTime(1, now, 0.03);
      return;
    }

    // Active DSP
    this.dryGain.gain.setTargetAtTime(0, now, 0.03);
    this.compressor.ratio.setTargetAtTime(settings.preset === 'late-night' ? 6 : 2.8, now, 0.03);

    settings.eqBands.forEach((db, idx) => {
      const clamped = Math.max(-12, Math.min(12, db));
      this.eqNodes[idx]?.gain.setTargetAtTime(clamped, now, 0.03);
    });

    // Mid/Side Stereo Width (0..100 -> side gain 0.85..2.05)
    const widthFactor = Math.max(0, Math.min(1, settings.spatialWidth / 100));
    const midVal = 1.0 - widthFactor * 0.12;
    const sideVal = 0.85 + widthFactor * 1.15;

    this.midGain.gain.setTargetAtTime(midVal, now, 0.03);
    this.sideGain.gain.setTargetAtTime(sideVal, now, 0.03);
    this.sideGainRNode.gain.setTargetAtTime(sideVal, now, 0.03);

    // HRTF Elevated Surround Channels
    const hrtfLevel = settings.hrtfEnabled ? 0.18 + widthFactor * 0.24 : 0;
    this.hrtfLeftGain.gain.setTargetAtTime(hrtfLevel, now, 0.03);
    this.hrtfRightGain.gain.setTargetAtTime(hrtfLevel, now, 0.03);

    // Spatial Room Depth Convolver (0..100 -> 0..0.38 wet)
    const roomLevel = Math.max(0, Math.min(1, settings.roomDepth / 100)) * 0.38;
    this.convolverWetGain.gain.setTargetAtTime(roomLevel, now, 0.03);
  }
}
