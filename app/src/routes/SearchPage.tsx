import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Pause, Play, X } from 'lucide-react';
import { EntityCard, ShelfCarousel } from '../components/cards/EntityCard';
import { TracklistGrid } from '../components/tracklist/TracklistGrid';
import { DEMO_ALBUMS, DEMO_ARTISTS, DEMO_CATEGORIES, DEMO_TRACKS } from '../data/demoCatalog';
import { LiveSearchResult, searchLiveMusic } from '../services/MusicApiService';
import { useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';

const SEARCH_TABS = [
  { id: 'all', label: 'All' },
  { id: 'tracks', label: 'Songs' },
  { id: 'artists', label: 'Artists' },
  { id: 'albums', label: 'Albums' },
  { id: 'playlists', label: 'Playlists' },
];

const QUICK_LANGUAGE_TILES = [
  { id: 'telugu-latest', name: 'Latest Telugu', query: 'telugu latest songs', color: '#c62828', img: DEMO_CATEGORIES[0].imageUrl },
  { id: 'hindi-latest', name: 'Latest Hindi', query: 'hindi latest songs', color: '#ad1457', img: DEMO_CATEGORIES[3].imageUrl },
  { id: 'tamil-latest', name: 'Latest Tamil', query: 'tamil latest songs', color: '#00695c', img: DEMO_CATEGORIES[1].imageUrl },
  { id: 'punjabi-hits', name: 'Punjabi Hits', query: 'punjabi latest songs', color: '#ef6c00', img: DEMO_CATEGORIES[4].imageUrl },
  { id: 'english-pop', name: 'Global Pop', query: 'english pop hits 2025', color: '#1565c0', img: DEMO_CATEGORIES[2].imageUrl },
  { id: 'kpop', name: 'K-Pop', query: 'kpop hits 2025', color: '#6a1b9a', img: DEMO_CATEGORIES[5].imageUrl },
];

export const SearchPage: React.FC = () => {
  const { query, category = 'all' } = useParams<{ query?: string; category?: string }>();
  const navigate = useNavigate();

  const playlists = useLibraryStore((s) => s.playlists);
  const recentSearches = useLibraryStore((s) => s.recentSearches);
  const clearRecentSearches = useLibraryStore((s) => s.clearRecentSearches);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const playContext = usePlayerStore((s) => s.playContext);
  const togglePlay = usePlayerStore((s) => s.togglePlay);

  const decodedQuery = query ? decodeURIComponent(query).trim() : '';
  const [liveResult, setLiveResult] = useState<LiveSearchResult>({ tracks: [], albums: [], artists: [], playlists: [] });
  const [loading, setLoading] = useState(false);

  // Debounced real music API search
  useEffect(() => {
    if (!decodedQuery) {
      setLiveResult({ tracks: [], albums: [], artists: [], playlists: [] });
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      searchLiveMusic(decodedQuery)
        .then((res) => {
          if (!cancelled) {
            setLiveResult(res);
            setLoading(false);
          }
        })
        .catch(() => {
          if (!cancelled) setLoading(false);
        });
    }, 260);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [decodedQuery]);

  // Combine live API results + local demo catalog matches
  const results = useMemo(() => {
    const q = decodedQuery.toLowerCase();
    if (!q) return null;

    const demoTracks = DEMO_TRACKS.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.albumName.toLowerCase().includes(q) ||
        t.artists.some((a) => a.name.toLowerCase().includes(q)) ||
        t.synth.style.toLowerCase().includes(q)
    );
    const demoArtists = DEMO_ARTISTS.filter(
      (a) => a.name.toLowerCase().includes(q) || a.genres.some((g) => g.toLowerCase().includes(q))
    );
    const demoAlbums = DEMO_ALBUMS.filter(
      (al) => al.name.toLowerCase().includes(q) || al.artists.some((a) => a.name.toLowerCase().includes(q))
    );
    const matchedPlaylists = playlists.filter(
      (pl) => pl.name.toLowerCase().includes(q) || pl.description.toLowerCase().includes(q)
    );

    return {
      tracks: [...liveResult.tracks, ...demoTracks],
      artists: [...liveResult.artists, ...demoArtists],
      albums: [...liveResult.albums, ...demoAlbums],
      playlists: [...liveResult.playlists, ...matchedPlaylists],
    };
  }, [decodedQuery, liveResult, playlists]);

  // Browse All landing view when no query
  if (!decodedQuery || !results) {
    return (
      <div style={{ padding: '20px 24px 48px' }}>
        {recentSearches.length > 0 && (
          <section style={{ marginBottom: 28 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>Recent searches</h2>
              <button
                style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-subdued)' }}
                onClick={clearRecentSearches}
              >
                Clear recent
              </button>
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {recentSearches.map((item) => (
                <button
                  key={item}
                  className="chip"
                  onClick={() => navigate(`/search/${encodeURIComponent(item)}`)}
                >
                  <span>{item}</span>
                  <X size={13} opacity={0.6} />
                </button>
              ))}
            </div>
          </section>
        )}

        <h1 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 16px' }}>Explore Languages &amp; Charts</h1>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(195px, 1fr))',
            gap: 16,
            marginBottom: 32,
          }}
        >
          {QUICK_LANGUAGE_TILES.map((tile) => (
            <button
              key={tile.id}
              onClick={() => navigate(`/search/${encodeURIComponent(tile.query)}`)}
              style={{
                backgroundColor: tile.color,
                borderRadius: 8,
                padding: 16,
                height: 135,
                position: 'relative',
                overflow: 'hidden',
                textAlign: 'left',
                display: 'flex',
                alignItems: 'flex-start',
                transition: 'transform 150ms ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'scale(1.02)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'scale(1)';
              }}
            >
              <span style={{ fontSize: 21, fontWeight: 800, color: '#fff', zIndex: 2 }}>{tile.name}</span>
              <img
                src={tile.img}
                alt=""
                style={{
                  width: 88,
                  height: 88,
                  objectFit: 'cover',
                  borderRadius: 4,
                  position: 'absolute',
                  right: -12,
                  bottom: -8,
                  transform: 'rotate(25deg)',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.35)',
                }}
              />
            </button>
          ))}
        </div>

        <h2 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 16px' }}>Browse all</h2>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(195px, 1fr))',
            gap: 16,
          }}
        >
          {DEMO_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              onClick={() => navigate(`/genre/${cat.id}`)}
              style={{
                backgroundColor: cat.color,
                borderRadius: 8,
                padding: 16,
                height: 140,
                position: 'relative',
                overflow: 'hidden',
                textAlign: 'left',
                display: 'flex',
                alignItems: 'flex-start',
                transition: 'transform 150ms ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'scale(1.02)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'scale(1)';
              }}
            >
              <span style={{ fontSize: 22, fontWeight: 800, color: '#fff', zIndex: 2 }}>{cat.name}</span>
              <img
                src={cat.imageUrl}
                alt=""
                style={{
                  width: 92,
                  height: 92,
                  objectFit: 'cover',
                  borderRadius: 4,
                  position: 'absolute',
                  right: -12,
                  bottom: -8,
                  transform: 'rotate(25deg)',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.35)',
                }}
              />
            </button>
          ))}
        </div>
      </div>
    );
  }

  const topTrack = results.tracks[0];
  const topArtist = results.artists[0];
  const nothingFound =
    !loading &&
    results.tracks.length === 0 &&
    results.artists.length === 0 &&
    results.albums.length === 0 &&
    results.playlists.length === 0;

  const trackIds = results.tracks.map((t) => t.id);

  return (
    <div style={{ paddingBottom: 48 }}>
      {/* Category Chips */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '16px 24px',
          position: 'sticky',
          top: 0,
          zIndex: 5,
          backgroundColor: 'rgba(18,18,18,0.92)',
        }}
      >
        <div style={{ display: 'flex', gap: 8, overflowX: 'auto' }}>
          {SEARCH_TABS.map((tab) => (
            <button
              key={tab.id}
              className={`chip ${category === tab.id ? 'selected' : ''}`}
              onClick={() =>
                navigate(
                  tab.id === 'all'
                    ? `/search/${encodeURIComponent(decodedQuery)}`
                    : `/search/${encodeURIComponent(decodedQuery)}/${tab.id}`
                )
              }
            >
              {tab.label}
            </button>
          ))}
        </div>
        {loading && <span style={{ fontSize: 12, color: '#1ed760', fontWeight: 600 }}>Fetching live songs...</span>}
      </div>

      {nothingFound ? (
        <div style={{ textAlign: 'center', padding: '72px 24px' }}>
          <h2 style={{ fontSize: 24, marginBottom: 8 }}>No results found for "{decodedQuery}"</h2>
          <p style={{ color: 'var(--text-subdued)', fontSize: 14 }}>
            Try searching for "Telugu latest songs", "Anirudh", "Arijit Singh", or "Taylor Swift".
          </p>
        </div>
      ) : (
        <>
          {category === 'all' && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
                gap: 24,
                padding: '0 24px 28px',
              }}
            >
              {/* Top Result Card (Prefer Top Track when searching songs, else Artist) */}
              {(topTrack || topArtist) && (
                <div>
                  <h2 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 14px' }}>Top result</h2>
                  {topTrack ? (
                    <div
                      onClick={() => navigate(`/track/${topTrack.id}`)}
                      style={{
                        backgroundColor: '#181818',
                        borderRadius: 8,
                        padding: 20,
                        position: 'relative',
                        cursor: 'pointer',
                        transition: 'background-color 200ms',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.backgroundColor = '#282828';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.backgroundColor = '#181818';
                      }}
                    >
                      <img
                        src={topTrack.images[0]?.url}
                        alt={topTrack.name}
                        style={{ width: 92, height: 92, borderRadius: 6, objectFit: 'cover', marginBottom: 16 }}
                      />
                      <div style={{ fontSize: 26, fontWeight: 800, marginBottom: 6 }}>{topTrack.name}</div>
                      <div style={{ fontSize: 14, color: 'var(--text-subdued)' }}>
                        Song • {topTrack.artists.map((a) => a.name).join(', ')}
                      </div>
                      <button
                        className="encore-btn encore-btn-green"
                        style={{ position: 'absolute', right: 20, bottom: 20, width: 48, height: 48 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (currentTrackId === topTrack.id) togglePlay();
                          else playTrack(topTrack.id, trackIds, `spotify:search:${decodedQuery}`, `Search: ${decodedQuery}`);
                        }}
                        aria-label={`Play ${topTrack.name}`}
                      >
                        {isPlaying && currentTrackId === topTrack.id ? (
                          <Pause size={22} fill="#000" />
                        ) : (
                          <Play size={22} fill="#000" style={{ marginLeft: 2 }} />
                        )}
                      </button>
                    </div>
                  ) : (
                    topArtist && (
                      <div
                        onClick={() => navigate(`/artist/${topArtist.id}`)}
                        style={{
                          backgroundColor: '#181818',
                          borderRadius: 8,
                          padding: 20,
                          position: 'relative',
                          cursor: 'pointer',
                        }}
                      >
                        <img
                          src={topArtist.images[0]?.url}
                          alt={topArtist.name}
                          style={{ width: 92, height: 92, borderRadius: '50%', objectFit: 'cover', marginBottom: 16 }}
                        />
                        <div style={{ fontSize: 28, fontWeight: 800, marginBottom: 6 }}>{topArtist.name}</div>
                        <span style={{ fontSize: 13, fontWeight: 700, background: 'rgba(0,0,0,0.4)', padding: '4px 10px', borderRadius: 9999 }}>
                          Artist
                        </span>
                      </div>
                    )
                  )}
                </div>
              )}

              {/* Top 4 Songs */}
              {results.tracks.length > 0 && (
                <div>
                  <h2 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 14px' }}>Songs</h2>
                  <TracklistGrid
                    tracks={results.tracks.slice(0, 4)}
                    variant="album"
                    contextUri={`spotify:search:${decodedQuery}`}
                    contextName={`Search: ${decodedQuery}`}
                    showHeader={false}
                  />
                </div>
              )}
            </div>
          )}

          {/* Full Songs Table on All (below top block) or Tracks tab */}
          {results.tracks.length > (category === 'all' ? 4 : 0) && (category === 'all' || category === 'tracks') && (
            <div style={{ padding: '0 24px 28px' }}>
              {category === 'all' && <h2 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 12px' }}>All matching songs</h2>}
              <TracklistGrid
                tracks={category === 'all' ? results.tracks : results.tracks}
                variant="playlist"
                contextUri={`spotify:search:${decodedQuery}`}
                contextName={`Search: ${decodedQuery}`}
              />
            </div>
          )}

          {(category === 'all' || category === 'artists') && results.artists.length > 0 && (
            <ShelfCarousel title="Artists">
              {results.artists.map((art) => (
                <EntityCard
                  key={art.id}
                  title={art.name}
                  subtitle="Artist"
                  imageUrl={art.images[0]?.url || ''}
                  round
                  contextUri={art.uri}
                  onClick={() => navigate(`/artist/${art.id}`)}
                  onPlayClick={() => {
                    const artTracks = results.tracks.filter((t) => t.artists.some((a) => a.id === art.id)).map((t) => t.id);
                    if (artTracks.length > 0) playContext(artTracks, art.uri, art.name);
                  }}
                />
              ))}
            </ShelfCarousel>
          )}

          {(category === 'all' || category === 'albums') && results.albums.length > 0 && (
            <ShelfCarousel title="Albums">
              {results.albums.map((alb) => (
                <EntityCard
                  key={alb.id}
                  title={alb.name}
                  subtitle={`${alb.release_date.slice(0, 4)} • ${alb.artists.map((a) => a.name).join(', ')}`}
                  imageUrl={alb.images[0]?.url || ''}
                  contextUri={alb.uri}
                  onClick={() => navigate(`/album/${alb.id}`)}
                  onPlayClick={() => navigate(`/album/${alb.id}`)}
                />
              ))}
            </ShelfCarousel>
          )}

          {(category === 'all' || category === 'playlists') && results.playlists.length > 0 && (
            <ShelfCarousel title="Playlists">
              {results.playlists.map((pl) => (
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
          )}
        </>
      )}
    </div>
  );
};
