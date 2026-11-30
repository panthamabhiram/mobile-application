import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AudioWaveform, Home, Library, Search, User } from 'lucide-react';
import { useAuthStore } from '../../store/useAuthStore';
import { useUIStore } from '../../store/useUIStore';

export const MobileBottomNav: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const openModal = useUIStore((s) => s.openModal);
  const rightPanelMode = useUIStore((s) => s.rightPanelMode);
  const toggleRightPanel = useUIStore((s) => s.toggleRightPanel);
  const setRightPanelMode = useUIStore((s) => s.setRightPanelMode);

  const isAudioOpen = rightPanelMode === 'spatial';
  const isHome = !isAudioOpen && (location.pathname === '/' || location.pathname === '/home');
  const isSearch = !isAudioOpen && location.pathname.startsWith('/search');
  const isLibrary = !isAudioOpen && location.pathname.startsWith('/collection');
  const isProfile = !isAudioOpen && location.pathname.startsWith('/user');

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
        className={`mobile-nav-item ${isSearch ? 'active' : ''}`}
        onClick={() => {
          setRightPanelMode(null);
          navigate('/search');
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
        className={`mobile-nav-item ${isAudioOpen ? 'active' : ''}`}
        onClick={() => toggleRightPanel('spatial')}
      >
        <AudioWaveform size={20} />
        <span>Audio</span>
      </button>
      <button
        className={`mobile-nav-item ${isProfile ? 'active' : ''}`}
        onClick={() => {
          setRightPanelMode(null);
          if (user) {
            navigate('/user/demo-user');
          } else {
            openModal({ type: 'auth' });
          }
        }}
      >
        <User size={20} />
        <span>{user ? 'Account' : 'Sign in'}</span>
      </button>
    </nav>
  );
};
