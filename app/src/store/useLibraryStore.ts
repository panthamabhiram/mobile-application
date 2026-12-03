import { create } from 'zustand';
import { apiUrl } from '../services/apiBase';
import { getAnyAlbum, getAnyArtist, getAnyTrack, registerEntities } from '../services/MusicApiService';
import { AlbumObject, ArtistObject, PlaylistObject, TrackObject } from '../types/spotify';
import { makeCoverSvg } from '../utils/artwork';
import { useAuthStore } from './useAuthStore';

const LEGACY_DEMO_PLAYLIST_IDS = new Set([
  'pl-todays-top-hits',
  'pl-midnight-synthwave',
  'pl-lofi-focus',
  'pl-club-pulse',
  'pl-discover-weekly',
  'pl-late-night-jazz',
]);

function isDemoEntityId(id: string | undefined): boolean {
  if (!id) return false;
  return /^(trk|alb|art)-\d+$/.test(id) || LEGACY_DEMO_PLAYLIST_IDS.has(id);
}

function authHeaders(withJson = false): Record<string, string> {
  const token = useAuthStore.getState().token;
  const h: Record<string, string> = {};
  if (withJson) h['Content-Type'] = 'application/json';
  if (token) h['Authorization'] = `Bearer ${token}`;
  return h;
}

const STORAGE_KEY = 'spotify-re-library-v3';
const LEGACY_STORAGE_KEY = 'spotify-re-library-v2';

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
      const parsed = JSON.parse(raw) as PersistedLibrary;
      return {
        likedTrackIds: Array.isArray(parsed.likedTrackIds)
          ? parsed.likedTrackIds.filter((id) => !isDemoEntityId(id))
          : [],
        savedAlbumIds: [],
        followedArtistIds: [],
        savedPlaylistIds: [],
        playlists: Array.isArray(parsed.playlists)
          ? parsed.playlists
              .filter((p) => p && !isDemoEntityId(p.id))
              .map((p) => ({
                ...p,
                trackIds: Array.isArray(p.trackIds) ? p.trackIds.filter((id) => !isDemoEntityId(id)) : [],
              }))
          : [],
        recentSearches: Array.isArray(parsed.recentSearches) ? parsed.recentSearches : [],
      };
    }
    const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as Partial<PersistedLibrary>;
      localStorage.removeItem(LEGACY_STORAGE_KEY);
      return {
        likedTrackIds: Array.isArray(legacy.likedTrackIds)
          ? legacy.likedTrackIds.filter((id) => !isDemoEntityId(id))
          : [],
        savedAlbumIds: [],
        followedArtistIds: [],
        savedPlaylistIds: [],
        playlists: [],
        recentSearches: Array.isArray(legacy.recentSearches) ? legacy.recentSearches : [],
      };
    }
  } catch {
    // ignore storage parse error
  }
  return {
    likedTrackIds: [],
    savedAlbumIds: [],
    followedArtistIds: [],
    savedPlaylistIds: [],
    playlists: [],
    recentSearches: [],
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
  mergeImportedTracks: (likedIds: string[], createdPlaylists?: PlaylistObject[]) => void;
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
        tracks: data.hydratedTracks.filter((t) => !isDemoEntityId(t.id)),
        albums: data.hydratedAlbums.filter((a) => !isDemoEntityId(a.id)),
        artists: data.hydratedArtists.filter((a) => !isDemoEntityId(a.id)),
        playlists: data.userPlaylists.filter((p) => !isDemoEntityId(p.id)),
      });

      set((s) => {
        const cleanBackendLikes = (data.likedTrackIds || []).filter((id) => !isDemoEntityId(id));
        const mergedLikes = Array.from(new Set([...cleanBackendLikes, ...s.likedTrackIds.filter((id) => !isDemoEntityId(id))]));
        const mergedRecents = data.recentSearches.length > 0 ? data.recentSearches : s.recentSearches;
        const userPls = (Array.isArray(data.userPlaylists) ? data.userPlaylists : []).filter((p) => !isDemoEntityId(p.id));
        const userPlIds = new Set(userPls.map((p) => p.id));
        const mergedPlaylists = [
          ...userPls,
          ...s.playlists.filter((p) => p.isUserCreated && !userPlIds.has(p.id) && !isDemoEntityId(p.id)),
        ];
        return {
          playlists: mergedPlaylists,
          likedTrackIds: mergedLikes,
          savedAlbumIds: [],
          followedArtistIds: [],
          savedPlaylistIds: [],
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
      const desc = description?.trim() || 'Custom playlist saved in Verve.';
      const imgUrl = makeCoverSvg(plName, 'You', '#4a3222', '#141210', '#e5b363', 'wave');

      const currentUser = useAuthStore.getState().user;
      const newPlaylist: PlaylistObject = {
        id,
        name: plName,
        uri: `spotify:playlist:${id}`,
        description: desc,
        owner: { id: currentUser?.id || 'verve-user', display_name: currentUser?.display_name || 'You' },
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

    mergeImportedTracks: (likedIds, createdPlaylists = []) => {
      set((s) => {
        const mergedLikes = Array.from(new Set([...likedIds, ...s.likedTrackIds]));
        const existingPlIds = new Set(s.playlists.map((p) => p.id));
        const newPls = createdPlaylists.filter((p) => !existingPlIds.has(p.id));
        return {
          likedTrackIds: mergedLikes,
          playlists: newPls.length > 0 ? [...newPls, ...s.playlists] : s.playlists,
        };
      });
      persist();
    },
  };
});
