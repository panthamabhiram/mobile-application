import React, { useEffect, useRef } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Overlays } from './components/overlays/Overlays';
import { GlobalNavBar } from './components/shell/GlobalNavBar';
import { LeftSidebar } from './components/shell/LeftSidebar';
import { MobileBottomNav } from './components/shell/MobileBottomNav';
import { NowPlayingBar } from './components/shell/NowPlayingBar';
import { RightSidebar } from './components/shell/RightSidebar';
import { AlbumPage } from './routes/AlbumPage';
import { ArtistPage } from './routes/ArtistPage';
import {
  GenrePage,
  LikedSongsPage,
  LyricsPage,
  PreferencesPage,
  ProfilePage,
  TrackPage,
  WhatsNewPage,
} from './routes/ExtraPages';
import { HomePage } from './routes/HomePage';
import { PlaylistPage } from './routes/PlaylistPage';
import { SearchPage } from './routes/SearchPage';
import { getAnyTrack } from './services/MusicApiService';
import { useAuthStore } from './store/useAuthStore';
import { useLibraryStore } from './store/useLibraryStore';
import { usePlayerStore } from './store/usePlayerStore';
import { useUIStore } from './store/useUIStore';

const ShellContent: React.FC = () => {
  const location = useLocation();
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollPositions = useRef<Record<string, number>>({});
  const prevPath = useRef(location.pathname);

  const initAuth = useAuthStore((s) => s.initAuth);
  const userId = useAuthStore((s) => s.user?.id);
  const hydrateFromBackend = useLibraryStore((s) => s.hydrateFromBackend);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const next = usePlayerStore((s) => s.next);
  const previous = usePlayerStore((s) => s.previous);
  const openModal = useUIStore((s) => s.openModal);
  const ambientAccent = (currentTrackId ? getAnyTrack(currentTrackId)?.accentColor : null) || '#10b981';

  useEffect(() => {
    void initAuth();
  }, [initAuth]);

  useEffect(() => {
    if (userId) {
      void hydrateFromBackend();
    }
  }, [userId, hydrateFromBackend]);

  // Manual scroll restoration mirroring Spotify's main-view scroll behavior
  useEffect(() => {
    const node = scrollRef.current;
    if (node) {
      scrollPositions.current[prevPath.current] = node.scrollTop;
      node.scrollTop = 0;
    }
    prevPath.current = location.pathname;
  }, [location.pathname]);

  // Global keyboard shortcuts (Space = play/pause, Shift+Arrows = skip, ? = help)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (isInput) return;

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.shiftKey && e.key === 'ArrowRight') {
        e.preventDefault();
        next(false);
      } else if (e.shiftKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        previous();
      } else if (e.key === '?') {
        e.preventDefault();
        openModal({ type: 'shortcuts' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePlay, next, previous, openModal]);

  return (
    <div
      className="spotify-shell"
      data-testid="root"
      style={{ '--ambient-accent': ambientAccent } as React.CSSProperties}
    >
      <a href="#main-view" className="skip-link">
        Skip to main content
      </a>

      <GlobalNavBar />
      <LeftSidebar />

      <main className="main-view-panel panel-surface" id="main-view" tabIndex={-1}>
        <div ref={scrollRef} className="spotify-scroll" style={{ flex: 1 }}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/home" element={<HomePage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/search/:query" element={<SearchPage />} />
            <Route path="/search/:query/:category" element={<SearchPage />} />
            <Route path="/playlist/:playlistId" element={<PlaylistPage />} />
            <Route path="/album/:albumId" element={<AlbumPage />} />
            <Route path="/artist/:artistId" element={<ArtistPage />} />
            <Route path="/track/:trackId" element={<TrackPage />} />
            <Route path="/collection/tracks" element={<LikedSongsPage />} />
            <Route path="/collection/*" element={<Navigate to="/collection/tracks" replace />} />
            <Route path="/genre/:viewId" element={<GenrePage />} />
            <Route path="/lyrics" element={<LyricsPage />} />
            <Route path="/preferences" element={<PreferencesPage />} />
            <Route path="/user/:username" element={<ProfilePage />} />
            <Route path="/content-feed" element={<WhatsNewPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </main>

      <RightSidebar />
      <NowPlayingBar />
      <MobileBottomNav />
      <Overlays />
    </div>
  );
};

export function App() {
  return (
    <BrowserRouter>
      <ShellContent />
    </BrowserRouter>
  );
}

export default App;
