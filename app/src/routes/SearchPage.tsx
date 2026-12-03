import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Pause, Play, X } from 'lucide-react';
import { BentoItemData, BentoSection, ViewModeToggle } from '../components/cards/EntityCard';
import { TracklistGrid } from '../components/tracklist/TracklistGrid';
import { BROWSE_CATEGORIES } from '../data/browseCategories';
import { AITrackCard, LiveSearchResult, recallHistoryPrefix, searchLiveMusic } from '../services/MusicApiService';
import { useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { useUIStore } from '../store/useUIStore';
import { makeCoverSvg } from '../utils/artwork';

const SEARCH_TABS = [
  { id: 'all', label: 'All' },
  { id: 'tracks', label: 'Songs' },
  { id: 'artists', label: 'Artists' },
  { id: 'albums', label: 'Albums' },
  { id: 'playlists', label: 'Playlists' },
];

const QUICK_LANGUAGE_TILES = [
  { id: 'telugu-latest', name: 'Latest Telugu', query: 'telugu latest songs', color: '#6d2932', img: makeCoverSvg('Latest Telugu', 'Tollywood', '#6d2932', '#141418', '#dfa750', 'wave') },
  { id: 'hindi-latest', name: 'Latest Hindi', query: 'hindi latest songs', color: '#6b2b4a', img: makeCoverSvg('Latest Hindi', 'Bollywood', '#6b2b4a', '#141418', '#efc278', 'prism') },
  { id: 'tamil-latest', name: 'Latest Tamil', query: 'tamil latest songs', color: '#214e4a', img: makeCoverSvg('Latest Tamil', 'Kollywood', '#214e4a', '#121518', '#5eead4', 'vinyl') },
  { id: 'punjabi-hits', name: 'Punjabi Hits', query: 'punjabi latest songs', color: '#7a4b25', img: makeCoverSvg('Punjabi Hits', 'Trending', '#7a4b25', '#151210', '#f59e0b', 'orb') },
  { id: 'english-pop', name: 'Global Pop', query: 'english pop hits 2025', color: '#274060', img: makeCoverSvg('Global Pop', 'World Charts', '#274060', '#121418', '#f4f1ea', 'grid') },
  { id: 'kpop', name: 'K-Pop', query: 'kpop hits 2025', color: '#492e5a', img: makeCoverSvg('K-Pop', 'Seoul Wave', '#492e5a', '#141218', '#c084fc', 'orb') },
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
  const contentViewMode = useUIStore((s) => s.contentViewMode);

  const decodedQuery = query ? decodeURIComponent(query).trim() : '';
  const [liveResult, setLiveResult] = useState<LiveSearchResult>({ tracks: [], albums: [], artists: [], playlists: [] });
  const [historyHits, setHistoryHits] = useState<AITrackCard[]>([]);
  const [loading, setLoading] = useState(false);

  // Instant History Search recall (surfaces songs played last night / seconds ago from 2-3 letters)
  useEffect(() => {
    if (decodedQuery.length < 2) {
      setHistoryHits([]);
      return;
    }
    let alive = true;
    void recallHistoryPrefix(decodedQuery).then((items) => {
      if (alive) setHistoryHits(items);
    });
    return () => {
      alive = false;
    };
  }, [decodedQuery]);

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

  // Combine live API results + user playlists
  const results = useMemo(() => {
    const q = decodedQuery.toLowerCase();
    if (!q) return null;

    const matchedPlaylists = playlists.filter(
      (pl) => pl.name.toLowerCase().includes(q) || pl.description.toLowerCase().includes(q)
    );

    return {
      tracks: liveResult.tracks,
      artists: liveResult.artists,
      albums: liveResult.albums,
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

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, margin: '0 0 16px' }}>
          <div>
            <div className="shelf-eyebrow">EXPLORE CHANNELS</div>
            <h1 style={{ fontSize: 24, fontWeight: 800, margin: 0 }}>Explore Languages &amp; Charts</h1>
          </div>
          <ViewModeToggle />
        </div>
        <div
          className={contentViewMode === 'list' ? 'view-list-stack' : 'bento-grid'}
          style={contentViewMode === 'list' ? { padding: 0, marginBottom: 32 } : { padding: 0, marginBottom: 32 }}
        >
          {QUICK_LANGUAGE_TILES.map((tile, idx) =>
            contentViewMode === 'list' ? (
              <button
                key={tile.id}
                className="view-list-row"
                onClick={() => navigate(`/search/${encodeURIComponent(tile.query)}`)}
                style={{ width: '100%', textAlign: 'left' }}
              >
                <img src={tile.img} alt="" style={{ width: 46, height: 46, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }} />
                <span style={{ fontSize: 15, fontWeight: 700, color: '#fff', flex: 1 }}>{tile.name}</span>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#efc278' }}>Explore</span>
              </button>
            ) : (
              <button
                key={tile.id}
                className={`bento-card ${idx === 0 ? 'bento-span-hero' : idx === 1 ? 'bento-span-wide' : 'bento-span-tile'}`}
                onClick={() => navigate(`/search/${encodeURIComponent(tile.query)}`)}
                style={{
                  background: `linear-gradient(145deg, ${tile.color}cc 0%, rgba(16, 16, 19, 0.94) 100%)`,
                  padding: 16,
                  textAlign: 'left',
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'flex-start',
                }}
              >
                <span style={{ fontSize: idx === 0 ? 22 : 17, fontWeight: 800, color: '#fff', zIndex: 2 }}>{tile.name}</span>
                <img
                  src={tile.img}
                  alt=""
                  style={{
                    width: idx === 0 ? 112 : 76,
                    height: idx === 0 ? 112 : 76,
                    objectFit: 'cover',
                    borderRadius: 8,
                    position: 'absolute',
                    right: -10,
                    bottom: -8,
                    transform: 'rotate(22deg)',
                    boxShadow: '0 6px 16px rgba(0,0,0,0.45)',
                  }}
                />
              </button>
            )
          )}
        </div>

        <div style={{ margin: '0 0 16px' }}>
          <div className="shelf-eyebrow">MOODS &amp; GENRES</div>
          <h2 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>Browse all</h2>
        </div>
        <div
          className={contentViewMode === 'list' ? 'view-list-stack' : 'bento-grid'}
          style={{ padding: 0 }}
        >
          {BROWSE_CATEGORIES.map((cat, idx) =>
            contentViewMode === 'list' ? (
              <button
                key={cat.id}
                className="view-list-row"
                onClick={() => navigate(`/search/${encodeURIComponent(cat.query)}`)}
                style={{ width: '100%', textAlign: 'left' }}
              >
                <img src={cat.imageUrl} alt="" style={{ width: 46, height: 46, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }} />
                <span style={{ fontSize: 15, fontWeight: 700, color: '#fff', flex: 1 }}>{cat.name}</span>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#efc278' }}>Genre</span>
              </button>
            ) : (
              <button
                key={cat.id}
                className={`bento-card ${idx === 0 ? 'bento-span-hero' : idx === 1 || idx >= 4 ? 'bento-span-wide' : 'bento-span-tile'}`}
                onClick={() => navigate(`/search/${encodeURIComponent(cat.query)}`)}
                style={{
                  background: `linear-gradient(145deg, ${cat.color}cc 0%, rgba(16, 16, 19, 0.94) 100%)`,
                  padding: 16,
                  textAlign: 'left',
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'flex-start',
                }}
              >
                <span style={{ fontSize: idx === 0 ? 22 : 17, fontWeight: 800, color: '#fff', zIndex: 2 }}>{cat.name}</span>
                <img
                  src={cat.imageUrl}
                  alt=""
                  style={{
                    width: idx === 0 ? 112 : 78,
                    height: idx === 0 ? 112 : 78,
                    objectFit: 'cover',
                    borderRadius: 8,
                    position: 'absolute',
                    right: -10,
                    bottom: -8,
                    transform: 'rotate(22deg)',
                    boxShadow: '0 6px 16px rgba(0,0,0,0.45)',
                  }}
                />
              </button>
            )
          )}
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
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {loading && <span style={{ fontSize: 12, color: '#efc278', fontWeight: 600 }}>Fetching live songs...</span>}
          <ViewModeToggle />
        </div>
      </div>

      {/* History Search Instant Recall (from SQL + Vector memory) */}
      {historyHits.length > 0 && (
        <div style={{ padding: '4px 24px 16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <span
              style={{
                fontSize: 11,
                fontWeight: 800,
                padding: '2px 8px',
                borderRadius: 999,
                background: 'var(--verve-accent-soft, rgba(223, 167, 80, 0.14))',
                color: '#efc278',
                border: '1px solid var(--verve-accent-border, rgba(223, 167, 80, 0.42))',
              }}
            >
              Recently Played
            </span>
            <span style={{ fontSize: 13, fontWeight: 700, color: '#e5e7eb' }}>
              Songs you heard matching &ldquo;{decodedQuery}&rdquo;
            </span>
          </div>
          <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 4 }}>
            {historyHits.map((ht) => (
              <button
                key={ht.id}
                className="quick-glass-card"
                onClick={() =>
                  playTrack(
                    ht.id,
                    historyHits.map((x) => x.id),
                    'verve:history-recall',
                    'History Search Recall'
                  )
                }
                style={{ minWidth: 230, maxWidth: 260, flexShrink: 0, textAlign: 'left' }}
              >
                <img
                  src={ht.images?.[0]?.url || '/verve-icon.svg'}
                  alt=""
                  style={{ width: 56, height: 56, objectFit: 'cover', flexShrink: 0 }}
                />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {ht.name}
                  </div>
                  <div style={{ fontSize: 11, color: '#efc278', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {ht.reason || (ht.played_label ? `Played ${ht.played_label}` : 'In listening history')}
                  </div>
                </div>
                <Play size={14} color="#dfa750" fill="#dfa750" />
              </button>
            ))}
          </div>
        </div>
      )}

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
                    allowGridMode={false}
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
            <BentoSection
              eyebrow="MATCHING ARTISTS"
              title="Artists"
              testId="bento-search-artists"
              items={results.artists.slice(0, 6).map((art): BentoItemData => ({
                id: art.id,
                title: art.name,
                subtitle: 'Artist',
                imageUrl: art.images[0]?.url || '',
                badge: 'Artist',
                round: true,
                contextUri: art.uri,
                onClick: () => navigate(`/artist/${art.id}`),
                onPlayClick: () => {
                  const artTracks = results.tracks.filter((t) => t.artists.some((a) => a.id === art.id)).map((t) => t.id);
                  if (artTracks.length > 0) playContext(artTracks, art.uri, art.name);
                },
              }))}
            />
          )}

          {(category === 'all' || category === 'albums') && results.albums.length > 0 && (
            <BentoSection
              eyebrow="MATCHING ALBUMS"
              title="Albums"
              testId="bento-search-albums"
              items={results.albums.slice(0, 6).map((alb): BentoItemData => ({
                id: alb.id,
                title: alb.name,
                subtitle: `${alb.release_date.slice(0, 4)} • ${alb.artists.map((a) => a.name).join(', ')}`,
                imageUrl: alb.images[0]?.url || '',
                badge: alb.album_type,
                contextUri: alb.uri,
                onClick: () => navigate(`/album/${alb.id}`),
                onPlayClick: () => navigate(`/album/${alb.id}`),
              }))}
            />
          )}

          {(category === 'all' || category === 'playlists') && results.playlists.length > 0 && (
            <BentoSection
              eyebrow="MATCHING PLAYLISTS"
              title="Playlists"
              testId="bento-search-playlists"
              items={results.playlists.slice(0, 6).map((pl): BentoItemData => ({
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
          )}
        </>
      )}
    </div>
  );
};
