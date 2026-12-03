import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Heart, Pause, Play, Shuffle } from 'lucide-react';
import { BentoItemData, BentoSection, ViewModeToggle } from '../components/cards/EntityCard';
import { TracklistGrid } from '../components/tracklist/TracklistGrid';
import { categoryById } from '../data/browseCategories';
import { fetchHomeLiveFeeds, fetchTrackLyrics, getAllKnownTracks, getAnyTrack } from '../services/MusicApiService';
import { SpatialAudioPanel } from '../components/shell/SpatialAudioPanel';
import { useAuthStore } from '../store/useAuthStore';
import { useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { useUIStore } from '../store/useUIStore';
import { LyricsLine, TrackObject } from '../types/spotify';
import { formatDuration } from '../utils/artwork';

export const LikedSongsPage: React.FC = () => {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const likedTrackIds = useLibraryStore((s) => s.likedTrackIds);
  const currentContextUri = usePlayerStore((s) => s.contextUri);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playContext = usePlayerStore((s) => s.playContext);
  const togglePlay = usePlayerStore((s) => s.togglePlay);

  const tracks = likedTrackIds.map((id) => getAnyTrack(id)).filter((t): t is TrackObject => Boolean(t));
  const uri = 'spotify:collection:tracks';
  const isContextPlaying = isPlaying && currentContextUri === uri;
  const ownerLabel = user?.display_name || user?.username || 'Verve Listener';

  return (
    <div style={{ paddingBottom: 48 }}>
      <div
        className="entity-hero"
        style={{ background: 'linear-gradient(180deg, #5e2236 0%, #2a121d 68%, var(--background-base) 100%)' }}
      >
        <div
          className="entity-hero-cover"
          style={{
            background: 'linear-gradient(135deg, #8b334e 0%, #3d1c2f 56%, #18131a 100%)',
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
            <strong>{ownerLabel}</strong> • {tracks.length} songs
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
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            onClick={() => navigate('/import')}
            className="encore-btn encore-btn-tinted"
            style={{ height: 32, padding: '0 12px', fontSize: 12.5 }}
          >
            Import / Sync
          </button>
          <ViewModeToggle />
        </div>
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
  const [lyricMode, setLyricMode] = useState<'english' | 'romanized' | 'original'>('english');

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
  const hasVariants = lyrics.some((l) => Boolean(l.original || l.romanized));
  const pickLineText = (l: LyricsLine) =>
    lyricMode === 'original' ? l.original || l.words : lyricMode === 'romanized' ? l.romanized || l.words : l.english || l.words;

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
            else playTrack(track.id, getAllKnownTracks().map((t) => t.id), track.uri, track.name);
          }}
        >
          {isThisPlaying ? <Pause size={24} fill="#000" /> : <Play size={24} fill="#000" style={{ marginLeft: 3 }} />}
        </button>
        <span style={{ fontSize: 13, color: 'var(--text-subdued)' }}>
          {track.genre || 'Music'}
        </span>
      </div>

      <div style={{ padding: '12px 24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
          <h2 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>Lyrics</h2>
          {hasVariants && (
            <div style={{ display: 'inline-flex', gap: 4, padding: 3, borderRadius: 999, background: 'rgba(255,255,255,0.08)' }}>
              {(['english', 'romanized', 'original'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setLyricMode(m)}
                  style={{
                    padding: '4px 10px',
                    borderRadius: 999,
                    fontSize: 11.5,
                    fontWeight: 700,
                    background: lyricMode === m ? 'var(--verve-cta-bg, #f4f1ea)' : 'transparent',
                    color: lyricMode === m ? '#0b0b0d' : 'rgba(245,243,238,0.8)',
                  }}
                >
                  {m === 'english' ? 'English' : m === 'romanized' ? 'Sing-Along' : 'Original'}
                </button>
              ))}
            </div>
          )}
        </div>
        {lyrics.length === 0 ? (
          <p style={{ color: 'var(--text-subdued)', fontSize: 14 }}>No lyrics found for this track.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, color: 'var(--text-subdued)', fontSize: 16 }}>
            {lyrics.map((l, idx) => (
              <div key={idx}>{pickLineText(l)}</div>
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
  const catPlaylists = cat
    ? playlists.filter((p) => p.name.toLowerCase().includes(cat.name.toLowerCase().split(' ')[0]))
    : playlists;

  return (
    <div style={{ paddingBottom: 48 }}>
      <div
        className="entity-hero"
        style={{
          background: `linear-gradient(180deg, ${cat?.color || '#dc148c'} 0%, var(--background-base) 100%)`,
          minHeight: 220,
        }}
      >
        <div>
          <h1 className="entity-hero-title">{cat?.name || 'Browse Genre'}</h1>
          {cat && (
            <button
              className="encore-btn encore-btn-white"
              style={{ marginTop: 12, height: 38, padding: '0 18px', fontSize: 13.5 }}
              onClick={() => navigate(`/search/${encodeURIComponent(cat.query)}`)}
            >
              Explore live {cat.name}
            </button>
          )}
        </div>
      </div>

      <BentoSection
        eyebrow="GENRE SPOTLIGHT"
        title={`Top ${cat?.name || ''} Playlists`}
        showViewToggle
        testId="bento-genre-playlists"
        items={catPlaylists.map((pl): BentoItemData => ({
          id: pl.id,
          title: pl.name,
          subtitle: pl.description,
          imageUrl: pl.images[0]?.url || '',
          badge: 'Playlist',
          contextUri: pl.uri,
          onClick: () => navigate(`/playlist/${pl.id}`),
          onPlayClick: () => playContext(pl.trackIds, pl.uri, pl.name),
        }))}
      />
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
  const [lyricMode, setLyricMode] = useState<'english' | 'romanized' | 'original'>('english');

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

  const hasVariants = lyrics.some((l) => Boolean(l.original || l.romanized));
  const pickLineText = (l: LyricsLine) =>
    lyricMode === 'original' ? l.original || l.words : lyricMode === 'romanized' ? l.romanized || l.words : l.english || l.words;

  return (
    <div
      style={{
        minHeight: '100%',
        padding: '48px 40px',
        background: `linear-gradient(180deg, ${track.accentColor} 0%, var(--background-base) 100%)`,
      }}
    >
      <div style={{ maxWidth: 760, margin: '0 auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 700, opacity: 0.75 }}>
            {track.name} — {track.artists.map((a) => a.name).join(', ')} (Click any line to seek)
          </div>
          {hasVariants && (
            <div style={{ display: 'inline-flex', gap: 4, padding: 3, borderRadius: 999, background: 'rgba(255,255,255,0.1)' }}>
              {(['english', 'romanized', 'original'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setLyricMode(m)}
                  style={{
                    padding: '4px 10px',
                    borderRadius: 999,
                    fontSize: 11.5,
                    fontWeight: 700,
                    background: lyricMode === m ? 'var(--verve-cta-bg, #f4f1ea)' : 'transparent',
                    color: lyricMode === m ? '#0b0b0d' : '#f5f3ee',
                  }}
                >
                  {m === 'english' ? 'English' : m === 'romanized' ? 'Sing-Along' : 'Original'}
                </button>
              ))}
            </div>
          )}
        </div>
        {loading ? (
          <div style={{ fontSize: 18, opacity: 0.7 }}>Loading English lyrics...</div>
        ) : lyrics.length === 0 ? (
          <div style={{ fontSize: 18, opacity: 0.7 }}>No lyrics available for this song yet.</div>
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
                  {pickLineText(line)}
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
  const navigate = useNavigate();
  const compactLibrary = useUIStore((s) => s.compactLibrary);
  const setCompactLibrary = useUIStore((s) => s.setCompactLibrary);
  const explicitFilterEnabled = useUIStore((s) => s.explicitFilterEnabled);
  const setExplicitFilterEnabled = useUIStore((s) => s.setExplicitFilterEnabled);

  return (
    <div style={{ maxWidth: 760, margin: '0 auto', padding: '36px 24px 64px' }}>
      <h1 style={{ fontSize: 32, fontWeight: 800, marginBottom: 28 }}>Settings</h1>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
        <div
          className="glass-control-card"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 16,
            flexWrap: 'wrap',
            padding: '18px 20px',
            borderRadius: 16,
          }}
        >
          <div>
            <div className="shelf-eyebrow" style={{ marginBottom: 4 }}>IMPORT &amp; SYNC</div>
            <div style={{ fontWeight: 800, fontSize: 17 }}>Import your music to Verve</div>
            <div style={{ fontSize: 13, color: 'var(--text-subdued)', marginTop: 2 }}>
              Transfer playlists and Liked Songs from Spotify, YouTube Music, JioSaavn, Amazon Music, Apple Music, or files
            </div>
          </div>
          <button
            className="encore-btn encore-btn-white"
            style={{ height: 38, padding: '0 18px', fontSize: 13.5 }}
            onClick={() => navigate('/import')}
          >
            Get started
          </button>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 18, borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>Compact Your Library layout</div>
            <div style={{ fontSize: 13, color: 'var(--text-subdued)' }}>Collapse thumbnails in the left sidebar for denser lists</div>
          </div>
          <input
            type="checkbox"
            checked={compactLibrary}
            onChange={(e) => setCompactLibrary(e.target.checked)}
            style={{ width: 20, height: 20, accentColor: '#dfa750' }}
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
            style={{ width: 20, height: 20, accentColor: '#dfa750' }}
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
              color: '#efc278',
              background: 'var(--verve-accent-soft, rgba(223, 167, 80, 0.14))',
              border: '1px solid var(--verve-accent-border, rgba(223, 167, 80, 0.42))',
              padding: '4px 10px',
              borderRadius: 9999,
            }}
          >
            Max Quality
          </span>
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
  const user = useAuthStore((s) => s.user);
  const playlists = useLibraryStore((s) => s.playlists);
  const followedArtistIds = useLibraryStore((s) => s.followedArtistIds);
  const playContext = usePlayerStore((s) => s.playContext);
  const displayName = user?.display_name || user?.username || 'Verve Listener';

  return (
    <div style={{ paddingBottom: 48 }}>
      <div
        className="entity-hero"
        style={{ background: 'linear-gradient(180deg, #3a3a3a 0%, var(--background-base) 100%)' }}
      >
        <div
          className="entity-hero-cover round"
          style={{
            background: 'var(--verve-accent, #dfa750)',
            color: '#0b0b0d',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 84,
            fontWeight: 800,
          }}
        >
          {displayName[0].toUpperCase()}
        </div>
        <div>
          <span style={{ fontSize: 13, fontWeight: 700 }}>Profile</span>
          <h1 className="entity-hero-title">{displayName}</h1>
          <div style={{ fontSize: 14 }}>
            {playlists.length} Playlists • {followedArtistIds.length} Following
          </div>
        </div>
      </div>

      <BentoSection
        eyebrow="PUBLIC COLLECTIONS"
        title="Public Playlists"
        showViewToggle
        testId="bento-profile-playlists"
        items={playlists.map((pl): BentoItemData => ({
          id: pl.id,
          title: pl.name,
          subtitle: `By ${pl.owner.display_name}`,
          imageUrl: pl.images[0]?.url || '',
          badge: 'Playlist',
          contextUri: pl.uri,
          onClick: () => navigate(`/playlist/${pl.id}`),
          onPlayClick: () => playContext(pl.trackIds, pl.uri, pl.name),
        }))}
      />
    </div>
  );
};

export const WhatsNewPage: React.FC = () => {
  const navigate = useNavigate();
  const playTrack = usePlayerStore((s) => s.playTrack);
  const [tracks, setTracks] = useState<TrackObject[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    void fetchHomeLiveFeeds()
      .then((feeds) => {
        if (!alive) return;
        const combined = [
          ...(feeds.teluguLatest || []),
          ...(feeds.hindiLatest || []),
          ...(feeds.tamilLatest || []),
          ...(feeds.globalHits || []),
        ];
        const seen = new Set<string>();
        const unique: TrackObject[] = [];
        for (const t of combined) {
          if (t?.id && !seen.has(t.id)) {
            seen.add(t.id);
            unique.push(t);
          }
        }
        setTracks(unique.slice(0, 18));
        setLoading(false);
      })
      .catch(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div style={{ maxWidth: 820, margin: '0 auto', padding: '32px 24px 64px' }}>
      <h1 style={{ fontSize: 32, fontWeight: 800, marginBottom: 8 }}>What&apos;s New</h1>
      <p style={{ color: 'var(--text-subdued)', marginBottom: 24 }}>
        Fresh live releases across regional and global charts.
      </p>
      {loading ? (
        <div style={{ color: 'var(--text-subdued)', fontSize: 14 }}>Loading latest releases...</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {tracks.map((trk) => (
            <div
              key={trk.id}
              onClick={() => navigate(`/track/${trk.id}`)}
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
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
                <img src={trk.images[0]?.url} alt="" style={{ width: 64, height: 64, borderRadius: 6, objectFit: 'cover', flexShrink: 0 }} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 16, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{trk.name}</div>
                  <div style={{ fontSize: 13, color: 'var(--text-subdued)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {trk.artists.map((a) => a.name).join(', ')}{trk.releaseDate ? ` • ${trk.releaseDate}` : ''}
                  </div>
                </div>
              </div>
              <button
                className="encore-btn encore-btn-green"
                style={{ width: 42, height: 42, flexShrink: 0 }}
                onClick={(e) => {
                  e.stopPropagation();
                  playTrack(trk.id, tracks.map((x) => x.id), 'spotify:feed:whats-new', "What's New");
                }}
              >
                <Play size={18} fill="#000" style={{ marginLeft: 2 }} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
