import { albumById as demoAlbumMap, artistById as demoArtistMap, trackById as demoTrackMap } from '../data/demoCatalog';
import { AlbumObject, ArtistObject, LyricsLine, PlaylistObject, TrackObject } from '../types/spotify';
import { apiUrl } from './apiBase';

const ENTITY_CACHE_KEY = 'spotify-re-live-entities-v2';

// Runtime entity registry combining demo catalog + FastAPI live tracks/albums/artists/playlists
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
    parsed.tracks?.forEach((t) => liveTracks.set(t.id, t));
    parsed.albums?.forEach((a) => liveAlbums.set(a.id, a));
    parsed.artists?.forEach((a) => liveArtists.set(a.id, a));
    parsed.playlists?.forEach((p) => livePlaylists.set(p.id, p));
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
  if (!id) return undefined;
  return demoTrackMap[id] || liveTracks.get(id);
}

export function getAnyAlbum(id: string | null | undefined): AlbumObject | undefined {
  if (!id) return undefined;
  return demoAlbumMap[id] || liveAlbums.get(id);
}

export function getAnyArtist(id: string | null | undefined): ArtistObject | undefined {
  if (!id) return undefined;
  return demoArtistMap[id] || liveArtists.get(id);
}

export function getAnyPlaylist(id: string | null | undefined): PlaylistObject | undefined {
  if (!id) return undefined;
  return livePlaylists.get(id);
}

export function getAllKnownTracks(): TrackObject[] {
  return [...Array.from(liveTracks.values()), ...Object.values(demoTrackMap)];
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
      accentColor: '#10b981',
      previewUrl: blobUrl,
      genre: codecMap[ext] || `${ext} Local`,
      source: 'local-lossless',
      codecLabel: codecMap[ext] || `${ext} Local`,
      synth: { bpm: 120, rootMidi: 60, chords: [[60, 64, 67]], style: 'ambient' },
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
  if (albumId.startsWith('alb-')) {
    const demo = demoAlbumMap[albumId];
    if (!demo) return null;
    return {
      album: demo,
      tracks: demo.trackIds.map((id) => demoTrackMap[id]).filter(Boolean),
    };
  }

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
  if (artistId.startsWith('art-')) {
    const demo = demoArtistMap[artistId];
    if (!demo) return null;
    return {
      artist: demo,
      tracks: Object.values(demoTrackMap).filter((t) => t.artists.some((a) => a.id === artistId)),
      albums: Object.values(demoAlbumMap).filter((a) => a.artists.some((x) => x.id === artistId)),
    };
  }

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
  // Only background-prefetch when running against local dev server so cloud Render isn't rate-limited by yt-dlp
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
