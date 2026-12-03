import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AudioWaveform, Compass, Home, Library, Search } from 'lucide-react';
import { useUIStore } from '../../store/useUIStore';

export const MobileBottomNav: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const rightPanelMode = useUIStore((s) => s.rightPanelMode);
  const toggleRightPanel = useUIStore((s) => s.toggleRightPanel);
  const setRightPanelMode = useUIStore((s) => s.setRightPanelMode);

  const isSoundOpen = rightPanelMode === 'spatial';
  const isHome = !isSoundOpen && (location.pathname === '/' || location.pathname === '/home');
  const isExplore = !isSoundOpen && location.pathname === '/explore';
  const isSearch = !isSoundOpen && location.pathname.startsWith('/search');
  const isLibrary = !isSoundOpen && location.pathname.startsWith('/collection');

  return (
    <nav className="mobile-bottom-nav" aria-label="Mobile Navigation">
      <button
        className={`mobile-nav-item ${isHome ? 'active' : ''}`}
        onClick={() => {
          setRightPanelMode(null);
          navigate('/');
        }}
      >
        <Home size={20} />
        <span>Home</span>
      </button>
      <button
        className={`mobile-nav-item ${isExplore ? 'active' : ''}`}
        onClick={() => {
          setRightPanelMode(null);
          navigate('/explore');
        }}
      >
        <Compass size={20} />
        <span>Explore</span>
      </button>
      <button
        className={`mobile-nav-item ${isSearch ? 'active' : ''}`}
        onClick={() => {
          setRightPanelMode(null);
          navigate('/search');
          window.dispatchEvent(new CustomEvent('verve:focus-search'));
        }}
      >
        <Search size={20} />
        <span>Search</span>
      </button>
      <button
        className={`mobile-nav-item ${isLibrary ? 'active' : ''}`}
        onClick={() => {
          setRightPanelMode(null);
          navigate('/collection/tracks');
        }}
      >
        <Library size={20} />
        <span>Library</span>
      </button>
      <button
        className={`mobile-nav-item ${isSoundOpen ? 'active' : ''}`}
        onClick={() => toggleRightPanel('spatial')}
      >
        <AudioWaveform size={20} />
        <span>Sound</span>
      </button>
    </nav>
  );
};
