import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Bell, ChevronLeft, ChevronRight, Compass, Home, Keyboard, Library, LogIn, LogOut, Play, Search, Settings, Sparkles, User, X } from 'lucide-react';
import { getAllKnownTracks, searchLiveMusic } from '../../services/MusicApiService';
import { useAuthStore } from '../../store/useAuthStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { usePlayerStore } from '../../store/usePlayerStore';
import { useUIStore } from '../../store/useUIStore';
import { TrackObject } from '../../types/spotify';

export const GlobalNavBar: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [liveDropdownTracks, setLiveDropdownTracks] = useState<TrackObject[]>([]);
  const [searchingLive, setSearchingLive] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const searchWrapRef = useRef<HTMLFormElement>(null);
  const navTimerRef = useRef<number | null>(null);

  const recentSearches = useLibraryStore((s) => s.recentSearches);
  const addRecentSearch = useLibraryStore((s) => s.addRecentSearch);
  const hydrateFromBackend = useLibraryStore((s) => s.hydrateFromBackend);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const openModal = useUIStore((s) => s.openModal);
  const showToast = useUIStore((s) => s.showToast);

  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);

  useEffect(() => {
    if (location.pathname.startsWith('/search/')) {
      const part = decodeURIComponent(location.pathname.split('/')[2] || '');
      if (part !== query.trim()) {
        setQuery(part);
      }
    } else if (location.pathname === '/search' && query.trim() !== '') {
      setQuery('');
    }
  }, [location.pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchFocused(true);
        inputRef.current?.focus();
      } else if (e.key === 'Escape' && searchFocused) {
        setSearchFocused(false);
        inputRef.current?.blur();
      }
    };
    const onFocusSearch = () => {
      setSearchFocused(true);
      window.setTimeout(() => inputRef.current?.focus(), 40);
    };
    const onMouseDown = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('verve:focus-search', onFocusSearch);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('verve:focus-search', onFocusSearch);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [searchFocused]);

  useEffect(() => {
    const clean = query.trim();
    if (!searchFocused || !clean) {
      setLiveDropdownTracks([]);
      setSearchingLive(false);
      return;
    }
    let cancelled = false;
    setSearchingLive(true);
    const tid = window.setTimeout(() => {
      void searchLiveMusic(clean)
        .then((res) => {
          if (!cancelled) {
            setLiveDropdownTracks(res.tracks.slice(0, 5));
            setSearchingLive(false);
          }
        })
        .catch(() => {
          if (!cancelled) setSearchingLive(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(tid);
    };
  }, [query, searchFocused]);

  const localMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return getAllKnownTracks()
      .filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          t.artists.some((a) => a.name.toLowerCase().includes(q))
      )
      .slice(0, 5);
  }, [query]);

  const dropdownTracks = useMemo(() => {
    const map = new Map<string, TrackObject>();
    [...liveDropdownTracks, ...localMatches].forEach((t) => {
      if (!map.has(t.id)) map.set(t.id, t);
    });
    return Array.from(map.values()).slice(0, 6);
  }, [liveDropdownTracks, localMatches]);

  const handleSearchChange = (val: string) => {
    setQuery(val);
    setSearchFocused(true);
    if (navTimerRef.current !== null) {
      window.clearTimeout(navTimerRef.current);
    }
    navTimerRef.current = window.setTimeout(() => {
      if (val.trim()) {
        navigate(`/search/${encodeURIComponent(val.trim())}`);
      } else if (location.pathname.startsWith('/search')) {
        navigate('/search');
      }
    }, 160);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) {
      addRecentSearch(query.trim());
      navigate(`/search/${encodeURIComponent(query.trim())}`);
      setSearchFocused(false);
    }
  };

  const isHome = location.pathname === '/' || location.pathname === '/home';
  const isExplore = location.pathname === '/explore';
  const isLibrary = location.pathname.startsWith('/collection');
  const isSearchLanding = location.pathname === '/search';
  const isSearchExpanded = searchFocused || query.trim().length > 0;
  const userInitial = (user?.display_name || user?.username || 'V')[0].toUpperCase();

  return (
    <header className={`global-nav-bar ${isSearchExpanded ? 'search-expanded' : ''}`} data-testid="global-nav-bar">
      <div className="global-nav-left">
        <button
          aria-label="Verve Home"
          onClick={() => navigate('/')}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginRight: 4, marginLeft: 4 }}
          title="Verve — Music, Elevated"
        >
          <img src="/verve-icon.svg" alt="Verve" style={{ width: 32, height: 32 }} />
          <span
            className="hide-on-mobile"
            style={{ fontWeight: 800, fontSize: 18, letterSpacing: '-0.04em', color: '#fff' }}
          >
            Verve
          </span>
        </button>

        <button
          className="nav-history-btn hide-on-tablet"
          aria-label="Go back"
          onClick={() => navigate(-1)}
          title="Back"
        >
          <ChevronLeft size={18} />
        </button>
        <button
          className="nav-history-btn hide-on-tablet"
          aria-label="Go forward"
          onClick={() => navigate(1)}
          title="Forward"
        >
          <ChevronRight size={18} />
        </button>
      </div>

      <div className="global-nav-center">
        <button
          className={`nav-labeled-btn hide-on-mobile ${isHome ? 'active' : ''}`}
          aria-label="Home"
          title="Home"
          onClick={() => navigate('/')}
        >
          <Home size={16} strokeWidth={isHome ? 2.4 : 2} />
          <span>Home</span>
        </button>

        <button
          className={`nav-labeled-btn hide-on-mobile ${isExplore ? 'active' : ''}`}
          aria-label="Explore swipe feed"
          title="Explore swipe discovery"
          onClick={() => navigate('/explore')}
        >
          <Compass size={16} strokeWidth={isExplore ? 2.4 : 2} />
          <span>Explore</span>
        </button>

        <button
          className={`nav-labeled-btn hide-on-tablet ${isLibrary ? 'active' : ''}`}
          aria-label="Library"
          title="Your Library"
          onClick={() => navigate('/collection/tracks')}
        >
          <Library size={16} strokeWidth={isLibrary ? 2.4 : 2} />
          <span>Library</span>
        </button>

        <form
          ref={searchWrapRef}
          className={`search-pill-wrap ${isSearchExpanded ? 'expanded' : ''}`}
          onSubmit={handleSearchSubmit}
          role="search"
        >
          <span className="search-pill-icon">
            <Search size={19} />
          </span>
          <input
            ref={inputRef}
            className="search-pill-input"
            type="text"
            value={query}
            onFocus={() => setSearchFocused(true)}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder="Search songs, Telugu, Hindi..."
            aria-label="What do you want to play?"
          />
          <div className="search-pill-actions">
            {(query || searchFocused) && (
              <button
                type="button"
                className="search-pill-btn"
                aria-label={query ? 'Clear search field' : 'Collapse search bar'}
                onClick={() => {
                  if (query) {
                    handleSearchChange('');
                    inputRef.current?.focus();
                  } else {
                    setSearchFocused(false);
                    inputRef.current?.blur();
                  }
                }}
              >
                <X size={17} />
              </button>
            )}
            <span className="search-pill-divider" />
            <button
              type="button"
              className={`search-pill-btn search-browse-btn ${isSearchLanding ? 'active' : ''}`}
              aria-label="Browse"
              title="Browse categories"
              onClick={() => {
                setSearchFocused(false);
                navigate('/search');
              }}
            >
              <Compass size={19} />
            </button>
          </div>

          {searchFocused && (
            <div className="search-dropdown-panel spotify-scroll" role="listbox" aria-label="Search suggestions">
              {!query.trim() ? (
                <div>
                  <div className="shelf-eyebrow" style={{ marginBottom: 8 }}>RECENT &amp; QUICK SEARCHES</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {(recentSearches.length > 0 ? recentSearches : ['Kesariya', 'Anirudh Ravichander', 'Arijit Singh', 'telugu latest songs']).map((term) => (
                      <button
                        key={term}
                        type="button"
                        className="chip"
                        style={{ fontSize: 12.5, minHeight: 30, padding: '4px 11px' }}
                        onClick={() => {
                          setQuery(term);
                          addRecentSearch(term);
                          setSearchFocused(false);
                          navigate(`/search/${encodeURIComponent(term)}`);
                        }}
                      >
                        {term}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <span className="shelf-eyebrow" style={{ marginBottom: 0 }}>
                      {searchingLive ? 'SEARCHING LIVE CATALOG...' : `TOP MATCHES FOR "${query.trim().toUpperCase()}"`}
                    </span>
                    <button
                      type="button"
                      style={{ fontSize: 12, fontWeight: 700, color: '#efc278' }}
                      onClick={() => {
                        addRecentSearch(query.trim());
                        setSearchFocused(false);
                        navigate(`/search/${encodeURIComponent(query.trim())}`);
                      }}
                    >
                      View all results
                    </button>
                  </div>
                  {dropdownTracks.length === 0 ? (
                    <div style={{ padding: '12px 4px', fontSize: 13, color: 'var(--text-subdued)' }}>
                      {searchingLive ? 'Finding songs...' : 'Press Enter to search full catalog'}
                    </div>
                  ) : (
                    dropdownTracks.map((trk) => (
                      <button
                        key={trk.id}
                        type="button"
                        onClick={() => {
                          addRecentSearch(query.trim());
                          playTrack(trk.id, dropdownTracks.map((t) => t.id), `verve:search:${query.trim()}`, `Search: ${query.trim()}`);
                          setSearchFocused(false);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          padding: '7px 8px',
                          borderRadius: 10,
                          textAlign: 'left',
                          width: '100%',
                          background: 'transparent',
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.backgroundColor = 'transparent';
                        }}
                      >
                        <img
                          src={trk.images[0]?.url || ''}
                          alt={trk.name}
                          style={{ width: 38, height: 38, borderRadius: 6, objectFit: 'cover', flexShrink: 0 }}
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-base)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {trk.name}
                          </div>
                          <div style={{ fontSize: 12, color: 'var(--text-subdued)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {trk.artists.map((a) => a.name).join(', ')}
                          </div>
                        </div>
                        <Play size={14} color="#efc278" fill="#efc278" />
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </form>
      </div>

      <div className="global-nav-right">
        <button
          className="encore-btn encore-btn-tinted"
          style={{
            fontSize: 12.5,
            padding: '5px 10px',
            border: '1px solid var(--verve-accent-border, rgba(223, 167, 80, 0.42))',
            background: 'var(--verve-accent-soft, rgba(223, 167, 80, 0.14))',
            color: 'var(--verve-accent-bright, #efc278)',
            whiteSpace: 'nowrap',
          }}
          onClick={() => useUIStore.getState().toggleRightPanel('ai')}
          title="Open Verve AI DJ"
          aria-label="Open Verve AI DJ"
        >
          <Sparkles size={14} />
          <span>AI DJ</span>
        </button>

        <button
          className="encore-btn encore-btn-tinted hide-on-tablet"
          style={{ fontSize: 12.5, padding: '5px 10px', whiteSpace: 'nowrap' }}
          onClick={() => useUIStore.getState().toggleRightPanel('spatial')}
          title="Open Sound Studio"
          aria-label="Open Sound Studio"
        >
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              backgroundColor: 'var(--verve-accent, #dfa750)',
              display: 'inline-block',
            }}
          />
          <span>Sound</span>
        </button>

        <button
          className="nav-labeled-btn hide-on-tablet"
          style={{ padding: '0 10px', height: 32, fontSize: 12 }}
          aria-label="Updates"
          title="What's New"
          onClick={() => navigate('/content-feed')}
        >
          <Bell size={14} />
          <span>New</span>
        </button>

        <button
          className="encore-icon-btn hide-on-tablet"
          aria-label="Keyboard Shortcuts"
          title="Keyboard Shortcuts (?)"
          onClick={() => openModal({ type: 'shortcuts' })}
        >
          <Keyboard size={18} />
        </button>

        <button
          className="encore-icon-btn"
          aria-label="Settings"
          title="Settings & Import Music"
          onClick={() => navigate('/preferences')}
          style={{ width: 34, height: 34 }}
        >
          <Settings size={18} />
        </button>

        {!user ? (
          <button
            className="encore-btn encore-btn-white"
            style={{ height: 36, padding: '0 18px', fontSize: 14 }}
            onClick={() => openModal({ type: 'auth' })}
          >
            <LogIn size={15} />
            <span>Sign in</span>
          </button>
        ) : (
          <div style={{ position: 'relative' }}>
            <button
              className="nav-circle-btn"
              style={{ width: 38, height: 38, backgroundColor: '#1f1f1f', border: '2px solid #2a2a2a' }}
              aria-label="Account menu"
              title={user.display_name || user.username || 'Account'}
              onClick={() => setMenuOpen((o) => !o)}
            >
              <div
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: '50%',
                  backgroundColor: 'var(--verve-accent, #dfa750)',
                  color: '#000',
                  fontWeight: 800,
                  fontSize: 13,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {userInitial}
              </div>
            </button>

            {menuOpen && (
              <div
                className="context-menu"
                style={{ top: 46, right: 0, width: 220 }}
                onMouseLeave={() => setMenuOpen(false)}
              >
                <div style={{ padding: '8px 12px', fontSize: 12, color: 'var(--text-subdued)', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
                  Signed in as <strong style={{ color: '#fff' }}>{user.display_name || user.username || user.email || 'Listener'}</strong>
                </div>
                <button
                  className="context-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate('/user/demo-user');
                  }}
                >
                  <span>Profile</span>
                  <User size={15} />
                </button>
                <button
                  className="context-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate('/preferences');
                  }}
                >
                  <span>Settings</span>
                  <Settings size={15} />
                </button>
                <div className="context-menu-divider" />
                <button
                  className="context-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    void logout().then(() => {
                      void hydrateFromBackend();
                      showToast('Signed out');
                    });
                  }}
                >
                  <span>Sign out</span>
                  <LogOut size={15} />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
};
