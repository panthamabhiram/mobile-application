import React, { useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowDownUp, Heart, Library, Play, Search, X } from 'lucide-react';
import { getAnyTrack } from '../../services/MusicApiService';
import { useLibraryStore } from '../../store/useLibraryStore';
import { usePlayerStore } from '../../store/usePlayerStore';
import { useUIStore } from '../../store/useUIStore';

export const LeftSidebar: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();

  const likedTrackIds = useLibraryStore((s) => s.likedTrackIds);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const currentContextUri = usePlayerStore((s) => s.contextUri);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlay = usePlayerStore((s) => s.togglePlay);

  const leftSidebarWidth = useUIStore((s) => s.leftSidebarWidth);
  const leftSidebarCollapsed = useUIStore((s) => s.leftSidebarCollapsed);
  const compactLibrary = useUIStore((s) => s.compactLibrary);
  const toggleLeftSidebar = useUIStore((s) => s.toggleLeftSidebar);
  const setLeftSidebarWidth = useUIStore((s) => s.setLeftSidebarWidth);

  const [searchOpen, setSearchOpen] = useState(false);
  const [libSearch, setLibSearch] = useState('');
  const [dragging, setDragging] = useState(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(leftSidebarWidth);

  const handleMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    setDragging(true);
    startXRef.current = e.clientX;
    startWidthRef.current = leftSidebarWidth;

    const onMove = (ev: MouseEvent) => {
      setLeftSidebarWidth(startWidthRef.current + (ev.clientX - startXRef.current));
    };
    const onUp = () => {
      setDragging(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const resolvedLikedTracks = useMemo(
    () =>
      likedTrackIds
        .map((id) => getAnyTrack(id))
        .filter((t): t is NonNullable<typeof t> => Boolean(t)),
    [likedTrackIds]
  );

  const likedTracks = useMemo(() => {
    const q = libSearch.trim().toLowerCase();
    if (!q) return resolvedLikedTracks;
    return resolvedLikedTracks.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.artists.some((a) => a.name.toLowerCase().includes(q))
    );
  }, [resolvedLikedTracks, libSearch]);

  return (
    <aside className="left-sidebar panel-surface" id="Desktop_LeftSidebar_Id" aria-label="Your Library">
      {/* Header */}
      <div
        style={{
          height: 60,
          padding: leftSidebarCollapsed ? '12px 14px' : '12px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: leftSidebarCollapsed ? 'center' : 'space-between',
          gap: 8,
        }}
      >
        <button
          onClick={toggleLeftSidebar}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            color: 'var(--text-subdued)',
            fontWeight: 700,
            fontSize: 16,
          }}
          title={leftSidebarCollapsed ? 'Expand Your Library' : 'Collapse Your Library'}
        >
          <Library size={24} />
          {!leftSidebarCollapsed && <span style={{ color: 'var(--text-base)' }}>Your Library</span>}
        </button>

        {!leftSidebarCollapsed && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button
              className="encore-icon-btn"
              style={{ width: 28, height: 28 }}
              onClick={() => navigate('/import')}
              title="Import your music to Verve"
              aria-label="Import your music to Verve"
            >
              <ArrowDownUp size={15} />
            </button>
            <button
              className="encore-icon-btn"
              style={{ width: 28, height: 28 }}
              onClick={() => setSearchOpen((prev) => !prev)}
              title="Search Liked Songs"
              aria-label="Search Liked Songs"
            >
              <Search size={16} />
            </button>
          </div>
        )}
      </div>

      {/* Filter Liked Songs */}
      {!leftSidebarCollapsed && searchOpen && (
        <div style={{ padding: '0 16px 10px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              background: 'var(--background-tinted-base)',
              borderRadius: 8,
              padding: '6px 10px',
            }}
          >
            <Search size={14} color="var(--text-subdued)" />
            <input
              autoFocus
              value={libSearch}
              onChange={(e) => setLibSearch(e.target.value)}
              placeholder="Filter Liked Songs"
              style={{
                background: 'transparent',
                border: 'none',
                outline: 'none',
                color: 'var(--text-base)',
                fontSize: 13,
                width: '100%',
              }}
            />
            <button
              onClick={() => {
                setLibSearch('');
                setSearchOpen(false);
              }}
              aria-label="Close library search"
            >
              <X size={14} color="var(--text-subdued)" />
            </button>
          </div>
        </div>
      )}

      {/* Scrollable Library Content — Strictly Liked Songs Only */}
      <div className="spotify-scroll" style={{ flex: 1, padding: '0 8px 12px' }}>
        {/* Pinned Liked Songs Collection */}
        <button
          onClick={() => navigate('/collection/tracks')}
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: compactLibrary ? '6px 8px' : '8px',
            borderRadius: 8,
            backgroundColor:
              location.pathname === '/collection/tracks'
                ? 'var(--verve-accent-soft, rgba(223, 167, 80, 0.14))'
                : 'transparent',
            borderLeft:
              location.pathname === '/collection/tracks'
                ? '3px solid var(--verve-accent, #dfa750)'
                : '3px solid transparent',
            textAlign: 'left',
          }}
          onMouseEnter={(e) => {
            if (location.pathname !== '/collection/tracks') e.currentTarget.style.backgroundColor = 'var(--background-highlight)';
          }}
          onMouseLeave={(e) => {
            if (location.pathname !== '/collection/tracks') e.currentTarget.style.backgroundColor = 'transparent';
          }}
        >
          <div
            style={{
              width: compactLibrary ? 32 : 48,
              height: compactLibrary ? 32 : 48,
              borderRadius: 6,
              background: 'linear-gradient(135deg, #8b334e 0%, #3d1c2f 56%, #18131a 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Heart size={compactLibrary ? 15 : 20} fill="#f5f3ee" color="#f5f3ee" />
          </div>
          {!leftSidebarCollapsed && (
            <div style={{ minWidth: 0, flex: 1 }}>
              <div
                style={{
                  fontSize: 15,
                  fontWeight: 700,
                  color: currentContextUri === 'spotify:collection:tracks' ? 'var(--verve-accent-bright, #efc278)' : 'var(--text-base)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                Liked Songs
              </div>
              {!compactLibrary && (
                <div style={{ fontSize: 13, color: 'var(--text-subdued)', marginTop: 2 }}>
                  Playlist • {resolvedLikedTracks.length} {resolvedLikedTracks.length === 1 ? 'song' : 'songs'}
                </div>
              )}
            </div>
          )}
          {!leftSidebarCollapsed && currentContextUri === 'spotify:collection:tracks' && isPlaying && (
            <div className="eq-bars" aria-label="Playing">
              <span className="eq-bar" />
              <span className="eq-bar" />
              <span className="eq-bar" />
            </div>
          )}
        </button>

        {/* Liked Songs Quick List */}
        {!leftSidebarCollapsed && (
          <div style={{ marginTop: 8, borderTop: '1px solid rgba(255, 255, 255, 0.06)', paddingTop: 8 }}>
            {likedTracks.length === 0 ? (
              <div style={{ padding: '14px 10px', fontSize: 12.5, color: 'var(--text-subdued)', lineHeight: 1.5 }}>
                {libSearch ? 'No matching liked songs.' : 'Tap the heart on any song to save it to Liked Songs.'}
              </div>
            ) : (
              likedTracks.map((track) => {
                const isThisPlaying = currentTrackId === track.id && isPlaying;
                const isThisCurrent = currentTrackId === track.id;
                return (
                  <button
                    key={track.id}
                    onClick={() => {
                      if (isThisCurrent) {
                        togglePlay();
                      } else {
                        playTrack(track.id, likedTrackIds, 'spotify:collection:tracks', 'Liked Songs');
                      }
                    }}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: compactLibrary ? '5px 8px' : '7px 8px',
                      borderRadius: 6,
                      backgroundColor: isThisCurrent ? 'var(--background-tinted-base)' : 'transparent',
                      textAlign: 'left',
                      transition: 'background-color 140ms ease',
                    }}
                    onMouseEnter={(e) => {
                      if (!isThisCurrent) e.currentTarget.style.backgroundColor = 'var(--background-highlight)';
                    }}
                    onMouseLeave={(e) => {
                      if (!isThisCurrent) e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <img
                      src={track.images[0]?.url || ''}
                      alt={track.name}
                      style={{
                        width: compactLibrary ? 30 : 38,
                        height: compactLibrary ? 30 : 38,
                        borderRadius: 4,
                        objectFit: 'cover',
                        flexShrink: 0,
                      }}
                    />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontSize: 13.5,
                          fontWeight: 600,
                          color: isThisCurrent ? 'var(--verve-accent-bright, #efc278)' : 'var(--text-base)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {track.name}
                      </div>
                      {!compactLibrary && (
                        <div
                          style={{
                            fontSize: 12,
                            color: 'var(--text-subdued)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {track.artists.map((a) => a.name).join(', ')}
                        </div>
                      )}
                    </div>
                    {isThisPlaying ? (
                      <div className="eq-bars" aria-label="Playing">
                        <span className="eq-bar" />
                        <span className="eq-bar" />
                        <span className="eq-bar" />
                      </div>
                    ) : (
                      <Play size={13} color="var(--text-subdued)" />
                    )}
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>

      {!leftSidebarCollapsed && (
        <div
          className={`panel-resizer panel-resizer-right ${dragging ? 'dragging' : ''}`}
          onMouseDown={handleMouseDown}
          title="Drag to resize library"
        />
      )}
    </aside>
  );
};
