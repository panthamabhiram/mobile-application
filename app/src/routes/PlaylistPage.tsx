import React, { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Check, Edit3, Pause, Play, Plus, Search, Shuffle, Trash2 } from 'lucide-react';
import { ViewModeToggle } from '../components/cards/EntityCard';
import { TracklistGrid } from '../components/tracklist/TracklistGrid';
import { getAllKnownTracks, getAnyPlaylist, getAnyTrack, lookupPlaylistDetail, searchLiveMusic } from '../services/MusicApiService';
import { useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { useUIStore } from '../store/useUIStore';
import { PlaylistObject, TrackObject } from '../types/spotify';
import { formatCompactNumber, formatTotalDuration } from '../utils/artwork';

export const PlaylistPage: React.FC = () => {
  const { playlistId } = useParams<{ playlistId: string }>();
  const navigate = useNavigate();

  const playlists = useLibraryStore((s) => s.playlists);
  const savedPlaylistIds = useLibraryStore((s) => s.savedPlaylistIds);
  const toggleSavePlaylist = useLibraryStore((s) => s.toggleSavePlaylist);
  const addTrackToPlaylist = useLibraryStore((s) => s.addTrackToPlaylist);
  const deletePlaylist = useLibraryStore((s) => s.deletePlaylist);

  const currentContextUri = usePlayerStore((s) => s.contextUri);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playContext = usePlayerStore((s) => s.playContext);
  const togglePlay = usePlayerStore((s) => s.togglePlay);

  const openModal = useUIStore((s) => s.openModal);
  const showToast = useUIStore((s) => s.showToast);

  const [filterText, setFilterText] = useState('');
  const [curationQuery, setCurationQuery] = useState('');
  const [liveCurationTracks, setLiveCurationTracks] = useState<TrackObject[]>([]);

  React.useEffect(() => {
    const q = curationQuery.trim();
    if (q.length < 2) {
      setLiveCurationTracks([]);
      return;
    }
    const timer = setTimeout(() => {
      void searchLiveMusic(q).then((r) => setLiveCurationTracks(r.tracks));
    }, 300);
    return () => clearTimeout(timer);
  }, [curationQuery]);

  const [livePlaylist, setLivePlaylist] = useState<PlaylistObject | undefined>(() =>
    playlistId ? getAnyPlaylist(playlistId) : undefined
  );
  const [loadingPl, setLoadingPl] = useState(false);

  const localPlaylist = playlists.find((p) => p.id === playlistId);
  const playlist = localPlaylist || livePlaylist;

  React.useEffect(() => {
    if (!playlistId || localPlaylist) return;
    setLoadingPl(true);
    void lookupPlaylistDetail(playlistId).then((res) => {
      if (res) setLivePlaylist(res.playlist);
      setLoadingPl(false);
    });
  }, [playlistId, localPlaylist]);

  const tracks = useMemo(() => {
    if (!playlist) return [];
    const list = playlist.trackIds.map((id) => getAnyTrack(id)).filter((t): t is TrackObject => Boolean(t));
    if (!filterText.trim()) return list;
    const q = filterText.toLowerCase();
    return list.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.albumName.toLowerCase().includes(q) ||
        t.artists.some((a) => a.name.toLowerCase().includes(q))
    );
  }, [playlist, filterText]);

  const curationResults = useMemo(() => {
    if (!playlist) return [];
    const q = curationQuery.trim().toLowerCase();
    if (liveCurationTracks.length > 0) {
      return liveCurationTracks.filter((t) => !playlist.trackIds.includes(t.id)).slice(0, 6);
    }
    return getAllKnownTracks()
      .filter((t) => !playlist.trackIds.includes(t.id))
      .filter((t) => !q || t.name.toLowerCase().includes(q) || t.artists.some((a) => a.name.toLowerCase().includes(q)))
      .slice(0, 5);
  }, [playlist, curationQuery, liveCurationTracks]);

  if (!playlist) {
    return (
      <div style={{ padding: 48, textAlign: 'center' }}>
        <h2>{loadingPl ? 'Loading playlist...' : 'Playlist not found'}</h2>
        {!loadingPl && (
          <button className="encore-btn encore-btn-white" onClick={() => navigate('/')}>
            Go Home
          </button>
        )}
      </div>
    );
  }

  const isContextPlaying = isPlaying && currentContextUri === playlist.uri;
  const isSaved = savedPlaylistIds.includes(playlist.id);
  const totalMs = tracks.reduce((sum, t) => sum + t.duration_ms, 0);

  return (
    <div style={{ paddingBottom: 48 }}>
      {/* Color-extracted Hero */}
      <div
        className="entity-hero"
        style={{
          background: `linear-gradient(180deg, ${playlist.accentColor}dd 0%, ${playlist.accentColor}55 68%, var(--background-base) 100%)`,
        }}
      >
        <img
          src={playlist.images[0]?.url}
          alt={playlist.name}
          className="entity-hero-cover"
        />
        <div style={{ minWidth: 0 }}>
          <span style={{ fontSize: 13, fontWeight: 700 }}>
            {playlist.public ? 'Public Playlist' : 'Private Playlist'}
          </span>
          <h1
            className="entity-hero-title"
            onClick={() => playlist.isUserCreated && openModal({ type: 'editPlaylist', playlistId: playlist.id })}
            style={{ cursor: playlist.isUserCreated ? 'pointer' : 'default' }}
          >
            {playlist.name}
          </h1>
          <p style={{ margin: '0 0 10px', fontSize: 14, color: 'rgba(255,255,255,0.78)' }}>{playlist.description}</p>
          <div style={{ fontSize: 14, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <strong style={{ color: '#fff' }}>{playlist.owner.display_name}</strong>
            <span>• {formatCompactNumber(playlist.followers)} saves</span>
            <span>
              • {playlist.trackIds.length} songs{totalMs > 0 ? `, ${formatTotalDuration(totalMs)}` : ''}
            </span>
          </div>
        </div>
      </div>

      {/* Action Bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 24px', flexWrap: 'wrap', gap: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
          <button
            className="encore-btn encore-btn-green"
            style={{ width: 56, height: 56 }}
            disabled={playlist.trackIds.length === 0}
            aria-label={isContextPlaying ? 'Pause playlist' : 'Play playlist'}
            onClick={() => {
              if (isContextPlaying) togglePlay();
              else playContext(playlist.trackIds, playlist.uri, playlist.name);
            }}
          >
            {isContextPlaying ? <Pause size={24} fill="#000" /> : <Play size={24} fill="#000" style={{ marginLeft: 3 }} />}
          </button>

          <button
            className="encore-icon-btn"
            style={{ width: 38, height: 38 }}
            title="Shuffle Play"
            disabled={playlist.trackIds.length === 0}
            onClick={() => playContext(playlist.trackIds, playlist.uri, playlist.name, true)}
          >
            <Shuffle size={22} />
          </button>

          {!playlist.isUserCreated ? (
            <button
              className="encore-icon-btn"
              style={{ width: 38, height: 38 }}
              title={isSaved ? 'Remove from Your Library' : 'Save to Your Library'}
              onClick={() => {
                const added = toggleSavePlaylist(playlist.id);
                showToast(added ? 'Saved to Your Library' : 'Removed from Your Library');
              }}
            >
              {isSaved ? (
                <span style={{ width: 26, height: 26, borderRadius: '50%', background: 'var(--verve-cta-bg, #f4f1ea)', color: '#0b0b0d', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Check size={15} strokeWidth={3} />
                </span>
              ) : (
                <Plus size={24} />
              )}
            </button>
          ) : (
            <>
              <button
                className="encore-icon-btn"
                title="Edit playlist details"
                onClick={() => openModal({ type: 'editPlaylist', playlistId: playlist.id })}
              >
                <Edit3 size={20} />
              </button>
              <button
                className="encore-icon-btn"
                title="Delete playlist"
                onClick={() => {
                  deletePlaylist(playlist.id);
                  showToast(`Deleted "${playlist.name}"`);
                  navigate('/');
                }}
              >
                <Trash2 size={20} />
              </button>
            </>
          )}
        </div>

        {/* Inline Filter & View Switcher */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <ViewModeToggle />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'rgba(255,255,255,0.08)', borderRadius: 4, padding: '6px 10px' }}>
            <Search size={15} color="var(--text-subdued)" />
            <input
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter in playlist"
              style={{ background: 'transparent', border: 'none', outline: 'none', color: '#fff', fontSize: 13, width: 150 }}
            />
          </div>
        </div>
      </div>

      {/* Tracklist */}
      <div style={{ padding: '0 8px' }}>
        {tracks.length > 0 ? (
          <TracklistGrid
            tracks={tracks}
            variant="playlist"
            contextUri={playlist.uri}
            contextName={playlist.name}
            playlistId={playlist.id}
          />
        ) : (
          <p style={{ padding: '16px 24px', color: 'var(--text-subdued)', fontSize: 14 }}>
            This playlist has no tracks yet. Add songs below!
          </p>
        )}
      </div>

      {/* Inline Playlist Curation ("Let's find something for your playlist") */}
      <div style={{ margin: '32px 24px 0', paddingTop: 24, borderTop: '1px solid rgba(255,255,255,0.1)' }}>
        <h3 style={{ margin: '0 0 12px', fontSize: 20, fontWeight: 700 }}>
          Let&apos;s find something for your playlist
        </h3>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#2a2a2a', borderRadius: 4, padding: '8px 12px', maxWidth: 360, marginBottom: 16 }}>
          <Search size={16} color="var(--text-subdued)" />
          <input
            value={curationQuery}
            onChange={(e) => setCurationQuery(e.target.value)}
            placeholder="Search for songs or artists"
            style={{ background: 'transparent', border: 'none', outline: 'none', color: '#fff', fontSize: 14, width: '100%' }}
          />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {curationResults.map((t) => (
            <div
              key={t.id}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 8px', borderRadius: 4 }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <img src={t.images[0]?.url} alt="" style={{ width: 40, height: 40, borderRadius: 4 }} />
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{t.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-subdued)' }}>{t.artists.map((a) => a.name).join(', ')}</div>
                </div>
              </div>
              <button
                className="encore-btn encore-btn-bordered"
                style={{ height: 30, fontSize: 13 }}
                onClick={() => {
                  addTrackToPlaylist(playlist.id, t.id);
                  showToast(`Added "${t.name}" to ${playlist.name}`);
                }}
              >
                Add
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
