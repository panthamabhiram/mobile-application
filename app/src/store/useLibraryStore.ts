import { create } from 'zustand';
import { DEMO_PLAYLISTS } from '../data/demoCatalog';
import { apiUrl } from '../services/apiBase';
import { getAnyAlbum, getAnyArtist, getAnyTrack, registerEntities } from '../services/MusicApiService';
import { AlbumObject, ArtistObject, PlaylistObject, TrackObject } from '../types/spotify';
import { makeCoverSvg } from '../utils/artwork';
import { useAuthStore } from './useAuthStore';

function authHeaders(withJson = false): Record<string, string> {
  const token = useAuthStore.getState().token;
  const h: Record<string, string> = {};
  if (withJson) h['Content-Type'] = 'application/json';
  if (token) h['Authorization'] = `Bearer ${token}`;
  return h;
}

const STORAGE_KEY = 'spotify-re-library-v2';

interface PersistedLibrary {
  likedTrackIds: string[];
  savedAlbumIds: string[];
  followedArtistIds: string[];
  savedPlaylistIds: string[];
  playlists: PlaylistObject[];
  recentSearches: string[];
}

function loadInitial(): PersistedLibrary {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw) as PersistedLibrary;
    }
  } catch {
    // ignore storage parse error
  }
  return {
    likedTrackIds: ['trk-1', 'trk-4', 'trk-7', 'trk-10'],
    savedAlbumIds: ['alb-after-midnight', 'alb-glass-tides'],
    followedArtistIds: ['art-neon-pulse', 'art-clara-vell'],
    savedPlaylistIds: ['pl-todays-top-hits', 'pl-midnight-synthwave', 'pl-lofi-focus', 'pl-discover-weekly'],
    playlists: DEMO_PLAYLISTS,
    recentSearches: ['telugu latest songs', 'Anirudh Ravichander', 'Arijit Singh'],
  };
}

function saveState(data: PersistedLibrary) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore quota error
  }
}

interface LibraryState extends PersistedLibrary {
  hydrateFromBackend: () => Promise<void>;
  toggleLikeTrack: (trackId: string) => boolean;
  toggleSaveAlbum: (albumId: string) => boolean;
  toggleFollowArtist: (artistId: string) => boolean;
  toggleSavePlaylist: (playlistId: string) => boolean;
  createPlaylist: (name?: string, description?: string) => PlaylistObject;
  updatePlaylist: (playlistId: string, patch: { name: string; description: string }) => void;
  deletePlaylist: (playlistId: string) => void;
  addTrackToPlaylist: (playlistId: string, trackId: string) => void;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  addRecentSearch: (q: string) => void;
  clearRecentSearches: () => void;
  resetDemoLibrary: () => void;
}

export const useLibraryStore = create<LibraryState>((set, get) => {
  const initial = loadInitial();

  const persist = () => {
    const s = get();
    saveState({
      likedTrackIds: s.likedTrackIds,
      savedAlbumIds: s.savedAlbumIds,
      followedArtistIds: s.followedArtistIds,
      savedPlaylistIds: s.savedPlaylistIds,
      playlists: s.playlists,
      recentSearches: s.recentSearches,
    });
  };

  const hydrateFromBackend = async () => {
    try {
      const res = await fetch(apiUrl('/api/library'), { headers: authHeaders() });
      if (!res.ok) return;
      const data = (await res.json()) as {
        likedTrackIds: string[];
        savedAlbumIds: string[];
        followedArtistIds: string[];
        recentSearches: string[];
        userPlaylists: PlaylistObject[];
        hydratedTracks: TrackObject[];
        hydratedAlbums: AlbumObject[];
        hydratedArtists: ArtistObject[];
      };

      registerEntities({
        tracks: data.hydratedTracks,
        albums: data.hydratedAlbums,
        artists: data.hydratedArtists,
      });

      set((s) => {
        const mergedPlaylists = [
          ...data.userPlaylists,
          ...s.playlists.filter((p) => !p.isUserCreated && !data.userPlaylists.some((u) => u.id === p.id)),
        ];
        const mergedLikes = Array.from(new Set([...data.likedTrackIds, ...s.likedTrackIds]));
        const mergedAlbums = Array.from(new Set([...data.savedAlbumIds, ...s.savedAlbumIds]));
        const mergedArtists = Array.from(new Set([...data.followedArtistIds, ...s.followedArtistIds]));
        const mergedRecents = data.recentSearches.length > 0 ? data.recentSearches : s.recentSearches;
        return {
          playlists: mergedPlaylists,
          likedTrackIds: mergedLikes,
          savedAlbumIds: mergedAlbums,
          followedArtistIds: mergedArtists,
          recentSearches: mergedRecents,
        };
      });
      persist();
    } catch {
      // Backend optional fallback
    }
  };

  // Kick off background hydration from FastAPI SQLite
  void hydrateFromBackend();

  return {
    ...initial,
    hydrateFromBackend,

    toggleLikeTrack: (trackId) => {
      const exists = get().likedTrackIds.includes(trackId);
      set((s) => ({
        likedTrackIds: exists ? s.likedTrackIds.filter((id) => id !== trackId) : [trackId, ...s.likedTrackIds],
      }));
      persist();
      const payload = getAnyTrack(trackId);
      void fetch(apiUrl(`/api/library/likes/${encodeURIComponent(trackId)}`), {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ payload }),
      }).catch(() => {});
      return !exists;
    },

    toggleSaveAlbum: (albumId) => {
      const exists = get().savedAlbumIds.includes(albumId);
      set((s) => ({
        savedAlbumIds: exists ? s.savedAlbumIds.filter((id) => id !== albumId) : [albumId, ...s.savedAlbumIds],
      }));
      persist();
      const payload = getAnyAlbum(albumId);
      void fetch(apiUrl(`/api/library/albums/${encodeURIComponent(albumId)}`), {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ payload }),
      }).catch(() => {});
      return !exists;
    },

    toggleFollowArtist: (artistId) => {
      const exists = get().followedArtistIds.includes(artistId);
      set((s) => ({
        followedArtistIds: exists ? s.followedArtistIds.filter((id) => id !== artistId) : [artistId, ...s.followedArtistIds],
      }));
      persist();
      const payload = getAnyArtist(artistId);
      void fetch(apiUrl(`/api/library/artists/${encodeURIComponent(artistId)}`), {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ payload }),
      }).catch(() => {});
      return !exists;
    },

    toggleSavePlaylist: (playlistId) => {
      const exists = get().savedPlaylistIds.includes(playlistId);
      set((s) => ({
        savedPlaylistIds: exists
          ? s.savedPlaylistIds.filter((id) => id !== playlistId)
          : [playlistId, ...s.savedPlaylistIds],
      }));
      persist();
      return !exists;
    },

    createPlaylist: (name, description) => {
      const count = get().playlists.filter((p) => p.isUserCreated).length + 1;
      const plName = name?.trim() || `My Playlist #${count}`;
      const id = `pl-user-${Date.now()}`;
      const desc = description?.trim() || 'Custom playlist saved in FastAPI SQLite.';
      const imgUrl = makeCoverSvg(plName, 'You', '#1e3264', '#121212', '#1ed760', 'wave');

      const newPlaylist: PlaylistObject = {
        id,
        name: plName,
        uri: `spotify:playlist:${id}`,
        description: desc,
        owner: { id: 'demo-user', display_name: 'You' },
        public: true,
        collaborative: false,
        followers: 1,
        accentColor: '#2e77d0',
        images: [{ url: imgUrl, width: 300, height: 300 }],
        trackIds: [],
        isUserCreated: true,
      };

      set((s) => ({
        playlists: [newPlaylist, ...s.playlists],
        savedPlaylistIds: [id, ...s.savedPlaylistIds],
      }));
      persist();

      void fetch(apiUrl('/api/playlists'), {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          name: plName,
          description: desc,
          accentColor: '#2e77d0',
          imageUrl: imgUrl,
        }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((serverPl: PlaylistObject | null) => {
          if (serverPl && serverPl.id) {
            set((s) => ({
              playlists: s.playlists.map((p) => (p.id === id ? serverPl : p)),
              savedPlaylistIds: s.savedPlaylistIds.map((pid) => (pid === id ? serverPl.id : pid)),
            }));
            persist();
          }
        })
        .catch(() => {});

      return newPlaylist;
    },

    updatePlaylist: (playlistId, patch) => {
      set((s) => ({
        playlists: s.playlists.map((p) =>
          p.id === playlistId
            ? {
                ...p,
                name: patch.name.trim() || p.name,
                description: patch.description,
              }
            : p
        ),
      }));
      persist();
      void fetch(apiUrl(`/api/playlists/${encodeURIComponent(playlistId)}`), {
        method: 'PUT',
        headers: authHeaders(true),
        body: JSON.stringify({ name: patch.name, description: patch.description }),
      }).catch(() => {});
    },

    deletePlaylist: (playlistId) => {
      set((s) => ({
        playlists: s.playlists.filter((p) => p.id !== playlistId),
        savedPlaylistIds: s.savedPlaylistIds.filter((id) => id !== playlistId),
      }));
      persist();
      void fetch(apiUrl(`/api/playlists/${encodeURIComponent(playlistId)}`), {
        method: 'DELETE',
        headers: authHeaders(),
      }).catch(() => {});
    },

    addTrackToPlaylist: (playlistId, trackId) => {
      set((s) => ({
        playlists: s.playlists.map((p) =>
          p.id === playlistId && !p.trackIds.includes(trackId)
            ? { ...p, trackIds: [...p.trackIds, trackId] }
            : p
        ),
      }));
      persist();
      const payload = getAnyTrack(trackId);
      void fetch(apiUrl(`/api/playlists/${encodeURIComponent(playlistId)}/tracks`), {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ trackId, payload }),
      }).catch(() => {});
    },

    removeTrackFromPlaylist: (playlistId, trackId) => {
      set((s) => ({
        playlists: s.playlists.map((p) =>
          p.id === playlistId
            ? { ...p, trackIds: p.trackIds.filter((id) => id !== trackId) }
            : p
        ),
      }));
      persist();
      void fetch(apiUrl(`/api/playlists/${encodeURIComponent(playlistId)}/tracks/${encodeURIComponent(trackId)}`), {
        method: 'DELETE',
        headers: authHeaders(),
      }).catch(() => {});
    },

    addRecentSearch: (q) => {
      const clean = q.trim();
      if (!clean) return;
      set((s) => ({
        recentSearches: [clean, ...s.recentSearches.filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, 8),
      }));
      persist();
      void fetch(apiUrl('/api/library/recent-searches'), {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ query: clean }),
      }).catch(() => {});
    },

    clearRecentSearches: () => {
      set({ recentSearches: [] });
      persist();
      void fetch(apiUrl('/api/library/recent-searches'), {
        method: 'DELETE',
        headers: authHeaders(),
      }).catch(() => {});
    },

    resetDemoLibrary: () => {
      localStorage.removeItem(STORAGE_KEY);
      const fresh = loadInitial();
      set(fresh);
    },
  };
});
