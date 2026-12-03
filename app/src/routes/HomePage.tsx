import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Pause, Play } from 'lucide-react';
import { BentoItemData, BentoSection, EntityCard, ShelfCarousel, ViewModeToggle } from '../components/cards/EntityCard';
import { fetchHomeLiveFeeds, HomeLiveFeed } from '../services/MusicApiService';
import { useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { useUIStore } from '../store/useUIStore';

const CHIPS = ['All', 'Telugu', 'Hindi', 'Tamil', 'English'];

export const HomePage: React.FC = () => {
  const navigate = useNavigate();
  const playlists = useLibraryStore((s) => s.playlists);
  const activeHomeChip = useUIStore((s) => s.activeHomeChip);
  const setActiveHomeChip = useUIStore((s) => s.setActiveHomeChip);

  const currentContextUri = usePlayerStore((s) => s.contextUri);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playContext = usePlayerStore((s) => s.playContext);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlay = usePlayerStore((s) => s.togglePlay);

  const [heroTint, setHeroTint] = useState('#1f3b2c');
  const [liveFeeds, setLiveFeeds] = useState<HomeLiveFeed | null>(null);
  const [loadingFeeds, setLoadingFeeds] = useState(true);

  useEffect(() => {
    let alive = true;
    fetchHomeLiveFeeds()
      .then((feeds) => {
        if (alive) {
          setLiveFeeds(feeds);
          setLoadingFeeds(false);
        }
      })
      .catch(() => {
        if (alive) setLoadingFeeds(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  const showTelugu = activeHomeChip === 'All' || activeHomeChip === 'Telugu';
  const showHindi = activeHomeChip === 'All' || activeHomeChip === 'Hindi';
  const showTamil = activeHomeChip === 'All' || activeHomeChip === 'Tamil';
  const showEnglish = activeHomeChip === 'All' || activeHomeChip === 'English';

  const quickLiveTracks = liveFeeds
    ? [...(liveFeeds.teluguLatest || []), ...(liveFeeds.hindiLatest || []), ...(liveFeeds.globalHits || [])].slice(0, 6)
    : [];

  return (
    <div
      style={{
        background: `linear-gradient(180deg, ${heroTint}38 0%, transparent 320px)`,
        transition: 'background 500ms ease',
        paddingBottom: 48,
      }}
    >
      {/* Top Filter Chips & View Mode Switcher */}
      <div
        className="glass-sticky-bar home-chips-bar"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          padding: '14px 24px 12px',
          position: 'sticky',
          top: 0,
          zIndex: 5,
        }}
      >
        <div style={{ display: 'flex', gap: 8, overflowX: 'auto', scrollbarWidth: 'none' }}>
          {CHIPS.map((c) => (
            <button
              key={c}
              className={`chip ${activeHomeChip === c ? 'selected' : ''}`}
              onClick={() => setActiveHomeChip(c)}
            >
              {c}
            </button>
          ))}
        </div>
        <ViewModeToggle />
      </div>

      {/* Quick Shortcuts Grid */}
      <div className="home-quick-wrap" style={{ padding: '10px 24px 28px' }}>
        <div className="shelf-eyebrow">JUMP BACK IN</div>
        <h1 className="home-greeting-title" style={{ fontSize: 28, fontWeight: 800, margin: '0 0 16px', letterSpacing: '-0.03em' }}>{greeting}</h1>
        <div
          className="home-quick-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))',
            gap: 10,
          }}
        >
          {playlists.length > 0
            ? playlists.slice(0, 6).map((pl) => {
                const active = isPlaying && currentContextUri === pl.uri;
                return (
                  <div
                    key={pl.id}
                    className="quick-glass-card"
                    onClick={() => navigate(`/playlist/${pl.id}`)}
                    onMouseEnter={() => setHeroTint(pl.accentColor)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') navigate(`/playlist/${pl.id}`);
                    }}
                  >
                    <img src={pl.images[0]?.url} alt="" className="home-quick-img" style={{ width: 56, height: 56, objectFit: 'cover', flexShrink: 0 }} />
                    <span className="home-quick-title" style={{ fontWeight: 700, fontSize: 14, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {pl.name}
                    </span>
                    <button
                      className="encore-btn encore-btn-green home-quick-play"
                      aria-label={active ? `Pause ${pl.name}` : `Play ${pl.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (active) togglePlay();
                        else playContext(pl.trackIds, pl.uri, pl.name);
                      }}
                      style={{ width: 38, height: 38, flexShrink: 0, boxShadow: '0 4px 10px rgba(0,0,0,0.4)' }}
                    >
                      {active ? <Pause size={16} fill="#000" /> : <Play size={16} fill="#000" style={{ marginLeft: 2 }} />}
                    </button>
                  </div>
                );
              })
            : quickLiveTracks.map((t) => {
                const active = isPlaying && currentContextUri === t.uri;
                return (
                  <div
                    key={t.id}
                    className="quick-glass-card"
                    onClick={() => navigate(`/track/${t.id}`)}
                    onMouseEnter={() => setHeroTint(t.accentColor || '#dfa750')}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') navigate(`/track/${t.id}`);
                    }}
                  >
                    <img src={t.images[0]?.url} alt="" className="home-quick-img" style={{ width: 56, height: 56, objectFit: 'cover', flexShrink: 0 }} />
                    <span className="home-quick-title" style={{ fontWeight: 700, fontSize: 14, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {t.name}
                    </span>
                    <button
                      className="encore-btn encore-btn-green home-quick-play"
                      aria-label={active ? `Pause ${t.name}` : `Play ${t.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (active) togglePlay();
                        else playTrack(t.id, quickLiveTracks.map((x) => x.id), 'spotify:feed:quick-picks', 'Jump Back In');
                      }}
                      style={{ width: 38, height: 38, flexShrink: 0, boxShadow: '0 4px 10px rgba(0,0,0,0.4)' }}
                    >
                      {active ? <Pause size={16} fill="#000" /> : <Play size={16} fill="#000" style={{ marginLeft: 2 }} />}
                    </button>
                  </div>
                );
              })}
        </div>
      </div>

      {/* Live Regional & Global Shelves */}
      {loadingFeeds && (
        <div style={{ padding: '0 24px 24px', color: 'var(--text-subdued)', fontSize: 14 }}>
          Loading live Telugu, Hindi, Tamil &amp; Global music feeds...
        </div>
      )}

      {showTelugu && liveFeeds && liveFeeds.teluguLatest.length > 0 && (
        <ShelfCarousel
          eyebrow="NEW IN TELUGU"
          title="Latest Telugu Songs"
          onShowAll={() => navigate(`/search/${encodeURIComponent('telugu latest songs')}`)}
          listItems={liveFeeds.teluguLatest.map((t): BentoItemData => ({
            id: t.id,
            title: t.name,
            subtitle: `${t.artists.map((a) => a.name).join(', ')}${t.releaseDate ? ` • ${t.releaseDate.slice(0, 4)}` : ''}`,
            imageUrl: t.images[0]?.url || '',
            badge: 'Telugu',
            contextUri: t.uri,
            onClick: () => navigate(`/track/${t.id}`),
            onPlayClick: () =>
              playTrack(t.id, liveFeeds.teluguLatest.map((x) => x.id), 'spotify:feed:telugu-latest', 'Latest Telugu Songs'),
          }))}
        >
          {liveFeeds.teluguLatest.map((t) => (
            <EntityCard
              key={t.id}
              title={t.name}
              subtitle={`${t.artists.map((a) => a.name).join(', ')}${t.releaseDate ? ` • ${t.releaseDate.slice(0, 4)}` : ''}`}
              imageUrl={t.images[0]?.url || ''}
              contextUri={t.uri}
              onClick={() => navigate(`/track/${t.id}`)}
              onPlayClick={() =>
                playTrack(
                  t.id,
                  liveFeeds.teluguLatest.map((x) => x.id),
                  'spotify:feed:telugu-latest',
                  'Latest Telugu Songs'
                )
              }
            />
          ))}
        </ShelfCarousel>
      )}

      {showHindi && liveFeeds && liveFeeds.hindiLatest.length > 0 && (
        <ShelfCarousel
          eyebrow="BOLLYWOOD & HINDI"
          title="Latest Hindi & Bollywood"
          onShowAll={() => navigate(`/search/${encodeURIComponent('hindi latest songs')}`)}
          listItems={liveFeeds.hindiLatest.map((t): BentoItemData => ({
            id: t.id,
            title: t.name,
            subtitle: t.artists.map((a) => a.name).join(', '),
            imageUrl: t.images[0]?.url || '',
            badge: 'Hindi',
            contextUri: t.uri,
            onClick: () => navigate(`/track/${t.id}`),
            onPlayClick: () =>
              playTrack(t.id, liveFeeds.hindiLatest.map((x) => x.id), 'spotify:feed:hindi-latest', 'Latest Hindi & Bollywood'),
          }))}
        >
          {liveFeeds.hindiLatest.map((t) => (
            <EntityCard
              key={t.id}
              title={t.name}
              subtitle={t.artists.map((a) => a.name).join(', ')}
              imageUrl={t.images[0]?.url || ''}
              contextUri={t.uri}
              onClick={() => navigate(`/track/${t.id}`)}
              onPlayClick={() =>
                playTrack(
                  t.id,
                  liveFeeds.hindiLatest.map((x) => x.id),
                  'spotify:feed:hindi-latest',
                  'Latest Hindi & Bollywood'
                )
              }
            />
          ))}
        </ShelfCarousel>
      )}

      {showTamil && liveFeeds && liveFeeds.tamilLatest.length > 0 && (
        <ShelfCarousel
          eyebrow="TAMIL CHARTS"
          title="Latest Tamil Hits"
          onShowAll={() => navigate(`/search/${encodeURIComponent('tamil latest songs')}`)}
          listItems={liveFeeds.tamilLatest.map((t): BentoItemData => ({
            id: t.id,
            title: t.name,
            subtitle: t.artists.map((a) => a.name).join(', '),
            imageUrl: t.images[0]?.url || '',
            badge: 'Tamil',
            contextUri: t.uri,
            onClick: () => navigate(`/track/${t.id}`),
            onPlayClick: () =>
              playTrack(t.id, liveFeeds.tamilLatest.map((x) => x.id), 'spotify:feed:tamil-latest', 'Latest Tamil Hits'),
          }))}
        >
          {liveFeeds.tamilLatest.map((t) => (
            <EntityCard
              key={t.id}
              title={t.name}
              subtitle={t.artists.map((a) => a.name).join(', ')}
              imageUrl={t.images[0]?.url || ''}
              contextUri={t.uri}
              onClick={() => navigate(`/track/${t.id}`)}
              onPlayClick={() =>
                playTrack(
                  t.id,
                  liveFeeds.tamilLatest.map((x) => x.id),
                  'spotify:feed:tamil-latest',
                  'Latest Tamil Hits'
                )
              }
            />
          ))}
        </ShelfCarousel>
      )}

      {showEnglish && liveFeeds && liveFeeds.globalHits.length > 0 && (
        <ShelfCarousel
          eyebrow="GLOBAL CHARTS"
          title="Global Pop Hits"
          onShowAll={() => navigate(`/search/${encodeURIComponent('english pop hits 2025')}`)}
          listItems={liveFeeds.globalHits.map((t): BentoItemData => ({
            id: t.id,
            title: t.name,
            subtitle: t.artists.map((a) => a.name).join(', '),
            imageUrl: t.images[0]?.url || '',
            badge: 'Global',
            contextUri: t.uri,
            onClick: () => navigate(`/track/${t.id}`),
            onPlayClick: () =>
              playTrack(t.id, liveFeeds.globalHits.map((x) => x.id), 'spotify:feed:global-hits', 'Global Pop Hits'),
          }))}
        >
          {liveFeeds.globalHits.map((t) => (
            <EntityCard
              key={t.id}
              title={t.name}
              subtitle={t.artists.map((a) => a.name).join(', ')}
              imageUrl={t.images[0]?.url || ''}
              contextUri={t.uri}
              onClick={() => navigate(`/track/${t.id}`)}
              onPlayClick={() =>
                playTrack(
                  t.id,
                  liveFeeds.globalHits.map((x) => x.id),
                  'spotify:feed:global-hits',
                  'Global Pop Hits'
                )
              }
            />
          ))}
        </ShelfCarousel>
      )}

      {showTelugu && liveFeeds && liveFeeds.topArtists && liveFeeds.topArtists.length > 0 && (
        <ShelfCarousel
          eyebrow="TRENDING ARTISTS"
          title="Top Artists in India"
          onShowAll={() => navigate('/search')}
          listItems={liveFeeds.topArtists.map((art): BentoItemData => ({
            id: art.id,
            title: art.name,
            subtitle: 'Artist',
            imageUrl: art.images[0]?.url || '',
            badge: 'Artist',
            round: true,
            contextUri: art.uri,
            onClick: () => navigate(`/artist/${art.id}`),
            onPlayClick: () => navigate(`/artist/${art.id}`),
          }))}
        >
          {liveFeeds.topArtists.map((art) => (
            <EntityCard
              key={art.id}
              title={art.name}
              subtitle="Artist"
              imageUrl={art.images[0]?.url || ''}
              round
              contextUri={art.uri}
              onClick={() => navigate(`/artist/${art.id}`)}
              onPlayClick={() => navigate(`/artist/${art.id}`)}
            />
          ))}
        </ShelfCarousel>
      )}

      {showTelugu && liveFeeds && liveFeeds.featuredPlaylists && liveFeeds.featuredPlaylists.length > 0 && (
        <BentoSection
          eyebrow="CURATED COLLECTIONS"
          title="Featured Live Playlists"
          onShowAll={() => navigate('/search')}
          testId="bento-live-playlists"
          items={liveFeeds.featuredPlaylists.slice(0, 6).map((pl): BentoItemData => ({
            id: pl.id,
            title: pl.name,
            subtitle: pl.description,
            imageUrl: pl.images[0]?.url || '',
            badge: 'Playlist',
            contextUri: pl.uri,
            onClick: () => navigate(`/playlist/${pl.id}`),
            onPlayClick: () => navigate(`/playlist/${pl.id}`),
          }))}
        />
      )}

      {/* User's Saved & Imported Collections */}
      {playlists.length > 0 && (
        <BentoSection
          eyebrow="YOUR MIXES"
          title="Made For You"
          onShowAll={() => navigate('/collection/playlists')}
          testId="bento-made-for-you"
          items={playlists.slice(0, 6).map((pl): BentoItemData => ({
            id: pl.id,
            title: pl.name,
            subtitle: pl.description,
            imageUrl: pl.images[0]?.url || '',
            badge: pl.isUserCreated ? 'Your Playlist' : 'Playlist',
            contextUri: pl.uri,
            onClick: () => navigate(`/playlist/${pl.id}`),
            onPlayClick: () => playContext(pl.trackIds, pl.uri, pl.name),
          }))}
        />
      )}

      {/* Footer */}
      <footer
        style={{
          padding: '24px 24px 0',
          borderTop: '1px solid rgba(255,255,255,0.08)',
          margin: '24px 24px 0',
          display: 'flex',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 16,
          fontSize: 13,
          color: 'var(--text-subdued)',
        }}
      >
        <span>Verve — Music, Elevated • FastAPI + Full-Length Audio</span>
        <span>Search any language: Telugu, Hindi, Tamil, English, Punjabi, K-Pop...</span>
      </footer>
    </div>
  );
};
