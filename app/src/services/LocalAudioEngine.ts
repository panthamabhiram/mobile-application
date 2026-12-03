import { TrackObject } from '../types/spotify';
import { apiUrl } from './apiBase';
import {
  AudioDSPSettings,
  AudioQualityMode,
  SOUND_PRESETS,
  SpatialAudioDSP,
  StreamQualityInfo,
} from './SpatialAudioDSP';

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

async function fetchFullSongFallback(track: TrackObject, mode: AudioQualityMode): Promise<ResolvedStream | null> {
  // Always resolve full-length songs (JioSaavn full AAC/MP4); never cap playback with 30s previews.
  return fetchSaavnFullSongUrl(track, mode);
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
    codec: 'Clear HD',
    bitrateKbps: null,
    sampleRateHz: 44100,
    isLossless: false,
    isPreview: false,
    sourceLabel: 'Live Stream Ready',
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
      if (this.currentTrack && this.currentTrack.source !== 'local-lossless') {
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
    const p = fetchFullSongFallback(track, this.qualityMode).then((resolved) => {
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
    if (!track || track.source === 'local-lossless') return;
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
    if (!resolved && track.source !== 'local-lossless') {
      resolved = (await this.getOrFetchFallback(track)) || undefined;
    }
    if (!resolved) {
      this.callbacks?.onPlayStateChange(false);
      return;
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
    const isApiStream = Boolean(track.previewUrl && track.previewUrl.startsWith('/api/stream/'));
    let url = !isApiStream && cachedFallback && !cachedFallback.isPreview ? cachedFallback.url : undefined;
    if (url && cachedFallback) {
      this.publishStreamInfo(cachedFallback);
    } else if (track.previewUrl) {
      const artist = track.artists[0]?.name?.split(',')[0]?.trim() || '';
      const qParam = `&quality=${encodeURIComponent(this.qualityMode)}`;
      url = isApiStream
        ? apiUrl(`${track.previewUrl}?title=${encodeURIComponent(track.name)}&artist=${encodeURIComponent(artist)}${qParam}`)
        : apiUrl(track.previewUrl);
      const tier = getEffectiveBitratePreference(this.qualityMode);
      const kbps = Number.parseInt(tier, 10) || 320;
      this.publishStreamInfo({
        codec: 'Clear HD',
        bitrateKbps: kbps,
        sampleRateHz: 44100,
        isLossless: false,
        isPreview: false,
        sourceLabel: 'Full-Length Audio Stream',
      });
    }

    if (!url) {
      const resolved = await this.getOrFetchFallback(track);
      if (resolved) {
        url = resolved.url;
        this.publishStreamInfo(resolved);
      } else {
        this.callbacks?.onPlayStateChange(false);
        return;
      }
    }

    if (this.currentTrackId !== track.id || this.audioEl.src !== url) {
      this.currentTrackId = track.id;
      this.fallbackAttempted.delete(track.id);
      this.audioEl.src = url;
      this.audioEl.currentTime = 0;
    }

    this.stallTimer = window.setTimeout(() => {
      if (this.currentTrackId === track.id && this.audioEl.readyState < 2 && !this.fallbackAttempted.has(track.id)) {
        void this.playFallback(track);
      }
    }, 9500);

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
