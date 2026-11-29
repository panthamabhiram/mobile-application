import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Check, Pause, Play, Plus } from 'lucide-react';
import { EntityCard, ShelfCarousel } from '../components/cards/EntityCard';
import { TracklistGrid } from '../components/tracklist/TracklistGrid';
import { DEMO_ALBUMS } from '../data/demoCatalog';
import { getAnyAlbum, getAnyTrack, lookupAlbumDetail } from '../services/MusicApiService';
import { useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { useUIStore } from '../store/useUIStore';
import { AlbumObject, TrackObject } from '../types/spotify';
import { formatTotalDuration } from '../utils/artwork';

export const AlbumPage: React.FC = () => {
  const { albumId } = useParams<{ albumId: string }>();
  const navigate = useNavigate();

  const [album, setAlbum] = useState<AlbumObject | undefined>(() => getAnyAlbum(albumId));
  const [tracks, setTracks] = useState<TrackObject[]>(() => {
    const initial = getAnyAlbum(albumId);
    return initial ? initial.trackIds.map((id) => getAnyTrack(id)).filter((t): t is TrackObject => Boolean(t)) : [];
  });
  const [loading, setLoading] = useState(false);

  const savedAlbumIds = useLibraryStore((s) => s.savedAlbumIds);
  const toggleSaveAlbum = useLibraryStore((s) => s.toggleSaveAlbum);

  const currentContextUri = usePlayerStore((s) => s.contextUri);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playContext = usePlayerStore((s) => s.playContext);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const showToast = useUIStore((s) => s.showToast);

  useEffect(() => {
    if (!albumId) return;
    const cached = getAnyAlbum(albumId);
    if (cached) {
      setAlbum(cached);
      setTracks(cached.trackIds.map((id) => getAnyTrack(id)).filter((t): t is TrackObject => Boolean(t)));
    }
    if (!albumId.startsWith('alb-')) {
      setLoading(true);
      void lookupAlbumDetail(albumId).then((res) => {
        if (res) {
          setAlbum(res.album);
          setTracks(res.tracks);
        }
        setLoading(false);
      });
    }
  }, [albumId]);

  if (!album) {
    return (
      <div style={{ padding: 48, textAlign: 'center' }}>
        <h2>{loading ? 'Loading album...' : 'Album not found'}</h2>
        {!loading && (
          <button className="encore-btn encore-btn-white" onClick={() => navigate('/')}>
            Go Home
          </button>
        )}
      </div>
    );
  }

  const totalMs = tracks.reduce((s, t) => s + t.duration_ms, 0);
  const isContextPlaying = isPlaying && currentContextUri === album.uri;
  const isSaved = savedAlbumIds.includes(album.id);
  const otherAlbums = DEMO_ALBUMS.filter((a) => a.id !== album.id);

  return (
    <div style={{ paddingBottom: 48 }}>
      <div
        className="entity-hero"
        style={{
          background: `linear-gradient(180deg, ${album.accentColor}dd 0%, ${album.accentColor}55 68%, var(--background-base) 100%)`,
        }}
      >
        <img src={album.images[0]?.url} alt={album.name} className="entity-hero-cover" />
        <div>
          <span style={{ fontSize: 13, fontWeight: 700, textTransform: 'capitalize' }}>{album.album_type}</span>
          <h1 className="entity-hero-title">{album.name}</h1>
          <div style={{ fontSize: 14, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {album.artists.map((a) => (
              <button key={a.id} onClick={() => navigate(`/artist/${a.id}`)} style={{ fontWeight: 700 }}>
                {a.name}
              </button>
            ))}
            <span>• {album.release_date.slice(0, 4)}</span>
            <span>
              • {tracks.length} songs{totalMs > 0 ? `, ${formatTotalDuration(totalMs)}` : ''}
            </span>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 20, padding: '18px 24px' }}>
        <button
          className="encore-btn encore-btn-green"
          style={{ width: 56, height: 56 }}
          disabled={tracks.length === 0}
          onClick={() => {
            if (isContextPlaying) togglePlay();
            else playContext(tracks.map((t) => t.id), album.uri, album.name);
          }}
          aria-label={isContextPlaying ? 'Pause album' : 'Play album'}
        >
          {isContextPlaying ? <Pause size={24} fill="#000" /> : <Play size={24} fill="#000" style={{ marginLeft: 3 }} />}
        </button>

        <button
          className="encore-icon-btn"
          style={{ width: 38, height: 38 }}
          onClick={() => {
            const added = toggleSaveAlbum(album.id);
            showToast(added ? 'Saved to Your Library' : 'Removed from Your Library');
          }}
          aria-label="Save album"
        >
          {isSaved ? (
            <span style={{ width: 26, height: 26, borderRadius: '50%', background: '#1ed760', color: '#000', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <Check size={15} strokeWidth={3} />
            </span>
          ) : (
            <Plus size={24} />
          )}
        </button>
        {loading && <span style={{ fontSize: 13, color: 'var(--text-subdued)' }}>Loading full tracklist...</span>}
      </div>

      <div style={{ padding: '0 8px 28px' }}>
        <TracklistGrid tracks={tracks} variant="album" contextUri={album.uri} contextName={album.name} />
      </div>

      <div style={{ padding: '0 24px 36px', fontSize: 12, color: 'var(--text-subdued)' }}>
        <div>{album.release_date}</div>
        <div>{album.copyright}</div>
      </div>

      <ShelfCarousel title="More albums to explore">
        {otherAlbums.map((a) => (
          <EntityCard
            key={a.id}
            title={a.name}
            subtitle={`${a.release_date.slice(0, 4)} • ${a.artists.map((x) => x.name).join(', ')}`}
            imageUrl={a.images[0]?.url || ''}
            contextUri={a.uri}
            onClick={() => navigate(`/album/${a.id}`)}
            onPlayClick={() => playContext(a.trackIds, a.uri, a.name)}
          />
        ))}
      </ShelfCarousel>
    </div>
  );
};
