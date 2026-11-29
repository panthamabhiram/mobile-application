import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Bell, ChevronLeft, ChevronRight, Compass, Home, Keyboard, LogIn, LogOut, Search, Settings, User, X } from 'lucide-react';
import { useAuthStore } from '../../store/useAuthStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { useUIStore } from '../../store/useUIStore';

export const GlobalNavBar: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const addRecentSearch = useLibraryStore((s) => s.addRecentSearch);
  const hydrateFromBackend = useLibraryStore((s) => s.hydrateFromBackend);
  const openModal = useUIStore((s) => s.openModal);
  const showToast = useUIStore((s) => s.showToast);

  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);

  useEffect(() => {
    if (location.pathname.startsWith('/search/')) {
      const part = decodeURIComponent(location.pathname.split('/')[2] || '');
      setQuery(part);
    } else if (location.pathname === '/search') {
      setQuery('');
    }
  }, [location.pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleSearchChange = (val: string) => {
    setQuery(val);
    if (val.trim()) {
      navigate(`/search/${encodeURIComponent(val.trim())}`);
    } else {
      navigate('/search');
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) {
      addRecentSearch(query.trim());
      navigate(`/search/${encodeURIComponent(query.trim())}`);
    }
  };

  const isHome = location.pathname === '/' || location.pathname === '/home';
  const isSearchLanding = location.pathname === '/search';
  const userInitial = (user?.display_name || user?.email || user?.username || 'V')[0].toUpperCase();

  return (
    <header className="global-nav-bar" data-testid="global-nav-bar">
      <div className="global-nav-left">
        <button
          aria-label="Verve Home"
          onClick={() => navigate('/')}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginRight: 6, marginLeft: 6 }}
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
          className={`nav-circle-btn hide-on-mobile ${isHome ? 'active' : ''}`}
          aria-label="Home"
          title="Home"
          onClick={() => navigate('/')}
        >
          <Home size={22} strokeWidth={isHome ? 2.5 : 2} />
        </button>

        <form className="search-pill-wrap" onSubmit={handleSearchSubmit} role="search">
          <span className="search-pill-icon">
            <Search size={20} />
          </span>
          <input
            ref={inputRef}
            className="search-pill-input"
            type="text"
            value={query}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder="Search songs, Telugu, Hindi..."
            aria-label="What do you want to play?"
          />
          <div className="search-pill-actions">
            {query && (
              <button
                type="button"
                className="search-pill-btn"
                aria-label="Clear search field"
                onClick={() => handleSearchChange('')}
              >
                <X size={18} />
              </button>
            )}
            <span className="search-pill-divider" />
            <button
              type="button"
              className={`search-pill-btn search-browse-btn ${isSearchLanding ? 'active' : ''}`}
              aria-label="Browse"
              title="Browse categories"
              onClick={() => navigate('/search')}
            >
              <Compass size={20} />
            </button>
          </div>
        </form>
      </div>

      <div className="global-nav-right">
        <button
          className="encore-btn encore-btn-tinted hide-on-tablet"
          style={{ fontSize: 13 }}
          onClick={() => useUIStore.getState().setRightPanelMode('spatial')}
          title="Open Spatial Audio Studio (HRTF 3D + 5-Band EQ)"
        >
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              backgroundColor: '#10b981',
              display: 'inline-block',
            }}
          />
          Spatial 3D
        </button>

        <button
          className="encore-icon-btn hide-on-mobile"
          aria-label="What's New"
          title="What's New"
          onClick={() => navigate('/content-feed')}
        >
          <Bell size={18} />
        </button>

        <button
          className="encore-icon-btn hide-on-tablet"
          aria-label="Keyboard Shortcuts"
          title="Keyboard Shortcuts (?)"
          onClick={() => openModal({ type: 'shortcuts' })}
        >
          <Keyboard size={18} />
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
                  backgroundColor: '#10b981',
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
                  Signed in as <strong style={{ color: '#fff' }}>{user.display_name || user.email || user.username}</strong>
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
