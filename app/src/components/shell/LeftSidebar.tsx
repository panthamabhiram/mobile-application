import React, { useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Heart, Library, Plus, Search, X } from 'lucide-react';
import { getAnyAlbum, getAnyArtist } from '../../services/MusicApiService';
import { useLibraryStore } from '../../store/useLibraryStore';
import { usePlayerStore } from '../../store/usePlayerStore';
import { useUIStore } from '../../store/useUIStore';

type LibFilter = 'all' | 'playlists' | 'artists' | 'albums';

export const LeftSidebar: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();

  const playlists = useLibraryStore((s) => s.playlists);
  const savedPlaylistIds = useLibraryStore((s) => s.savedPlaylistIds);
  const savedAlbumIds = useLibraryStore((s) => s.savedAlbumIds);
  const followedArtistIds = useLibraryStore((s) => s.followedArtistIds);
  const likedTrackIds = useLibraryStore((s) => s.likedTrackIds);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);

  const currentContextUri = usePlayerStore((s) => s.contextUri);
  const isPlaying = usePlayerStore((s) => s.isPlaying);

  const leftSidebarWidth = useUIStore((s) => s.leftSidebarWidth);
  const leftSidebarCollapsed = useUIStore((s) => s.leftSidebarCollapsed);
  const compactLibrary = useUIStore((s) => s.compactLibrary);
  const toggleLeftSidebar = useUIStore((s) => s.toggleLeftSidebar);
  const setLeftSidebarWidth = useUIStore((s) => s.setLeftSidebarWidth);
  const showToast = useUIStore((s) => s.showToast);

  const [filter, setFilter] = useState<LibFilter>('all');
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

  const libraryItems = useMemo(() => {
    const q = libSearch.trim().toLowerCase();
    const list: Array<{
      id: string;
      kind: 'playlist' | 'album' | 'artist';
      title: string;
      subtitle: string;
      image: string;
      route: string;
      uri: string;
    }> = [];

    if (filter === 'all' || filter === 'playlists') {
      playlists
        .filter((p) => savedPlaylistIds.includes(p.id) || p.isUserCreated)
        .forEach((p) => {
          list.push({
            id: p.id,
            kind: 'playlist',
            title: p.name,
            subtitle: `Playlist • ${p.owner.display_name}`,
            image: p.images[0]?.url || '',
            route: `/playlist/${p.id}`,
            uri: p.uri,
          });
        });
    }

    if (filter === 'all' || filter === 'albums') {
      savedAlbumIds.forEach((aid) => {
        const alb = getAnyAlbum(aid);
        if (alb) {
          list.push({
            id: alb.id,
            kind: 'album',
            title: alb.name,
            subtitle: `Album • ${alb.artists.map((a) => a.name).join(', ')}`,
            image: alb.images[0]?.url || '',
            route: `/album/${alb.id}`,
            uri: alb.uri,
          });
        }
      });
    }

    if (filter === 'all' || filter === 'artists') {
      followedArtistIds.forEach((artId) => {
        const art = getAnyArtist(artId);
        if (art) {
          list.push({
            id: art.id,
            kind: 'artist',
            title: art.name,
            subtitle: 'Artist',
            image: art.images[0]?.url || '',
            route: `/artist/${art.id}`,
            uri: art.uri,
          });
        }
      });
    }

    if (!q) return list;
    return list.filter(
      (item) => item.title.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q)
    );
  }, [filter, libSearch, playlists, savedPlaylistIds, savedAlbumIds, followedArtistIds]);

  const handleCreatePlaylist = () => {
    const created = createPlaylist();
    showToast(`Created "${created.name}"`);
    navigate(`/playlist/${created.id}`);
  };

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
          <button
            className="encore-btn encore-btn-tinted"
            style={{ height: 32, padding: '0 12px', fontSize: 13 }}
            onClick={handleCreatePlaylist}
            title="Create playlist"
          >
            <Plus size={16} />
            <span>Create</span>
          </button>
        )}
      </div>

      {/* Filter Chips */}
      {!leftSidebarCollapsed && (
        <div style={{ display: 'flex', gap: 8, padding: '0 16px 10px', overflowX: 'auto' }}>
          {(['playlists', 'artists', 'albums'] as const).map((f) => (
            <button
              key={f}
              className={`chip ${filter === f ? 'selected' : ''}`}
              style={{ fontSize: 13, minHeight: 30, padding: '3px 11px', textTransform: 'capitalize' }}
              onClick={() => setFilter(filter === f ? 'all' : f)}
            >
              {f}
            </button>
          ))}
        </div>
      )}

      {/* Search inside Library */}
      {!leftSidebarCollapsed && (
        <div style={{ padding: '0 16px 8px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          {searchOpen ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                background: 'var(--background-tinted-base)',
                borderRadius: 4,
                padding: '4px 8px',
                flex: 1,
              }}
            >
              <Search size={14} color="var(--text-subdued)" />
              <input
                autoFocus
                value={libSearch}
                onChange={(e) => setLibSearch(e.target.value)}
                placeholder="Search in Your Library"
                style={{
                  background: 'transparent',
                  border: 'none',
                  outline: 'none',
                  color: '#fff',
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
          ) : (
            <button
              className="encore-icon-btn"
              style={{ width: 28, height: 28 }}
              onClick={() => setSearchOpen(true)}
              title="Search in Your Library"
              aria-label="Search in Your Library"
            >
              <Search size={16} />
            </button>
          )}
          <span style={{ fontSize: 12, color: 'var(--text-subdued)' }}>Recents</span>
        </div>
      )}

      {/* Scrollable Library Items */}
      <div className="spotify-scroll" style={{ flex: 1, padding: '0 8px 12px' }}>
        {/* Pinned Liked Songs */}
        {(filter === 'all' || filter === 'playlists') &&
          (!libSearch || 'liked songs'.includes(libSearch.toLowerCase())) && (
            <button
              onClick={() => navigate('/collection/tracks')}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                padding: compactLibrary ? '6px 8px' : '8px',
                borderRadius: 6,
                backgroundColor: location.pathname === '/collection/tracks' ? 'var(--background-tinted-base)' : 'transparent',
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
                  borderRadius: 4,
                  background: 'linear-gradient(135deg, #450af5, #c4efd9)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Heart size={compactLibrary ? 15 : 20} fill="#ffffff" color="#ffffff" />
              </div>
              {!leftSidebarCollapsed && (
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    style={{
                      fontSize: 15,
                      fontWeight: 600,
                      color: currentContextUri === 'spotify:collection:tracks' ? 'var(--spotify-green)' : '#fff',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    Liked Songs
                  </div>
                  {!compactLibrary && (
                    <div style={{ fontSize: 13, color: 'var(--text-subdued)' }}>
                      Playlist • {likedTrackIds.length} songs
                    </div>
                  )}
                </div>
              )}
            </button>
          )}

        {libraryItems.map((item) => {
          const isRouteActive = location.pathname === item.route;
          const isContextActive = currentContextUri === item.uri;
          return (
            <button
              key={`${item.kind}-${item.id}`}
              onClick={() => navigate(item.route)}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                padding: compactLibrary ? '6px 8px' : '8px',
                borderRadius: 8,
                backgroundColor: isRouteActive ? 'rgba(16, 185, 129, 0.14)' : 'transparent',
                borderLeft: isRouteActive ? '3px solid #10b981' : '3px solid transparent',
                textAlign: 'left',
                transition: 'background-color 140ms ease',
              }}
              onMouseEnter={(e) => {
                if (!isRouteActive) e.currentTarget.style.backgroundColor = 'var(--background-highlight)';
              }}
              onMouseLeave={(e) => {
                if (!isRouteActive) e.currentTarget.style.backgroundColor = 'transparent';
              }}
            >
              <img
                src={item.image}
                alt={item.title}
                style={{
                  width: compactLibrary ? 32 : 48,
                  height: compactLibrary ? 32 : 48,
                  borderRadius: item.kind === 'artist' ? '50%' : 4,
                  objectFit: 'cover',
                  flexShrink: 0,
                }}
              />
              {!leftSidebarCollapsed && (
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    style={{
                      fontSize: 15,
                      fontWeight: 600,
                      color: isContextActive ? 'var(--spotify-green)' : '#fff',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {item.title}
                  </div>
                  {!compactLibrary && (
                    <div
                      style={{
                        fontSize: 13,
                        color: 'var(--text-subdued)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {item.subtitle}
                    </div>
                  )}
                </div>
              )}
              {!leftSidebarCollapsed && isContextActive && isPlaying && (
                <div className="eq-bars" aria-label="Playing">
                  <span className="eq-bar" />
                  <span className="eq-bar" />
                  <span className="eq-bar" />
                </div>
              )}
            </button>
          );
        })}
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
