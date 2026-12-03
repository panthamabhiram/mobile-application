import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  ChevronUp,
  Compass,
  Disc3,
  Heart,
  Mic2,
  Pause,
  Play,
  Sparkles,
} from 'lucide-react';
import { fetchHomeLiveFeeds } from '../services/MusicApiService';
import { useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { useUIStore } from '../store/useUIStore';
import { TrackObject } from '../types/spotify';

export const ExploreFeedPage: React.FC = () => {
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement>(null);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlay = usePlayerStore((s) => s.togglePlay);

  const likedTrackIds = useLibraryStore((s) => s.likedTrackIds);
  const toggleLikeTrack = useLibraryStore((s) => s.toggleLikeTrack);

  const openPlayerPopup = useUIStore((s) => s.openPlayerPopup);
  const toggleRightPanel = useUIStore((s) => s.toggleRightPanel);
  const showToast = useUIStore((s) => s.showToast);

  const [feedTracks, setFeedTracks] = useState<TrackObject[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    let alive = true;
    void fetchHomeLiveFeeds()
      .then((feeds) => {
        if (!alive) return;
        const raw = [
          ...(feeds.teluguLatest || []),
          ...(feeds.hindiLatest || []),
          ...(feeds.tamilLatest || []),
          ...(feeds.globalHits || []),
        ];
        const deduped: TrackObject[] = [];
        const seen = new Set<string>();
        for (const t of raw) {
          if (!t?.id || seen.has(t.id)) continue;
          seen.add(t.id);
          deduped.push(t);
        }
        if (deduped.length > 0) setFeedTracks(deduped.slice(0, 28));
        setLoading(false);
      })
      .catch(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const feedIds = useMemo(() => feedTracks.map((t) => t.id), [feedTracks]);

  const scrollToSlide = (idx: number) => {
    const el = containerRef.current;
    if (!el || feedTracks.length === 0) return;
    const bounded = Math.max(0, Math.min(feedTracks.length - 1, idx));
    const slideEl = el.children[bounded] as HTMLElement | undefined;
    slideEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // Detect centered slide during TikTok-style vertical swipe scrolling
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    const slides = Array.from(root.querySelectorAll<HTMLElement>('[data-explore-index]'));
    if (slides.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            const idx = Number((entry.target as HTMLElement).dataset.exploreIndex || '0');
            setActiveIndex(idx);
          }
        }
      },
      { root, threshold: [0.6] }
    );
    slides.forEach((s) => observer.observe(s));
    return () => observer.disconnect();
  }, [feedTracks.length]);

  // If user is already playing inside Explore, swiping seamlessly advances the song
  useEffect(() => {
    const targetTrack = feedTracks[activeIndex];
    if (!targetTrack || !isPlaying) return;
    if (currentTrackId && feedIds.includes(currentTrackId) && currentTrackId !== targetTrack.id) {
      playTrack(targetTrack.id, feedIds, 'verve:explore-swipe', 'Explore Feed');
    }
  }, [activeIndex, feedTracks, feedIds, isPlaying, currentTrackId, playTrack]);

  // ArrowUp / ArrowDown swipe support
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        scrollToSlide(activeIndex + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        scrollToSlide(activeIndex - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div
      ref={containerRef}
      className="explore-swipe-feed"
      data-testid="explore-swipe-feed"
      aria-label="Swipeable Music Discovery Feed"
    >
      {feedTracks.length === 0 && (
        <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-subdued)', fontSize: 14 }}>
          {loading ? 'Loading live music discovery feed...' : 'Live discovery feed is currently unavailable.'}
        </div>
      )}
      {feedTracks.map((track, idx) => {
        const isCurrent = currentTrackId === track.id;
        const isTrackPlaying = isCurrent && isPlaying;
        const isLiked = likedTrackIds.includes(track.id);
        const accent = track.accentColor || '#8c6633';

        return (
          <section
            key={track.id}
            data-explore-index={idx}
            className="explore-swipe-slide"
            style={{
              background: `radial-gradient(circle at 50% 34%, ${accent}38 0%, rgba(14, 14, 17, 0.94) 64%, rgba(9, 9, 11, 0.99) 100%)`,
            }}
          >
            {/* Top Discovery Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', zIndex: 3 }}>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '5px 12px',
                  borderRadius: 999,
                  background: 'rgba(16, 16, 19, 0.78)',
                  backdropFilter: 'blur(16px)',
                  border: '1px solid rgba(255,255,255,0.18)',
                  fontSize: 12,
                  fontWeight: 700,
                  color: '#fff',
                }}
              >
                <Compass size={14} color="#efc278" />
                <span>{track.genre || 'Discover Music'}</span>
              </div>
              <div
                style={{
                  fontSize: 11.5,
                  fontWeight: 800,
                  padding: '4px 10px',
                  borderRadius: 999,
                  background: 'rgba(255,255,255,0.1)',
                  color: 'rgba(255,255,255,0.85)',
                }}
              >
                {idx + 1} / {feedTracks.length}
              </div>
            </div>

            {/* Center Artwork Stage + Right TikTok Action Rail */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 18,
                flex: 1,
                minHeight: 0,
                padding: '16px 0',
              }}
            >
              {/* Artwork Stage (Click to Play / Pause) */}
              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  minWidth: 0,
                }}
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (isCurrent) togglePlay();
                    else playTrack(track.id, feedIds, 'verve:explore-swipe', 'Explore Feed');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      if (isCurrent) togglePlay();
                      else playTrack(track.id, feedIds, 'verve:explore-swipe', 'Explore Feed');
                    }
                  }}
                  aria-label={isTrackPlaying ? `Pause ${track.name}` : `Play ${track.name}`}
                  style={{
                    position: 'relative',
                    width: 'min(62vw, 310px)',
                    height: 'min(62vw, 310px)',
                    borderRadius: 24,
                    padding: 8,
                    cursor: 'pointer',
                    background: 'linear-gradient(145deg, rgba(255,255,255,0.2) 0%, rgba(255,255,255,0.04) 100%)',
                    border: isTrackPlaying ? '2px solid rgba(223, 167, 80, 0.72)' : '1px solid rgba(255,255,255,0.2)',
                    boxShadow: isTrackPlaying
                      ? `0 22px 60px ${accent}55, inset 0 1px 0 rgba(255,255,255,0.34)`
                      : '0 22px 54px rgba(0,0,0,0.62), inset 0 1px 0 rgba(255,255,255,0.28)',
                    transition: 'transform 260ms ease, border-color 260ms ease, box-shadow 260ms ease',
                  }}
                >
                  <img
                    src={track.images[0]?.url || '/verve-icon.svg'}
                    alt={track.name}
                    referrerPolicy="no-referrer"
                    style={{
                      width: '100%',
                      height: '100%',
                      objectFit: 'cover',
                      borderRadius: 18,
                      display: 'block',
                    }}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      right: 16,
                      bottom: 16,
                      width: 52,
                      height: 52,
                      borderRadius: '50%',
                      background: 'var(--verve-cta-bg, #f4f1ea)',
                      color: '#0b0b0d',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
                    }}
                  >
                    {isTrackPlaying ? <Pause size={22} fill="#000" /> : <Play size={22} fill="#000" style={{ marginLeft: 2 }} />}
                  </div>
                </div>
              </div>

              {/* Right TikTok-Style Labeled Action Rail */}
              <div className="explore-action-rail">
                <button
                  className="explore-rail-btn"
                  onClick={() => {
                    const added = toggleLikeTrack(track.id);
                    showToast(added ? 'Added to Liked Songs' : 'Removed from Liked Songs');
                  }}
                  aria-label="Like song"
                >
                  <span className="explore-rail-circle">
                    <Heart size={20} color={isLiked ? '#e35d6a' : '#f5f3ee'} fill={isLiked ? '#e35d6a' : 'none'} />
                  </span>
                  <span>{isLiked ? 'Liked' : 'Like'}</span>
                </button>

                <button
                  className="explore-rail-btn"
                  onClick={() => {
                    if (!isCurrent) {
                      playTrack(track.id, feedIds, 'verve:explore-swipe', 'Explore Feed');
                    }
                    openPlayerPopup('lyrics');
                  }}
                  aria-label="Open Lyrics"
                >
                  <span className="explore-rail-circle">
                    <Mic2 size={19} color="#fff" />
                  </span>
                  <span>Lyrics</span>
                </button>

                <button
                  className="explore-rail-btn"
                  onClick={() => navigate(`/artist/${track.artists[0]?.id}`)}
                  aria-label="Related Artist"
                >
                  <span className="explore-rail-circle">
                    <Disc3 size={19} color="#fff" />
                  </span>
                  <span>Related</span>
                </button>

                <button
                  className="explore-rail-btn"
                  onClick={() => toggleRightPanel('ai')}
                  aria-label="Ask AI DJ"
                >
                  <span className="explore-rail-circle">
                    <Sparkles size={19} color="#efc278" />
                  </span>
                  <span>AI Mix</span>
                </button>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                  <button
                    className="explore-rail-btn"
                    disabled={idx === 0}
                    onClick={() => scrollToSlide(idx - 1)}
                    aria-label="Previous song card"
                    title="Swipe Previous"
                  >
                    <span className="explore-rail-circle" style={{ width: 36, height: 36 }}>
                      <ChevronUp size={18} />
                    </span>
                  </button>
                  <button
                    className="explore-rail-btn"
                    disabled={idx === feedTracks.length - 1}
                    onClick={() => scrollToSlide(idx + 1)}
                    aria-label="Next song card"
                    title="Swipe Next"
                  >
                    <span className="explore-rail-circle" style={{ width: 36, height: 36 }}>
                      <ChevronDown size={18} />
                    </span>
                  </button>
                </div>
              </div>
            </div>

            {/* Bottom Hierarchy Metadata & Swipe Affordance */}
            <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 14, zIndex: 3, flexWrap: 'wrap' }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="shelf-eyebrow">SWIPE TO EXPLORE RELATED MUSIC</div>
                <button
                  onClick={() => navigate(`/track/${track.id}`)}
                  style={{
                    fontSize: 'clamp(20px, 3vw, 28px)',
                    fontWeight: 800,
                    color: '#fff',
                    textAlign: 'left',
                    display: 'block',
                    maxWidth: '100%',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {track.name}
                </button>
                <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.8)', marginTop: 2 }}>
                  {track.artists.map((a, i) => (
                    <React.Fragment key={a.id}>
                      {i > 0 && ', '}
                      <button onClick={() => navigate(`/artist/${a.id}`)} style={{ color: 'inherit', fontWeight: 600 }}>
                        {a.name}
                      </button>
                    </React.Fragment>
                  ))}
                  {track.albumName ? ` • ${track.albumName}` : ''}
                </div>

                <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                  <button
                    className="chip"
                    style={{ minHeight: 28, fontSize: 11.5, padding: '3px 10px' }}
                    onClick={() => navigate(`/search/${encodeURIComponent(track.artists[0]?.name || track.name)}`)}
                  >
                    More by {track.artists[0]?.name || 'Artist'}
                  </button>
                  <button
                    className="chip"
                    style={{ minHeight: 28, fontSize: 11.5, padding: '3px 10px' }}
                    onClick={() => navigate(`/album/${track.albumId}`)}
                  >
                    View Album
                  </button>
                </div>
              </div>

              {idx < feedTracks.length - 1 && (
                <button
                  onClick={() => scrollToSlide(idx + 1)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: 'rgba(255,255,255,0.75)',
                    padding: '6px 12px',
                    borderRadius: 999,
                    background: 'rgba(255,255,255,0.08)',
                    border: '1px solid rgba(255,255,255,0.16)',
                  }}
                >
                  <span>Swipe for next</span>
                  <ChevronDown size={14} />
                </button>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
};
