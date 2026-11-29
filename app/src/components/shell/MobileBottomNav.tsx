import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Home, Library, Search, User } from 'lucide-react';
import { useAuthStore } from '../../store/useAuthStore';
import { useUIStore } from '../../store/useUIStore';

export const MobileBottomNav: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const openModal = useUIStore((s) => s.openModal);

  const isHome = location.pathname === '/' || location.pathname === '/home';
  const isSearch = location.pathname.startsWith('/search');
  const isLibrary = location.pathname.startsWith('/collection');
  const isProfile = location.pathname.startsWith('/user');

  return (
    <nav className="mobile-bottom-nav" aria-label="Mobile Navigation">
      <button className={`mobile-nav-item ${isHome ? 'active' : ''}`} onClick={() => navigate('/')}>
        <Home size={20} />
        <span>Home</span>
      </button>
      <button className={`mobile-nav-item ${isSearch ? 'active' : ''}`} onClick={() => navigate('/search')}>
        <Search size={20} />
        <span>Search</span>
      </button>
      <button className={`mobile-nav-item ${isLibrary ? 'active' : ''}`} onClick={() => navigate('/collection/tracks')}>
        <Library size={20} />
        <span>Library</span>
      </button>
      <button
        className={`mobile-nav-item ${isProfile ? 'active' : ''}`}
        onClick={() => (user ? navigate('/user/demo-user') : openModal({ type: 'auth' }))}
      >
        <User size={20} />
        <span>{user ? 'Account' : 'Sign in'}</span>
      </button>
    </nav>
  );
};
