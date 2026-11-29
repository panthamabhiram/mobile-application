import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Heart, Pause, Play, Shuffle } from 'lucide-react';
import { EntityCard, ShelfCarousel } from '../components/cards/EntityCard';
import { TracklistGrid } from '../components/tracklist/TracklistGrid';
import { categoryById, DEMO_ALBUMS, DEMO_TRACKS } from '../data/demoCatalog';
import { fetchTrackLyrics, getAnyTrack } from '../services/MusicApiService';
import { SpatialAudioPanel } from '../components/shell/SpatialAudioPanel';
import { useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { useUIStore } from '../store/useUIStore';
import { LyricsLine, TrackObject } from '../types/spotify';
import { formatDuration } from '../utils/artwork';

export const LikedSongsPage: React.FC = () => {
  const likedTrackIds = useLibraryStore((s) => s.likedTrackIds);
  const currentContextUri = usePlayerStore((s) => s.contextUri);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playContext = usePlayerStore((s) => s.playContext);
  const togglePlay = usePlayerStore((s) => s.togglePlay);

  const tracks = likedTrackIds.map((id) => getAnyTrack(id)).filter((t): t is TrackObject => Boolean(t));
  const uri = 'spotify:collection:tracks';
  const isContextPlaying = isPlaying && currentContextUri === uri;

  return (
    <div style={{ paddingBottom: 48 }}>
      <div
        className="entity-hero"
        style={{ background: 'linear-gradient(180deg, #5038a0 0%, #271b50 68%, var(--background-base) 100%)' }}
      >
        <div
          className="entity-hero-cover"
          style={{
            background: 'linear-gradient(135deg, #450af5, #c4efd9)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Heart size={84} fill="#ffffff" color="#ffffff" />
        </div>
        <div>
          <span style={{ fontSize: 13, fontWeight: 700 }}>Playlist</span>
          <h1 className="entity-hero-title">Liked Songs</h1>
          <div style={{ fontSize: 14 }}>
            <strong>Demo Listener</strong> • {tracks.length} songs
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 18, padding: '18px 24px' }}>
        <button
          className="encore-btn encore-btn-green"
          style={{ width: 56, height: 56 }}
          disabled={tracks.length === 0}
          onClick={() => {
            if (isContextPlaying) togglePlay();
            else playContext(likedTrackIds, uri, 'Liked Songs');
          }}
        >
          {isContextPlaying ? <Pause size={24} fill="#000" /> : <Play size={24} fill="#000" style={{ marginLeft: 3 }} />}
        </button>
        <button
          className="encore-icon-btn"
          disabled={tracks.length === 0}
          onClick={() => playContext(likedTrackIds, uri, 'Liked Songs', true)}
          title="Shuffle Liked Songs"
        >
          <Shuffle size={22} />
        </button>
      </div>

      <div style={{ padding: '0 8px' }}>
        <TracklistGrid tracks={tracks} variant="playlist" contextUri={uri} contextName="Liked Songs" />
      </div>
    </div>
  );
};

export const TrackPage: React.FC = () => {
  const { trackId } = useParams<{ trackId: string }>();
  const navigate = useNavigate();
  const track = getAnyTrack(trackId);
  const [lyrics, setLyrics] = useState<LyricsLine[]>(track?.lyrics || []);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlay = usePlayerStore((s) => s.togglePlay);

  useEffect(() => {
    if (!track) return;
    if (track.lyrics.length > 0) {
      setLyrics(track.lyrics);
    } else {
      void fetchTrackLyrics(track).then(setLyrics);
    }
  }, [track]);

  if (!track) {
    return <div style={{ padding: 48 }}>Track not found.</div>;
  }

  const isThisPlaying = isPlaying && currentTrackId === track.id;

  return (
    <div style={{ paddingBottom: 48 }}>
      <div
        className="entity-hero"
        style={{ background: `linear-gradient(180deg, ${track.accentColor}dd 0%, var(--background-base) 100%)` }}
      >
        <img src={track.images[0]?.url} alt={track.name} className="entity-hero-cover" />
        <div>
          <span style={{ fontSize: 13, fontWeight: 700 }}>Song</span>
          <h1 className="entity-hero-title">{track.name}</h1>
          <div style={{ fontSize: 14 }}>
            <button onClick={() => navigate(`/artist/${track.artists[0].id}`)} style={{ fontWeight: 700 }}>
              {track.artists.map((a) => a.name).join(', ')}
            </button>{' '}
            •{' '}
            <button onClick={() => navigate(`/album/${track.albumId}`)}>{track.albumName}</button> •{' '}
            {formatDuration(track.duration_ms)}
          </div>
        </div>
      </div>

      <div style={{ padding: '18px 24px', display: 'flex', alignItems: 'center', gap: 16 }}>
        <button
          className="encore-btn encore-btn-green"
          style={{ width: 56, height: 56 }}
          onClick={() => {
            if (currentTrackId === track.id) togglePlay();
            else playTrack(track.id, DEMO_TRACKS.map((t) => t.id), track.uri, track.name);
          }}
        >
          {isThisPlaying ? <Pause size={24} fill="#000" /> : <Play size={24} fill="#000" style={{ marginLeft: 3 }} />}
        </button>
        <span style={{ fontSize: 13, color: 'var(--text-subdued)' }}>
          {track.previewUrl
            ? `Full-Length Audio Stream • ${track.genre || 'Music'}`
            : `Synth Profile: ${track.synth.style.toUpperCase()} • ${track.synth.bpm} BPM`}
        </span>
      </div>

      <div style={{ padding: '12px 24px' }}>
        <h2 style={{ fontSize: 20, fontWeight: 700, marginBottom: 12 }}>Lyrics</h2>
        {lyrics.length === 0 ? (
          <p style={{ color: 'var(--text-subdued)', fontSize: 14 }}>No lyrics found for this track.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, color: 'var(--text-subdued)', fontSize: 16 }}>
            {lyrics.map((l, idx) => (
              <div key={idx}>{l.words}</div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export const GenrePage: React.FC = () => {
  const { viewId } = useParams<{ viewId: string }>();
  const navigate = useNavigate();
  const playlists = useLibraryStore((s) => s.playlists);
  const playContext = usePlayerStore((s) => s.playContext);

  const cat = viewId ? categoryById[viewId] : undefined;
  const catPlaylists = cat ? playlists.filter((p) => cat.playlistIds.includes(p.id)) : playlists;

  return (
    <div style={{ paddingBottom: 48 }}>
      <div
        className="entity-hero"
        style={{
          background: `linear-gradient(180deg, ${cat?.color || '#dc148c'} 0%, var(--background-base) 100%)`,
          minHeight: 220,
        }}
      >
        <h1 className="entity-hero-title">{cat?.name || 'Browse Genre'}</h1>
      </div>

      <ShelfCarousel title={`Top ${cat?.name || ''} Playlists`}>
        {catPlaylists.map((pl) => (
          <EntityCard
            key={pl.id}
            title={pl.name}
            subtitle={pl.description}
            imageUrl={pl.images[0]?.url || ''}
            contextUri={pl.uri}
            onClick={() => navigate(`/playlist/${pl.id}`)}
            onPlayClick={() => playContext(pl.trackIds, pl.uri, pl.name)}
          />
        ))}
      </ShelfCarousel>
    </div>
  );
};

export const LyricsPage: React.FC = () => {
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const positionMs = usePlayerStore((s) => s.positionMs);
  const seek = usePlayerStore((s) => s.seek);
  const track = getAnyTrack(currentTrackId);
  const [lyrics, setLyrics] = useState<LyricsLine[]>(track?.lyrics || []);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!track) return;
    if (track.lyrics.length > 0) {
      setLyrics(track.lyrics);
      return;
    }
    setLoading(true);
    void fetchTrackLyrics(track).then((lines) => {
      setLyrics(lines);
      setLoading(false);
    });
  }, [track]);

  if (!track) {
    return <div style={{ padding: 48 }}>Play any song to view synchronized lyrics.</div>;
  }

  return (
    <div
      style={{
        minHeight: '100%',
        padding: '48px 40px',
        background: `linear-gradient(180deg, ${track.accentColor} 0%, #121212 100%)`,
      }}
    >
      <div style={{ maxWidth: 760, margin: '0 auto' }}>
        <div style={{ fontSize: 13, fontWeight: 700, opacity: 0.75, marginBottom: 16 }}>
          {track.name} — {track.artists.map((a) => a.name).join(', ')} (Click any line to seek)
        </div>
        {loading ? (
          <div style={{ fontSize: 18, opacity: 0.7 }}>Fetching synchronized lyrics...</div>
        ) : lyrics.length === 0 ? (
          <div style={{ fontSize: 18, opacity: 0.7 }}>No synchronized lyrics available for this track.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {lyrics.map((line, i) => {
              const nextLine = lyrics[i + 1];
              const active = positionMs >= line.timeMs && (!nextLine || positionMs < nextLine.timeMs);
              return (
                <button
                  key={i}
                  onClick={() => seek(line.timeMs)}
                  style={{
                    textAlign: 'left',
                    fontSize: 'clamp(22px, 3vw, 34px)',
                    fontWeight: 800,
                    lineHeight: 1.25,
                    color: active ? '#ffffff' : 'rgba(255,255,255,0.45)',
                    transition: 'color 180ms ease, transform 180ms ease',
                    transform: active ? 'scale(1.01)' : 'scale(1)',
                  }}
                >
                  {line.words}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export const PreferencesPage: React.FC = () => {
  const compactLibrary = useUIStore((s) => s.compactLibrary);
  const setCompactLibrary = useUIStore((s) => s.setCompactLibrary);
  const explicitFilterEnabled = useUIStore((s) => s.explicitFilterEnabled);
  const setExplicitFilterEnabled = useUIStore((s) => s.setExplicitFilterEnabled);
  const showToast = useUIStore((s) => s.showToast);
  const resetDemoLibrary = useLibraryStore((s) => s.resetDemoLibrary);

  return (
    <div style={{ maxWidth: 760, margin: '0 auto', padding: '36px 24px 64px' }}>
      <h1 style={{ fontSize: 32, fontWeight: 800, marginBottom: 28 }}>Settings</h1>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 18, borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>Compact Your Library layout</div>
            <div style={{ fontSize: 13, color: 'var(--text-subdued)' }}>Collapse thumbnails in the left sidebar for denser lists</div>
          </div>
          <input
            type="checkbox"
            checked={compactLibrary}
            onChange={(e) => setCompactLibrary(e.target.checked)}
            style={{ width: 20, height: 20, accentColor: '#1ed760' }}
          />
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 18, borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>Allow explicit content</div>
            <div style={{ fontSize: 13, color: 'var(--text-subdued)' }}>Play tracks labeled with the explicit (E) badge</div>
          </div>
          <input
            type="checkbox"
            checked={explicitFilterEnabled}
            onChange={(e) => setExplicitFilterEnabled(e.target.checked)}
            style={{ width: 20, height: 20, accentColor: '#1ed760' }}
          />
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 18, borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>Audio Engine &amp; Mobile Data Quality</div>
            <div style={{ fontSize: 13, color: 'var(--text-subdued)' }}>
              Maximum Bitrate Locked (160–256kbps Opus/M4A even on Mobile Data) + Spatial Studio DSP
            </div>
          </div>
          <span
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: '#10b981',
              background: 'rgba(16,185,129,0.14)',
              border: '1px solid rgba(16,185,129,0.4)',
              padding: '4px 10px',
              borderRadius: 9999,
            }}
          >
            Max Quality
          </span>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>Reset Demo Library</div>
            <div style={{ fontSize: 13, color: 'var(--text-subdued)' }}>Restore default playlists, liked songs, and followed artists</div>
          </div>
          <button
            className="encore-btn encore-btn-bordered"
            onClick={() => {
              resetDemoLibrary();
              showToast('Demo library restored to defaults');
            }}
          >
            Reset
          </button>
        </div>

        <div style={{ paddingTop: 18, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
          <h2 style={{ fontSize: 22, fontWeight: 800, margin: '0 0 14px' }}>Spatial Audio &amp; Equalizer</h2>
          <SpatialAudioPanel />
        </div>
      </div>
    </div>
  );
};

export const ProfilePage: React.FC = () => {
  const navigate = useNavigate();
  const playlists = useLibraryStore((s) => s.playlists);
  const followedArtistIds = useLibraryStore((s) => s.followedArtistIds);
  const playContext = usePlayerStore((s) => s.playContext);

  return (
    <div style={{ paddingBottom: 48 }}>
      <div
        className="entity-hero"
        style={{ background: 'linear-gradient(180deg, #3a3a3a 0%, var(--background-base) 100%)' }}
      >
        <div
          className="entity-hero-cover round"
          style={{
            background: '#1ed760',
            color: '#000',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 84,
            fontWeight: 800,
          }}
        >
          D
        </div>
        <div>
          <span style={{ fontSize: 13, fontWeight: 700 }}>Profile</span>
          <h1 className="entity-hero-title">Demo Listener</h1>
          <div style={{ fontSize: 14 }}>
            {playlists.length} Playlists • {followedArtistIds.length} Following
          </div>
        </div>
      </div>

      <ShelfCarousel title="Public Playlists">
        {playlists.map((pl) => (
          <EntityCard
            key={pl.id}
            title={pl.name}
            subtitle={`By ${pl.owner.display_name}`}
            imageUrl={pl.images[0]?.url || ''}
            contextUri={pl.uri}
            onClick={() => navigate(`/playlist/${pl.id}`)}
            onPlayClick={() => playContext(pl.trackIds, pl.uri, pl.name)}
          />
        ))}
      </ShelfCarousel>
    </div>
  );
};

export const WhatsNewPage: React.FC = () => {
  const navigate = useNavigate();
  const playContext = usePlayerStore((s) => s.playContext);

  return (
    <div style={{ maxWidth: 820, margin: '0 auto', padding: '32px 24px 64px' }}>
      <h1 style={{ fontSize: 32, fontWeight: 800, marginBottom: 8 }}>What&apos;s New</h1>
      <p style={{ color: 'var(--text-subdued)', marginBottom: 24 }}>
        The latest releases from artists and demo synthesizers.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {DEMO_ALBUMS.map((alb) => (
          <div
            key={alb.id}
            onClick={() => navigate(`/album/${alb.id}`)}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: 12,
              borderRadius: 8,
              backgroundColor: 'var(--background-highlight)',
              cursor: 'pointer',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <img src={alb.images[0]?.url} alt="" style={{ width: 64, height: 64, borderRadius: 6 }} />
              <div>
                <div style={{ fontWeight: 700, fontSize: 16 }}>{alb.name}</div>
                <div style={{ fontSize: 13, color: 'var(--text-subdued)' }}>
                  {alb.artists.map((a) => a.name).join(', ')} • {alb.release_date}
                </div>
              </div>
            </div>
            <button
              className="encore-btn encore-btn-green"
              style={{ width: 42, height: 42 }}
              onClick={(e) => {
                e.stopPropagation();
                playContext(alb.trackIds, alb.uri, alb.name);
              }}
            >
              <Play size={18} fill="#000" style={{ marginLeft: 2 }} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
