import { apiUrl } from './apiBase';
import { AlbumObject, ArtistObject, LyricsLine, PlaylistObject, TrackObject } from '../types/spotify';

const ENTITY_CACHE_KEY = 'spotify-re-live-entities-v2';

function isLegacyDemoId(id: string | undefined): boolean {
  if (!id) return false;
  return /^(trk|alb|art)-\d+$/.test(id) || id === 'pl-todays-top-hits' || id === 'pl-midnight-synthwave' || id === 'pl-lofi-focus' || id === 'pl-club-pulse' || id === 'pl-discover-weekly' || id === 'pl-late-night-jazz';
}

// Runtime entity registry storing live tracks, albums, artists, playlists, and local files
const liveTracks = new Map<string, TrackObject>();
const liveAlbums = new Map<string, AlbumObject>();
const liveArtists = new Map<string, ArtistObject>();
const livePlaylists = new Map<string, PlaylistObject>();

function hydrateCachedEntities() {
  try {
    const raw = localStorage.getItem(ENTITY_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as {
      tracks?: TrackObject[];
      albums?: AlbumObject[];
      artists?: ArtistObject[];
      playlists?: PlaylistObject[];
    };
    parsed.tracks?.forEach((t) => {
      if (!isLegacyDemoId(t.id) && (t as { source?: string }).source !== 'demo') liveTracks.set(t.id, t);
    });
    parsed.albums?.forEach((a) => {
      if (!isLegacyDemoId(a.id) && (a as { source?: string }).source !== 'demo') liveAlbums.set(a.id, a);
    });
    parsed.artists?.forEach((a) => {
      if (!isLegacyDemoId(a.id) && (a as { source?: string }).source !== 'demo') liveArtists.set(a.id, a);
    });
    parsed.playlists?.forEach((p) => {
      if (!isLegacyDemoId(p.id)) livePlaylists.set(p.id, p);
    });
  } catch {
    // ignore storage errors
  }
}

hydrateCachedEntities();

function persistEntitySubset() {
  try {
    localStorage.setItem(
      ENTITY_CACHE_KEY,
      JSON.stringify({
        tracks: Array.from(liveTracks.values()).slice(-150),
        albums: Array.from(liveAlbums.values()).slice(-60),
        artists: Array.from(liveArtists.values()).slice(-60),
        playlists: Array.from(livePlaylists.values()).slice(-40),
      })
    );
  } catch {
    // ignore storage errors
  }
}

export function registerEntities(data: {
  tracks?: TrackObject[];
  albums?: AlbumObject[];
  artists?: ArtistObject[];
  playlists?: PlaylistObject[];
}) {
  data.tracks?.forEach((t) => liveTracks.set(t.id, t));
  data.albums?.forEach((a) => liveAlbums.set(a.id, a));
  data.artists?.forEach((a) => liveArtists.set(a.id, a));
  data.playlists?.forEach((p) => livePlaylists.set(p.id, p));
  persistEntitySubset();
}

export function getAnyTrack(id: string | null | undefined): TrackObject | undefined {
  if (!id || isLegacyDemoId(id)) return undefined;
  return liveTracks.get(id);
}

export function getAnyAlbum(id: string | null | undefined): AlbumObject | undefined {
  if (!id || isLegacyDemoId(id)) return undefined;
  return liveAlbums.get(id);
}

export function getAnyArtist(id: string | null | undefined): ArtistObject | undefined {
  if (!id || isLegacyDemoId(id)) return undefined;
  return liveArtists.get(id);
}

export function getAnyPlaylist(id: string | null | undefined): PlaylistObject | undefined {
  if (!id || isLegacyDemoId(id)) return undefined;
  return livePlaylists.get(id);
}

export function getAllKnownTracks(): TrackObject[] {
  return Array.from(liveTracks.values());
}

export function registerLosslessLocalFiles(files: FileList | File[]): TrackObject[] {
  const imported: TrackObject[] = [];
  for (const file of Array.from(files)) {
    const ext = file.name.split('.').pop()?.toUpperCase() || 'AUDIO';
    const codecMap: Record<string, string> = {
      FLAC: 'Lossless FLAC',
      WAV: 'Lossless PCM WAV',
      ALAC: 'Lossless ALAC',
      AIFF: 'Lossless AIFF',
      AIF: 'Lossless AIFF',
      M4A: 'Hi-Res M4A / ALAC',
      MP3: 'Local MP3',
    };
    const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const cleanName = file.name.replace(/\.[^/.]+$/, '');
    const blobUrl = URL.createObjectURL(file);
    const track: TrackObject = {
      id,
      name: cleanName,
      uri: `spotify:track:${id}`,
      albumId: 'alb-local-lossless',
      albumName: 'Local Lossless Files',
      artists: [{ id: 'art-local', name: 'Local Device Audio', uri: 'spotify:artist:art-local' }],
      duration_ms: 180000,
      explicit: false,
      track_number: imported.length + 1,
      playCount: 1,
      images: [],
      accentColor: '#8c6633',
      previewUrl: blobUrl,
      genre: codecMap[ext] || `${ext} Local`,
      source: 'local-lossless',
      codecLabel: codecMap[ext] || `${ext} Local`,
      lyrics: [],
    };
    liveTracks.set(id, track);
    imported.push(track);
  }
  return imported;
}

export interface LiveSearchResult {
  tracks: TrackObject[];
  albums: AlbumObject[];
  artists: ArtistObject[];
  playlists: PlaylistObject[];
}

const searchCache = new Map<string, LiveSearchResult>();

export async function searchLiveMusic(rawQuery: string): Promise<LiveSearchResult> {
  const key = rawQuery.trim().toLowerCase();
  if (!key) return { tracks: [], albums: [], artists: [], playlists: [] };
  if (searchCache.has(key)) return searchCache.get(key)!;

  const res = await fetch(apiUrl(`/api/search?q=${encodeURIComponent(rawQuery.trim())}`));
  if (!res.ok) {
    return { tracks: [], albums: [], artists: [], playlists: [] };
  }
  const data = (await res.json()) as LiveSearchResult;
  registerEntities(data);
  searchCache.set(key, data);
  return data;
}

export async function lookupAlbumDetail(albumId: string): Promise<{ album: AlbumObject; tracks: TrackObject[] } | null> {
  try {
    const res = await fetch(apiUrl(`/api/album/${encodeURIComponent(albumId)}`));
    if (!res.ok) return null;
    const data = (await res.json()) as { album: AlbumObject; tracks: TrackObject[] };
    registerEntities({ albums: [data.album], tracks: data.tracks });
    return data;
  } catch {
    return null;
  }
}

export async function lookupArtistDetail(
  artistId: string
): Promise<{ artist: ArtistObject; tracks: TrackObject[]; albums: AlbumObject[] } | null> {
  try {
    const res = await fetch(apiUrl(`/api/artist/${encodeURIComponent(artistId)}`));
    if (!res.ok) return null;
    const data = (await res.json()) as { artist: ArtistObject; tracks: TrackObject[]; albums: AlbumObject[] };
    registerEntities({ artists: [data.artist], tracks: data.tracks, albums: data.albums });
    return data;
  } catch {
    return null;
  }
}

export async function lookupPlaylistDetail(
  playlistId: string
): Promise<{ playlist: PlaylistObject; tracks: TrackObject[] } | null> {
  try {
    const res = await fetch(apiUrl(`/api/playlist/${encodeURIComponent(playlistId)}`));
    if (!res.ok) return null;
    const data = (await res.json()) as { playlist: PlaylistObject; tracks: TrackObject[] };
    registerEntities({ playlists: [data.playlist], tracks: data.tracks });
    return data;
  } catch {
    return null;
  }
}

export interface HomeLiveFeed {
  teluguLatest: TrackObject[];
  hindiLatest: TrackObject[];
  tamilLatest: TrackObject[];
  globalHits: TrackObject[];
  topArtists: ArtistObject[];
  featuredPlaylists: PlaylistObject[];
}

let homeFeedCache: HomeLiveFeed | null = null;
let homeFeedInFlight: Promise<HomeLiveFeed> | null = null;

export async function fetchHomeLiveFeeds(): Promise<HomeLiveFeed> {
  if (homeFeedCache) return homeFeedCache;
  if (homeFeedInFlight) return homeFeedInFlight;

  homeFeedInFlight = (async () => {
    const res = await fetch(apiUrl('/api/home'));
    if (!res.ok) {
      throw new Error('Failed to load home feeds');
    }
    const data = (await res.json()) as HomeLiveFeed;
    registerEntities({
      tracks: [...data.teluguLatest, ...data.hindiLatest, ...data.tamilLatest, ...data.globalHits],
      artists: data.topArtists,
      playlists: data.featuredPlaylists,
    });
    homeFeedCache = data;
    return data;
  })();

  try {
    return await homeFeedInFlight;
  } finally {
    homeFeedInFlight = null;
  }
}

const lyricsCache = new Map<string, LyricsLine[]>();

const prefetchedIds = new Set<string>();

export function prefetchStreams(videoIds: string[]): void {
  // Only background-prefetch on local Vite dev server so cloud Render isn't rate-limited or overloaded
  if (typeof window !== 'undefined' && window.location.port !== '5173') {
    return;
  }
  const toWarm = videoIds.filter((id) => id && !id.startsWith('trk-') && !prefetchedIds.has(id)).slice(0, 4);
  if (toWarm.length === 0) return;
  toWarm.forEach((id) => prefetchedIds.add(id));
  void fetch(apiUrl('/api/prefetch'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ videoIds: toWarm }),
  }).catch(() => {});
}

export async function fetchTrackLyrics(track: TrackObject): Promise<LyricsLine[]> {
  if (track.lyrics && track.lyrics.length > 0) return track.lyrics;
  if (lyricsCache.has(track.id)) return lyricsCache.get(track.id)!;

  try {
    const artist = track.artists[0]?.name.split(',')[0].trim() || '';
    const res = await fetch(
      apiUrl(`/api/lyrics/${encodeURIComponent(track.id)}?title=${encodeURIComponent(track.name)}&artist=${encodeURIComponent(artist)}`)
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { lines?: LyricsLine[] };
    const lines = data.lines || [];
    lyricsCache.set(track.id, lines);
    return lines;
  } catch {
    return [];
  }
}

export interface AITraceStep {
  agent: string;
  status: string;
  duration_ms: number;
  candidate_count: number;
  detail: string;
}

export interface AITrackCard extends TrackObject {
  source_agent?: string;
  reason?: string;
  played_label?: string;
}

export interface AIChatResponse {
  reply: string;
  tracks: AITrackCard[];
  grounding_ok: boolean;
  engine_mode: string;
  langsmith_enabled: boolean;
  langsmith_project: string;
  trace_steps: AITraceStep[];
}

export interface AIStatusResponse {
  prototype?: boolean;
  production?: boolean;
  framework: string;
  storage?: string;
  agents: string[];
  gemini_configured: boolean;
  langsmith_enabled: boolean;
  langsmith_project: string;
  user_history_count: number;
  vector_index_count: number;
}

function getAuthHeader(): Record<string, string> {
  try {
    const raw = localStorage.getItem('verve-auth-session-v1');
    const parsed = raw ? (JSON.parse(raw) as { token?: string }) : null;
    return parsed?.token ? { Authorization: `Bearer ${parsed.token}` } : {};
  } catch {
    return {};
  }
}

export function recordPlaybackHistoryEvent(
  track: TrackObject | undefined | null,
  msPlayed: number,
  skipped = false
): void {
  if (!track || !track.id || !track.name) return;
  const rawImg = track.images[0]?.url || '';
  void fetch(apiUrl('/api/ai/history/event'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
    body: JSON.stringify({
      trackId: track.id.slice(0, 120),
      title: track.name.slice(0, 480),
      artists: track.artists.map((a) => a.name).join(', ').slice(0, 480),
      album: (track.albumName || '').slice(0, 480),
      imageUrl: rawImg.startsWith('data:') ? '' : rawImg.slice(0, 2000),
      accentColor: (track.accentColor || '#8c6633').slice(0, 32),
      durationMs: Math.max(0, Math.round(track.duration_ms || 0)),
      msPlayed: Math.max(0, Math.round(msPlayed)),
      skipped,
      genre: (track.genre || '').slice(0, 100),
    }),
  }).catch(() => {});
}

export async function recallHistoryPrefix(query: string): Promise<AITrackCard[]> {
  try {
    const res = await fetch(apiUrl(`/api/ai/history/recall?q=${encodeURIComponent(query)}&limit=6`), {
      headers: getAuthHeader(),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { tracks?: AITrackCard[] };
    const tracks = data.tracks || [];
    if (tracks.length > 0) registerEntities({ tracks });
    return tracks;
  } catch {
    return [];
  }
}

export async function runAIChat(
  query: string,
  agentMode: 'auto' | 'history_only' | 'new_releases_only' | 'mixed' = 'auto',
  likedTracks: TrackObject[] = []
): Promise<AIChatResponse> {
  const res = await fetch(apiUrl('/api/ai/chat'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeader() },
    body: JSON.stringify({
      query,
      agentMode,
      likedTracks: likedTracks.slice(0, 20).map((t) => ({
        id: t.id,
        name: t.name,
        artists: t.artists,
        albumName: t.albumName,
        images: t.images,
        accentColor: t.accentColor,
        duration_ms: t.duration_ms,
        genre: t.genre,
      })),
    }),
  });
  if (!res.ok) {
    let detail = 'AI agent service unavailable';
    try {
      const errBody = (await res.json()) as { detail?: string };
      if (errBody?.detail) detail = errBody.detail;
    } catch {
      // ignore json parse error
    }
    throw new Error(detail);
  }
  const data = (await res.json()) as AIChatResponse;
  if (data.tracks && data.tracks.length > 0) {
    registerEntities({ tracks: data.tracks });
  }
  return data;
}

export async function fetchAIStatus(): Promise<AIStatusResponse | null> {
  try {
    const res = await fetch(apiUrl('/api/ai/status'), { headers: getAuthHeader() });
    if (!res.ok) return null;
    return (await res.json()) as AIStatusResponse;
  } catch {
    return null;
  }
}
