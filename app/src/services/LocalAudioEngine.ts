import { TrackObject } from '../types/spotify';
import { apiUrl } from './apiBase';
import {
  AudioDSPSettings,
  AudioQualityMode,
  SOUND_PRESETS,
  SpatialAudioDSP,
  StreamQualityInfo,
} from './SpatialAudioDSP';

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Encodes a stereo AudioBuffer into a standard RIFF/WAV Blob so it can be played
 * natively via HTMLAudioElement (enabling instant seek, MediaSession, duration, etc.)
 * and routed through Web Audio API GainNode + AnalyserNode.
 */
function audioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = length * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const left = buffer.getChannelData(0);
  const right = numChannels > 1 ? buffer.getChannelData(1) : left;

  let offset = 44;
  for (let i = 0; i < length; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    view.setInt16(offset, l < 0 ? l * 0x8000 : l * 0x7fff, true);
    view.setInt16(offset + 2, r < 0 ? r * 0x8000 : r * 0x7fff, true);
    offset += 4;
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

/**
 * Renders a multi-instrument musical track (chords, bass, arpeggio/lead, drums)
 * offline using OfflineAudioContext in ~15-30ms.
 */
async function renderTrackWavUrl(track: TrackObject): Promise<string> {
  const sampleRate = 44100; // CD-quality 16-bit uncompressed PCM WAV
  const durationSec = Math.max(10, track.duration_ms / 1000);
  const totalSamples = Math.floor(sampleRate * durationSec);
  const offline = new OfflineAudioContext(2, totalSamples, sampleRate);

  const master = offline.createGain();
  master.gain.value = 0.72;
  master.connect(offline.destination);

  const { bpm, chords, style } = track.synth;
  const beatDur = 60 / bpm;
  const barDur = beatDur * 4;
  const numBars = Math.ceil(durationSec / barDur);

  // Create shared short noise buffer for hi-hats / snare texture
  const noiseBuffer = offline.createBuffer(1, Math.floor(sampleRate * 0.25), sampleRate);
  const noiseData = noiseBuffer.getChannelData(0);
  for (let i = 0; i < noiseData.length; i++) {
    noiseData[i] = Math.random() * 2 - 1;
  }

  for (let bar = 0; bar < numBars; bar++) {
    const barStart = bar * barDur;
    if (barStart >= durationSec) break;
    const chord = chords[bar % chords.length];

    // 1. Warm Chord Pad / Electric Piano
    chord.forEach((midi, idx) => {
      const osc = offline.createOscillator();
      const filter = offline.createBiquadFilter();
      const gain = offline.createGain();

      osc.type = style === 'synthwave' || style === 'house' ? 'sawtooth' : style === 'rock' ? 'square' : 'triangle';
      osc.frequency.value = midiToFreq(midi);
      osc.detune.value = idx % 2 === 0 ? -4 : 4;

      filter.type = 'lowpass';
      filter.frequency.value = style === 'lofi' || style === 'jazz' ? 900 : style === 'ambient' ? 1100 : 1850;

      const chordGain = style === 'rock' ? 0.06 : 0.095;
      gain.gain.setValueAtTime(0.001, barStart);
      gain.gain.linearRampToValueAtTime(chordGain, barStart + (style === 'ambient' ? 0.45 : 0.05));
      gain.gain.exponentialRampToValueAtTime(0.004, Math.min(durationSec, barStart + barDur));

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      osc.start(barStart);
      osc.stop(Math.min(durationSec, barStart + barDur + 0.05));
    });

    // 2. Bassline (root note pattern)
    const bassSteps = style === 'house' || style === 'synthwave' ? 8 : 4;
    const bassStepDur = barDur / bassSteps;
    for (let s = 0; s < bassSteps; s++) {
      const t = barStart + s * bassStepDur;
      if (t >= durationSec) break;
      const osc = offline.createOscillator();
      const filter = offline.createBiquadFilter();
      const gain = offline.createGain();

      osc.type = style === 'lofi' || style === 'jazz' || style === 'acoustic' ? 'sine' : 'triangle';
      const octaveShift = style === 'house' && s % 2 === 1 ? -12 : -24;
      osc.frequency.value = midiToFreq(chord[0] + octaveShift);

      filter.type = 'lowpass';
      filter.frequency.value = 380;

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.24, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.008, Math.min(durationSec, t + bassStepDur * 0.9));

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      osc.start(t);
      osc.stop(Math.min(durationSec, t + bassStepDur));
    }

    // 3. Melodic Arpeggio / Pluck Lead
    const arpSteps = style === 'ambient' ? 4 : 8;
    const arpDur = barDur / arpSteps;
    for (let a = 0; a < arpSteps; a++) {
      const t = barStart + a * arpDur;
      if (t >= durationSec) break;
      // Skip occasional step for human groove
      if ((bar + a) % 5 === 4 && style !== 'synthwave') continue;

      const noteMidi = chord[(a + bar) % chord.length] + 12;
      const osc = offline.createOscillator();
      const gain = offline.createGain();
      const pan = offline.createStereoPanner();

      osc.type = style === 'synthwave' ? 'triangle' : 'sine';
      osc.frequency.value = midiToFreq(noteMidi);
      pan.pan.value = Math.sin(a * 0.9) * 0.45;

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, Math.min(durationSec, t + arpDur * 0.85));

      osc.connect(gain);
      gain.connect(pan);
      pan.connect(master);
      osc.start(t);
      osc.stop(Math.min(durationSec, t + arpDur));
    }

    // 4. Percussion (Kick + Hat) for rhythmic genres
    if (style !== 'ambient') {
      for (let beat = 0; beat < 4; beat++) {
        const t = barStart + beat * beatDur;
        if (t >= durationSec) break;

        // Kick on 0, 2 (or all 4 for house/synthwave)
        if (beat === 0 || beat === 2 || style === 'house' || style === 'synthwave') {
          const kickOsc = offline.createOscillator();
          const kickGain = offline.createGain();
          kickOsc.type = 'sine';
          kickOsc.frequency.setValueAtTime(128, t);
          kickOsc.frequency.exponentialRampToValueAtTime(42, t + 0.14);

          kickGain.gain.setValueAtTime(0.32, t);
          kickGain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);

          kickOsc.connect(kickGain);
          kickGain.connect(master);
          kickOsc.start(t);
          kickOsc.stop(Math.min(durationSec, t + 0.24));
        }

        // Snare / Clap on 1 and 3
        if (beat === 1 || beat === 3) {
          const noise = offline.createBufferSource();
          noise.buffer = noiseBuffer;
          const hp = offline.createBiquadFilter();
          hp.type = 'bandpass';
          hp.frequency.value = 1600;
          const ng = offline.createGain();
          ng.gain.setValueAtTime(style === 'lofi' ? 0.06 : 0.12, t);
          ng.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
          noise.connect(hp);
          hp.connect(ng);
          ng.connect(master);
          noise.start(t);
          noise.stop(Math.min(durationSec, t + 0.15));
        }

        // Off-beat Hi-Hat
        const hatTime = t + beatDur * 0.5;
        if (hatTime < durationSec) {
          const hat = offline.createBufferSource();
          hat.buffer = noiseBuffer;
          const hp = offline.createBiquadFilter();
          hp.type = 'highpass';
          hp.frequency.value = 5500;
          const hg = offline.createGain();
          hg.gain.setValueAtTime(0.045, hatTime);
          hg.gain.exponentialRampToValueAtTime(0.001, hatTime + 0.06);
          hat.connect(hp);
          hp.connect(hg);
          hg.connect(master);
          hat.start(hatTime);
          hat.stop(Math.min(durationSec, hatTime + 0.07));
        }
      }
    }
  }

  // Smooth fade-out at end
  const fadeStart = Math.max(0, durationSec - 1.5);
  master.gain.setValueAtTime(0.72, fadeStart);
  master.gain.linearRampToValueAtTime(0.0, durationSec);

  const rendered = await offline.startRendering();
  const blob = audioBufferToWavBlob(rendered);
  return URL.createObjectURL(blob);
}

type EngineCallbacks = {
  onTimeUpdate: (positionMs: number, durationMs: number) => void;
  onEnded: () => void;
  onPlayStateChange: (isPlaying: boolean) => void;
};

function cleanSearchTitle(raw: string): string {
  return raw
    .replace(/\s*[\(\[].*?[\)\]]/g, ' ')
    .replace(/[-|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'from', 'with', 'feat', 'song', 'video', 'audio', 'full',
  'remix', 'version', 'original', 'motion', 'picture', 'soundtrack', 'special',
]);

function significantWords(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) || []).filter(
    (w) => w.length >= 2 && !STOP_WORDS.has(w)
  );
}

interface ResolvedStream {
  url: string;
  codec: string;
  bitrateKbps: number | null;
  sampleRateHz: number | null;
  isLossless: boolean;
  isPreview: boolean;
  sourceLabel: string;
}

function getEffectiveBitratePreference(mode: AudioQualityMode): '320kbps' | '160kbps' | '96kbps' {
  if (mode === 'normal') return '96kbps';
  if (mode === 'high') return '160kbps';
  if (mode === 'lossless' || mode === 'very-high') return '320kbps';

  // Auto adaptive check via Network Information API
  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { connection?: { effectiveType?: string; downlink?: number } }) : null;
  const net = nav?.connection;
  if (net) {
    if (net.effectiveType === 'slow-2g' || net.effectiveType === '2g') return '96kbps';
    if (net.effectiveType === '3g' || (typeof net.downlink === 'number' && net.downlink > 0 && net.downlink < 1.5)) {
      return '160kbps';
    }
  }
  return '320kbps';
}

function bitrateOrderForMode(mode: AudioQualityMode): Array<{ quality: string; kbps: number }> {
  const pref = getEffectiveBitratePreference(mode);
  if (pref === '96kbps') {
    return [
      { quality: '96kbps', kbps: 96 },
      { quality: '160kbps', kbps: 160 },
      { quality: '48kbps', kbps: 48 },
    ];
  }
  if (pref === '160kbps') {
    return [
      { quality: '160kbps', kbps: 160 },
      { quality: '96kbps', kbps: 96 },
      { quality: '320kbps', kbps: 320 },
    ];
  }
  return [
    { quality: '320kbps', kbps: 320 },
    { quality: '160kbps', kbps: 160 },
    { quality: '96kbps', kbps: 96 },
  ];
}

async function fetchSaavnFullSongUrl(track: TrackObject, mode: AudioQualityMode): Promise<ResolvedStream | null> {
  const artist = track.artists[0]?.name?.split(/[,&/]/)[0]?.trim() || '';
  const cleanedTitle = cleanSearchTitle(track.name);
  const queries = [`${cleanedTitle} ${artist}`.trim(), cleanedTitle].filter(
    (q, idx, arr) => q.length > 0 && arr.indexOf(q) === idx
  );
  const wantedWords = significantWords(cleanedTitle);
  const order = bitrateOrderForMode(mode);

  for (const term of queries) {
    try {
      const res = await fetch(
        `https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(term)}&limit=5`
      );
      if (!res.ok) continue;
      const json = (await res.json()) as {
        success?: boolean;
        data?: {
          results?: Array<{
            name?: string;
            downloadUrl?: Array<{ quality?: string; url?: string }>;
          }>;
        };
      };
      const results = json.data?.results || [];
      if (results.length === 0) continue;

      let bestItem: (typeof results)[number] | null = null;
      let bestScore = -1;
      for (const item of results) {
        const candWords = new Set(significantWords((item.name || '').replace(/&quot;/g, '"')));
        const overlap = wantedWords.filter((w) => candWords.has(w)).length;
        const minNeeded = wantedWords.length > 0 ? Math.max(1, Math.ceil(wantedWords.length * 0.6)) : 0;
        if (overlap < minNeeded) continue;
        if (overlap > bestScore) {
          bestScore = overlap;
          bestItem = item;
        }
      }

      if (!bestItem?.downloadUrl) continue;
      for (const tier of order) {
        const match = bestItem.downloadUrl.find((d) => d.quality === tier.quality && d.url);
        if (match?.url) {
          return {
            url: match.url,
            codec: 'AAC (MP4)',
            bitrateKbps: tier.kbps,
            sampleRateHz: 44100,
            isLossless: false,
            isPreview: false,
            sourceLabel: `Full Audio · ${tier.kbps} kbps AAC`,
          };
        }
      }
    } catch {
      // try next query
    }
  }
  return null;
}

async function fetchItunesDirectFallback(track: TrackObject, mode: AudioQualityMode): Promise<ResolvedStream | null> {
  const fullStream = await fetchSaavnFullSongUrl(track, mode);
  if (fullStream) return fullStream;

  const artist = track.artists[0]?.name?.split(',')[0]?.trim() || '';
  const cleanedTitle = cleanSearchTitle(track.name);
  const queries = [
    `${track.name} ${artist}`.trim(),
    `${cleanedTitle} ${artist}`.trim(),
    cleanedTitle,
  ].filter((q, idx, arr) => q.length > 0 && arr.indexOf(q) === idx);

  for (const country of ['IN', 'US']) {
    for (const term of queries) {
      try {
        const res = await fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&country=${country}&media=music&entity=song&limit=1`
        );
        if (!res.ok) continue;
        const data = (await res.json()) as { results?: Array<{ previewUrl?: string }> };
        const previewUrl = data.results?.[0]?.previewUrl;
        if (!previewUrl) continue;

        let resolvedUrl = previewUrl;
        try {
          const audioRes = await fetch(previewUrl);
          if (audioRes.ok) {
            const buf = await audioRes.arrayBuffer();
            resolvedUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/mp4' }));
          }
        } catch {
          // fallback to direct CDN URL
        }
        return {
          url: resolvedUrl,
          codec: 'AAC Preview',
          bitrateKbps: 256,
          sampleRateHz: 44100,
          isLossless: false,
          isPreview: true,
          sourceLabel: 'iTunes 30s Preview (256k)',
        };
      } catch {
        // try next query
      }
    }
  }
  return null;
}

function isAndroidWebViewOrMobile(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /android/i.test(navigator.userAgent);
}

/**
 * Singleton Audio Engine outside React.
 * Supports Bit-Perfect bypass, Optional Web Audio Spatial DSP, Adaptive Bitrate,
 * Lossless local FLAC/WAV/ALAC playback, and gapless next-track pre-buffering.
 */
class LocalAudioEngine {
  private audioEl: HTMLAudioElement;
  private preloadEl: HTMLAudioElement;
  private audioCtx: AudioContext | null = null;
  private dsp: SpatialAudioDSP | null = null;
  private gainNode: GainNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private useNativePipeline = isAndroidWebViewOrMobile();
  private blobUrlCache = new Map<string, string>();
  private fallbackCache = new Map<string, ResolvedStream>();
  private fallbackPromises = new Map<string, Promise<ResolvedStream | null>>();
  private fallbackAttempted = new Set<string>();
  private stallTimer: number | null = null;
  private currentTrack: TrackObject | null = null;
  private currentTrackId: string | null = null;
  private callbacks: EngineCallbacks | null = null;
  private streamInfoListener: ((info: StreamQualityInfo) => void) | null = null;
  private volume = 0.75;
  private muted = false;
  private qualityMode: AudioQualityMode = 'auto';
  private dspSettings: AudioDSPSettings = {
    preset: 'original',
    ...SOUND_PRESETS.original,
    eqBands: [...SOUND_PRESETS.original.eqBands],
  };
  private streamInfo: StreamQualityInfo = {
    codec: 'PCM WAV',
    bitrateKbps: 1411,
    sampleRateHz: 44100,
    isLossless: true,
    isPreview: false,
    sourceLabel: 'Ready',
    dspMode: isAndroidWebViewOrMobile() ? 'native-hardware' : 'bit-perfect',
  };

  constructor() {
    this.audioEl = new Audio();
    this.audioEl.preload = 'auto';
    if (!this.useNativePipeline) {
      this.audioEl.crossOrigin = 'anonymous';
    }
    this.audioEl.volume = this.muted ? 0 : this.volume;

    this.preloadEl = new Audio();
    this.preloadEl.preload = 'metadata';

    this.audioEl.addEventListener('timeupdate', () => {
      if (!this.callbacks) return;
      const pos = Math.floor(this.audioEl.currentTime * 1000);
      const dur = Number.isFinite(this.audioEl.duration) ? Math.floor(this.audioEl.duration * 1000) : 0;
      if (pos > 0) this.clearStallTimer();
      this.callbacks.onTimeUpdate(pos, dur);
    });

    this.audioEl.addEventListener('playing', () => {
      this.clearStallTimer();
      this.callbacks?.onPlayStateChange(true);
    });

    this.audioEl.addEventListener('ended', () => {
      this.clearStallTimer();
      this.callbacks?.onEnded();
    });

    this.audioEl.addEventListener('play', () => {
      this.callbacks?.onPlayStateChange(true);
    });

    this.audioEl.addEventListener('pause', () => {
      this.callbacks?.onPlayStateChange(false);
    });

    this.audioEl.addEventListener('error', () => {
      this.clearStallTimer();
      const active = this.currentTrack;
      if (active && !this.fallbackAttempted.has(active.id)) {
        void this.playFallback(active);
      }
    });
  }

  private clearStallTimer(): void {
    if (this.stallTimer !== null) {
      window.clearTimeout(this.stallTimer);
      this.stallTimer = null;
    }
  }

  private currentDspMode(): StreamQualityInfo['dspMode'] {
    if (this.useNativePipeline) return 'native-hardware';
    return this.dspSettings.enabled ? 'web-audio-dsp' : 'bit-perfect';
  }

  private publishStreamInfo(partial: Omit<StreamQualityInfo, 'dspMode'>): void {
    this.streamInfo = {
      ...partial,
      dspMode: this.currentDspMode(),
    };
    this.streamInfoListener?.(this.streamInfo);
  }

  private ensureWebAudioGraph() {
    if (this.useNativePipeline) return;

    try {
      if (this.audioCtx) {
        if (this.audioCtx.state === 'suspended') {
          void this.audioCtx.resume();
        }
        return;
      }

      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new Ctx({ latencyHint: 'playback' });
      const source = this.audioCtx.createMediaElementSource(this.audioEl);
      this.dsp = new SpatialAudioDSP(this.audioCtx);
      this.dsp.applySettings(this.dspSettings);
      this.gainNode = this.audioCtx.createGain();
      this.analyserNode = this.audioCtx.createAnalyser();
      this.analyserNode.fftSize = 64;

      this.gainNode.gain.value = this.muted ? 0 : this.volume;

      source.connect(this.dsp.input);
      this.dsp.output.connect(this.gainNode);
      this.gainNode.connect(this.analyserNode);
      this.analyserNode.connect(this.audioCtx.destination);
    } catch {
      this.useNativePipeline = true;
    }
  }

  public setDSPSettings(settings: AudioDSPSettings): void {
    this.dspSettings = settings;
    this.dsp?.applySettings(settings);
    this.streamInfo = { ...this.streamInfo, dspMode: this.currentDspMode() };
    this.streamInfoListener?.(this.streamInfo);
  }

  public setQualityMode(mode: AudioQualityMode): void {
    if (this.qualityMode !== mode) {
      this.qualityMode = mode;
      // Clear cached online fallback resolutions so next track or replay uses new tier
      for (const [key, entry] of this.fallbackCache.entries()) {
        if (entry.url.startsWith('blob:')) URL.revokeObjectURL(entry.url);
        this.fallbackCache.delete(key);
      }
      if (this.currentTrack && this.currentTrack.source !== 'demo' && this.currentTrack.source !== 'local-lossless') {
        this.fallbackAttempted.delete(this.currentTrack.id);
        void this.loadAndPlay(this.currentTrack);
      }
    }
  }

  public getStreamInfo(): StreamQualityInfo {
    return this.streamInfo;
  }

  public setStreamInfoListener(listener: (info: StreamQualityInfo) => void): void {
    this.streamInfoListener = listener;
    listener(this.streamInfo);
  }

  public setCallbacks(cb: EngineCallbacks) {
    this.callbacks = cb;
  }

  private trimCacheIfNeeded(): void {
    if (this.blobUrlCache.size > 24) {
      const oldestKey = this.blobUrlCache.keys().next().value;
      if (oldestKey) {
        const url = this.blobUrlCache.get(oldestKey);
        if (url?.startsWith('blob:')) URL.revokeObjectURL(url);
        this.blobUrlCache.delete(oldestKey);
      }
    }
    if (this.fallbackCache.size > 40) {
      const oldestKey = this.fallbackCache.keys().next().value;
      if (oldestKey) {
        const item = this.fallbackCache.get(oldestKey);
        if (item?.url.startsWith('blob:')) URL.revokeObjectURL(item.url);
        this.fallbackCache.delete(oldestKey);
      }
    }
  }

  private getOrFetchFallback(track: TrackObject): Promise<ResolvedStream | null> {
    const cacheKey = `${track.id}:${this.qualityMode}`;
    const cached = this.fallbackCache.get(cacheKey);
    if (cached) return Promise.resolve(cached);
    const inflight = this.fallbackPromises.get(cacheKey);
    if (inflight) return inflight;
    const p = fetchItunesDirectFallback(track, this.qualityMode).then((resolved) => {
      if (resolved) {
        this.fallbackCache.set(cacheKey, resolved);
        this.trimCacheIfNeeded();
      }
      this.fallbackPromises.delete(cacheKey);
      return resolved;
    });
    this.fallbackPromises.set(cacheKey, p);
    return p;
  }

  public warmNextTrack(track: TrackObject | undefined): void {
    if (!track || track.source === 'demo' || track.source === 'local-lossless') return;
    void this.getOrFetchFallback(track).then((resolved) => {
      if (resolved && !resolved.url.startsWith('blob:')) {
        this.preloadEl.src = resolved.url;
      }
    });
  }

  private async playFallback(track: TrackObject): Promise<void> {
    if (this.fallbackAttempted.has(track.id)) return;
    this.fallbackAttempted.add(track.id);
    this.clearStallTimer();

    let resolved: ResolvedStream | undefined = this.fallbackCache.get(`${track.id}:${this.qualityMode}`);
    if (!resolved && track.source !== 'demo' && track.source !== 'local-lossless') {
      resolved = (await this.getOrFetchFallback(track)) || undefined;
    }
    if (!resolved) {
      let wavUrl = this.blobUrlCache.get(track.id);
      if (!wavUrl) {
        wavUrl = await renderTrackWavUrl(track);
        this.blobUrlCache.set(track.id, wavUrl);
        this.trimCacheIfNeeded();
      }
      resolved = {
        url: wavUrl,
        codec: 'PCM WAV',
        bitrateKbps: 1411,
        sampleRateHz: 44100,
        isLossless: true,
        isPreview: false,
        sourceLabel: '44.1 kHz PCM WAV',
      };
    }

    if (this.currentTrackId !== track.id) return;
    this.ensureWebAudioGraph();
    this.publishStreamInfo(resolved);
    this.audioEl.src = resolved.url;
    this.audioEl.currentTime = 0;
    try {
      await this.audioEl.play();
    } catch {
      this.callbacks?.onPlayStateChange(false);
    }
  }

  public async loadAndPlay(track: TrackObject): Promise<void> {
    this.ensureWebAudioGraph();
    this.currentTrack = track;
    this.clearStallTimer();

    if (track.source === 'local-lossless' && track.previewUrl) {
      this.currentTrackId = track.id;
      this.fallbackAttempted.add(track.id);
      const label = track.codecLabel || 'Lossless Audio';
      this.publishStreamInfo({
        codec: label,
        bitrateKbps: null,
        sampleRateHz: 44100,
        isLossless: true,
        isPreview: false,
        sourceLabel: `${label} (Direct)`,
      });
      if (this.audioEl.src !== track.previewUrl) {
        this.audioEl.src = track.previewUrl;
        this.audioEl.currentTime = 0;
      }
      await this.audioEl.play().catch(() => this.callbacks?.onPlayStateChange(false));
      return;
    }

    const cacheKey = `${track.id}:${this.qualityMode}`;
    const cachedFallback = this.fallbackCache.get(cacheKey);
    let url = cachedFallback?.url;
    if (cachedFallback) {
      this.publishStreamInfo(cachedFallback);
    } else if (track.previewUrl) {
      const artist = track.artists[0]?.name?.split(',')[0]?.trim() || '';
      const qParam = `&quality=${encodeURIComponent(this.qualityMode)}`;
      const rawUrl = track.previewUrl.startsWith('/api/stream/')
        ? `${track.previewUrl}?title=${encodeURIComponent(track.name)}&artist=${encodeURIComponent(artist)}${qParam}`
        : track.previewUrl;
      url = apiUrl(rawUrl);
      const tier = getEffectiveBitratePreference(this.qualityMode);
      const kbps = Number.parseInt(tier, 10) || 320;
      this.publishStreamInfo({
        codec: 'AAC / Stream',
        bitrateKbps: kbps,
        sampleRateHz: 44100,
        isLossless: false,
        isPreview: false,
        sourceLabel: `Streaming · ${kbps} kbps`,
      });
    }

    if (!url) {
      url = this.blobUrlCache.get(track.id);
      if (!url) {
        url = await renderTrackWavUrl(track);
        this.blobUrlCache.set(track.id, url);
        this.trimCacheIfNeeded();
      }
      this.publishStreamInfo({
        codec: 'PCM WAV',
        bitrateKbps: 1411,
        sampleRateHz: 44100,
        isLossless: true,
        isPreview: false,
        sourceLabel: '44.1 kHz Lossless WAV',
      });
    }

    if (this.currentTrackId !== track.id || this.audioEl.src !== url) {
      this.currentTrackId = track.id;
      this.fallbackAttempted.delete(track.id);
      this.audioEl.src = url;
      this.audioEl.currentTime = 0;
    }

    if (!cachedFallback && track.source !== 'demo') {
      void this.getOrFetchFallback(track);
      this.stallTimer = window.setTimeout(() => {
        if (this.currentTrackId === track.id && this.audioEl.readyState < 2 && !this.fallbackAttempted.has(track.id)) {
          void this.playFallback(track);
        }
      }, 1500);
    }

    try {
      await this.audioEl.play();
    } catch {
      await this.playFallback(track);
    }
  }

  public async resume(): Promise<void> {
    this.ensureWebAudioGraph();
    if (this.audioEl.src) {
      try {
        await this.audioEl.play();
      } catch {
        if (this.currentTrack) {
          await this.playFallback(this.currentTrack);
        }
      }
    }
  }

  public pause(): void {
    this.clearStallTimer();
    this.audioEl.pause();
  }

  public seek(positionMs: number): void {
    if (!this.audioEl.src) return;
    this.audioEl.currentTime = Math.max(0, positionMs / 1000);
  }

  public setVolume(vol0to1: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, vol0to1));
    this.muted = muted;
    if (this.gainNode && this.audioCtx) {
      this.gainNode.gain.setTargetAtTime(muted ? 0 : this.volume, this.audioCtx.currentTime, 0.02);
    } else {
      this.audioEl.volume = muted ? 0 : this.volume;
    }
  }

  public getFrequencyData(out: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyserNode) return false;
    this.analyserNode.getByteFrequencyData(out);
    return true;
  }
}

export const localAudioEngine = new LocalAudioEngine();
