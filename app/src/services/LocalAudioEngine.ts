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
  onPlaybackError?: (message: string) => void;
};

function asciiFold(raw: string): string {
  return (raw || '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#039;|&apos;/g, "'")
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');
}

const INLINE_VIDEO_NOISE_RE =
  /\b(?:full\s+video\s+songs?|video\s+songs?|full\s+audio\s+songs?|audio\s+songs?|lyrical\s+video|lyrical|full\s+song|4k|hd|teaser|promo)\b/gi;

function cleanSegmentTitle(seg: string): string {
  return seg
    .replace(/\s*[\(\[][^)\]]*(?:from|feat\.?|ft\.?|version|ost|soundtrack|special|remix|reprise|video|audio|lyrical|movie|extended)[^)\]]*[\)\]]/gi, ' ')
    .replace(/\s*[\(\[].*?[\)\]]/g, ' ')
    .replace(INLINE_VIDEO_NOISE_RE, ' ')
    .replace(/[-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTitleCandidates(raw: string): string[] {
  const folded = asciiFold(raw);
  const rawSegs = folded.split('|').map((s) => s.trim()).filter(Boolean);
  const cleaned = rawSegs.map(cleanSegmentTitle).filter(Boolean);
  if (cleaned.length === 0) return [];
  const ordered: string[] = [];
  if (rawSegs.length >= 2) {
    const firstLow = rawSegs[0].toLowerCase();
    const secondLow = rawSegs[1].toLowerCase();
    if (/(video songs|audio songs|jukebox|songs)/.test(firstLow) || /(video song|lyrical|full song)/.test(secondLow)) {
      ordered.push(cleaned[1]);
    }
  }
  for (const cand of cleaned.slice(0, 2)) {
    if (!ordered.includes(cand)) ordered.push(cand);
  }
  return ordered;
}

function cleanSearchTitle(raw: string): string {
  return extractTitleCandidates(raw)[0] || '';
}

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'for', 'from', 'with', 'feat', 'ft', 'song', 'songs',
  'video', 'audio', 'full', 'official', 'lyrical', 'movie', 'version', 'special',
]);

const KNOCKOFF_TAGS = [
  'karaoke', 'instrumental', 'piano', 'hypertechno', 'techno', 'nightcore',
  'sped up', 'speed up', 'slowed', 'reverb', '8d', 'lofi', 'lo-fi',
  'cover', 'ringtone', 'bgm', 'mashup', 'remix', 'unplugged', 'acoustic',
  'tribute', 'originally performed',
];

const GENERIC_CHANNELS = new Set([
  't series', 'tseries', 't series telugu', 'aditya music', 'aditya music telugu',
  'aditya movies', 'tips official', 'tips telugu', 'tips music', 'mango music',
  'sony music', 'sony music south', 'sony music india', 'sonymusicindiavevo',
  'zeemusic', 'zee music', 'zee music company', 'saregama', 'lahari', 'lahari music',
  'think music', 'think music india', 'yrf', 'geetha arts', 'silly monks',
  'vevo', 'various artists', 'unknown artist',
]);

const COMMON_SURNAMES = new Set(['singh', 'kumar', 'khan', 'sharma', 'rao', 'malik', 'devi', 'roy', 'das', 'reddy', 'nair', 'shinde']);

function significantWords(text: string, dropNoise = true): string[] {
  const tokens = asciiFold(text).toLowerCase().match(/[a-z0-9]+/g) || [];
  if (dropNoise) {
    const filtered = tokens.filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
    if (filtered.length > 0) return filtered;
  }
  const ge2 = tokens.filter((w) => w.length >= 2);
  return ge2.length > 0 ? ge2 : tokens;
}

function extractRequestedArtistGroups(track: TrackObject): Array<Set<string>> {
  const parts: string[] = [];
  for (const a of track.artists || []) {
    if (a?.name) parts.push(asciiFold(a.name));
  }
  const featRegex = /[\(\[](?:feat\.?|ft\.?|with)\s+([^)\]]+)[\)\]]/gi;
  let m: RegExpExecArray | null;
  const foldedTitle = asciiFold(track.name);
  while ((m = featRegex.exec(foldedTitle)) !== null) {
    if (m[1]) parts.push(m[1]);
  }
  const groups: Array<Set<string>> = [];
  for (const block of parts) {
    for (const chunk of block.split(/[,&/]|\b(?:feat\.?|ft\.?|vs\.?)\b/i)) {
      const clean = chunk
        .replace(/\s*-\s*topic\b|\bvevo\b/gi, '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!clean || GENERIC_CHANNELS.has(clean)) continue;
      const toks = new Set(clean.split(' ').filter((w) => w.length >= 2));
      if (toks.size > 0) groups.push(toks);
    }
  }
  return groups;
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
  if (mode === 'high' || mode === 'lossless' || mode === 'very-high') return '320kbps';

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
  // Exact saavn- IDs resolve directly by ID; skip fuzzy text search
  if (track.id.startsWith('saavn-')) {
    try {
      const res = await fetch(`https://saavn.sumit.co/api/songs/${encodeURIComponent(track.id.slice(6))}`);
      if (res.ok) {
        const json = (await res.json()) as {
          data?: Array<{ downloadUrl?: Array<{ quality?: string; url?: string }> }>;
        };
        const downloads = json.data?.[0]?.downloadUrl || [];
        for (const tier of bitrateOrderForMode(mode)) {
          const match = downloads.find((d) => d.quality === tier.quality && d.url);
          if (match?.url) {
            return {
              url: match.url.replace(/^http:\/\//i, 'https://'),
              codec: 'AAC (MP4)',
              bitrateKbps: tier.kbps,
              sampleRateHz: 44100,
              isLossless: false,
              isPreview: false,
              sourceLabel: `Full Audio · ${tier.kbps} kbps AAC`,
            };
          }
        }
      }
    } catch {
      // fall through to strict metadata search
    }
  }

  const artist = track.artists[0]?.name?.split(/[,&/]/)[0]?.trim() || '';
  const titleCandidates = extractTitleCandidates(track.name);
  if (titleCandidates.length === 0) return null;
  const searchQueries: string[] = [];
  for (const candTitle of titleCandidates) {
    for (const q of [`${candTitle} ${artist}`.trim(), candTitle]) {
      if (q && !searchQueries.includes(q)) searchQueries.push(q);
    }
  }
  const reqArtistGroups = extractRequestedArtistGroups(track);
  const reqRawLow = asciiFold(track.name).toLowerCase();
  const order = bitrateOrderForMode(mode);

  for (const term of searchQueries) {
    try {
      const res = await fetch(
        `https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(term)}&limit=6`
      );
      if (!res.ok) continue;
      const json = (await res.json()) as {
        success?: boolean;
        data?: {
          results?: Array<{
            name?: string;
            language?: string;
            primaryArtists?: string;
            album?: { name?: string };
            artists?: { primary?: Array<{ name?: string }> };
            downloadUrl?: Array<{ quality?: string; url?: string }>;
          }>;
        };
      };
      const results = json.data?.results || [];
      if (results.length === 0) continue;

      let bestItem: (typeof results)[number] | null = null;
      let bestScore = -1;
      for (const item of results) {
        const candRaw = asciiFold(item.name || '').trim();
        if (!candRaw) continue;
        const candLang = (item.language || '').trim().toLowerCase();
        if (candLang === 'instrumental' && !/(instrumental|piano|karaoke|bgm)/i.test(reqRawLow)) continue;

        const candPrimaryNames = [
          ...(item.artists?.primary || []).map((a) => a.name || ''),
          item.primaryArtists || '',
        ].filter(Boolean);
        const candMetaLow = asciiFold(`${candRaw} ${item.album?.name || ''} ${candPrimaryNames.join(' ')}`).toLowerCase();
        if (KNOCKOFF_TAGS.some((tag) => candMetaLow.includes(tag) && !reqRawLow.includes(tag))) {
          continue;
        }

        const phoneticFold = (w: string) =>
          w.toLowerCase().replace(/(th|dh|bh|ph|kh|gh|jh)/g, (m) => (m === 'ph' ? 'f' : m[0])).replace(/([a-z])\1+/g, '$1');

        const candClean = cleanSearchTitle(candRaw);
        const candWords = new Set(significantWords(candClean, true));
        const candPhon = new Set(Array.from(candWords).map(phoneticFold));

        for (const cleanedTitle of titleCandidates) {
          const wantedWords = significantWords(cleanedTitle, true);
          let pipeAlbumOk = false;
          if (track.name.includes('|') && item.album?.name) {
            const albPhon = new Set(significantWords(item.album.name, true).map(phoneticFold));
            for (const seg of titleCandidates) {
              if (seg.toLowerCase() === cleanedTitle.toLowerCase()) continue;
              const segPhon = significantWords(seg, true).map(phoneticFold);
              const matchingSeg = segPhon.filter((w) => albPhon.has(w)).length;
              if (segPhon.length > 0 && matchingSeg >= Math.min(2, segPhon.length)) {
                pipeAlbumOk = true;
                break;
              }
            }
          }

          const reqPhon = new Set(wantedWords.map(phoneticFold));
          const overlap = Array.from(reqPhon).filter((w) => candPhon.has(w)).length;
          const phonSubsetConfirmed = pipeAlbumOk && candPhon.size > 0 && Array.from(candPhon).every((w) => reqPhon.has(w)) && Array.from(candPhon).some((w) => w.length >= 5);
          if (reqPhon.size === 0) {
            if (candClean.toLowerCase() !== cleanedTitle.toLowerCase()) continue;
          } else if (!phonSubsetConfirmed) {
            if (reqPhon.size === 1) {
              if (candPhon.size !== 1 || overlap !== 1) continue;
            } else if (reqPhon.size === 2) {
              const extra = Array.from(candPhon).filter((w) => !reqPhon.has(w)).length;
              if (overlap < 2 || extra > 1) continue;
            } else {
              const minNeeded = Math.max(2, Math.ceil(reqPhon.size * 0.75));
              const unionCount = new Set([...reqPhon, ...candPhon]).size;
              const jaccard = unionCount > 0 ? overlap / unionCount : 0;
              if (overlap < minNeeded || jaccard < 0.5) continue;
            }
          }

          const candArtistTokens = new Set<string>();
          for (const n of candPrimaryNames) {
            for (const w of significantWords(n, false)) candArtistTokens.add(w);
          }

          let artistBonus = 0;
          if (reqArtistGroups.length > 0 && candArtistTokens.size > 0) {
            let artistMatched = false;
            for (const grp of reqArtistGroups) {
              const common = Array.from(grp).filter((w) => candArtistTokens.has(w));
              if (common.length === 0) continue;
              if (grp.size === 1 && common.length === 1) {
                artistMatched = true;
                artistBonus += 6;
                break;
              }
              if (common.length === grp.size || common.some((w) => w.length >= 5 && !COMMON_SURNAMES.has(w))) {
                artistMatched = true;
                artistBonus += 4 + common.length;
                break;
              }
            }
            if (!artistMatched && pipeAlbumOk) {
              artistMatched = true;
              artistBonus += 3;
            }
            if (!artistMatched) continue;
          } else if ((reqPhon.size < 2 && !pipeAlbumOk) || (candPhon.size !== reqPhon.size && !pipeAlbumOk)) {
            continue;
          }

          const exactBonus = candPhon.size === reqPhon.size && overlap === reqPhon.size ? 6 : 0;
          const score = overlap * 3 + exactBonus + artistBonus;
          if (score > bestScore) {
            bestScore = score;
            bestItem = item;
          }
        }
      }

      if (!bestItem?.downloadUrl) continue;
      for (const tier of order) {
        const match = bestItem.downloadUrl.find((d) => d.quality === tier.quality && d.url);
        if (match?.url) {
          return {
            url: match.url.replace(/^http:\/\//i, 'https://'),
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
  private playRequestSeq = 0;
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
      const seq = this.playRequestSeq;
      if (active && this.audioEl.getAttribute('src') && !this.fallbackAttempted.has(active.id)) {
        void this.playFallback(active, seq);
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

  private clearActiveAudioSource(): void {
    this.audioEl.pause();
    this.audioEl.removeAttribute('src');
    this.audioEl.load();
  }

  private async playFallback(track: TrackObject, expectedSeq?: number): Promise<void> {
    const targetSeq = expectedSeq ?? this.playRequestSeq;
    if (targetSeq !== this.playRequestSeq || this.currentTrackId !== track.id) return;
    if (this.fallbackAttempted.has(track.id)) return;
    this.fallbackAttempted.add(track.id);
    this.clearStallTimer();

    let resolved: ResolvedStream | undefined = this.fallbackCache.get(`${track.id}:${this.qualityMode}`);
    if (!resolved && track.source !== 'local-lossless') {
      resolved = (await this.getOrFetchFallback(track)) || undefined;
    }
    if (targetSeq !== this.playRequestSeq || this.currentTrackId !== track.id) return;
    if (!resolved) {
      this.clearActiveAudioSource();
      this.callbacks?.onPlayStateChange(false);
      this.callbacks?.onPlaybackError?.(`Audio stream unavailable for "${track.name}"`);
      return;
    }

    this.ensureWebAudioGraph();
    this.publishStreamInfo(resolved);
    this.audioEl.src = resolved.url;
    this.audioEl.currentTime = 0;
    try {
      await this.audioEl.play();
    } catch (err) {
      if (targetSeq !== this.playRequestSeq || this.currentTrackId !== track.id) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      this.clearActiveAudioSource();
      this.callbacks?.onPlayStateChange(false);
      this.callbacks?.onPlaybackError?.(`Unable to play "${track.name}"`);
    }
  }

  public async loadAndPlay(track: TrackObject): Promise<void> {
    const seq = ++this.playRequestSeq;
    const isTrackSwitch = this.currentTrackId !== track.id;
    this.ensureWebAudioGraph();
    this.currentTrack = track;
    this.currentTrackId = track.id;
    this.clearStallTimer();

    if (isTrackSwitch) {
      this.fallbackAttempted.delete(track.id);
      this.clearActiveAudioSource();
    }

    if (track.source === 'local-lossless' && track.previewUrl) {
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
      await this.audioEl.play().catch((err) => {
        if (seq !== this.playRequestSeq || (err instanceof DOMException && err.name === 'AbortError')) return;
        this.callbacks?.onPlayStateChange(false);
      });
      return;
    }

    const cacheKey = `${track.id}:${this.qualityMode}`;
    const cachedFallback = this.fallbackCache.get(cacheKey);
    const isApiStream = Boolean(track.previewUrl && track.previewUrl.startsWith('/api/stream/'));
    let url = !isApiStream && cachedFallback && !cachedFallback.isPreview ? cachedFallback.url : undefined;
    if (url && cachedFallback) {
      this.publishStreamInfo(cachedFallback);
    } else if (track.previewUrl) {
      const artist = (track.artists || []).map((a) => a.name).filter(Boolean).slice(0, 4).join(', ');
      const sep = track.previewUrl.includes('?') ? '&' : '?';
      const qParam = `&quality=${encodeURIComponent(this.qualityMode)}`;
      url = isApiStream
        ? apiUrl(`${track.previewUrl}${sep}title=${encodeURIComponent(track.name)}&artist=${encodeURIComponent(artist)}${qParam}`)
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
      if (seq !== this.playRequestSeq || this.currentTrackId !== track.id) return;
      if (resolved) {
        url = resolved.url;
        this.publishStreamInfo(resolved);
      } else {
        this.clearActiveAudioSource();
        this.callbacks?.onPlayStateChange(false);
        this.callbacks?.onPlaybackError?.(`Audio stream unavailable for "${track.name}"`);
        return;
      }
    }

    if (seq !== this.playRequestSeq || this.currentTrackId !== track.id) return;
    if (isTrackSwitch || this.audioEl.src !== url) {
      this.audioEl.src = url;
      this.audioEl.currentTime = 0;
    }

    this.stallTimer = window.setTimeout(() => {
      if (seq === this.playRequestSeq && this.currentTrackId === track.id && this.audioEl.readyState < 2 && !this.fallbackAttempted.has(track.id)) {
        void this.playFallback(track, seq);
      }
    }, 9500);

    try {
      await this.audioEl.play();
    } catch (err) {
      if (seq !== this.playRequestSeq || this.currentTrackId !== track.id) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      await this.playFallback(track, seq);
    }
  }

  public async resume(): Promise<void> {
    const seq = ++this.playRequestSeq;
    this.ensureWebAudioGraph();
    if (this.audioEl.getAttribute('src')) {
      try {
        await this.audioEl.play();
      } catch (err) {
        if (seq !== this.playRequestSeq) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (this.currentTrack) {
          await this.playFallback(this.currentTrack, seq);
        }
      }
    } else if (this.currentTrack) {
      await this.loadAndPlay(this.currentTrack);
    }
  }

  public pause(): void {
    this.playRequestSeq += 1;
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
