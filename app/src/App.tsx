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
import { ExploreFeedPage } from './routes/ExploreFeedPage';
import { ImportMusicPage } from './routes/ImportMusicPage';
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
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const next = usePlayerStore((s) => s.next);
  const previous = usePlayerStore((s) => s.previous);
  const openModal = useUIStore((s) => s.openModal);
  const glassElevation = useUIStore((s) => s.glassElevation);
  const glassLegibility = useUIStore((s) => s.glassLegibility);
  const shellRef = useRef<HTMLDivElement>(null);
  const ambientAccent = (currentTrackId ? getAnyTrack(currentTrackId)?.accentColor : null) || '#8c6633';

  // Real-time 60fps pointer & touch specular refraction tracking for Liquid Glass surfaces
  useEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;
    let rafId = 0;
    let nextX = 50;
    let nextY = 20;

    const flushCoords = () => {
      rafId = 0;
      const angle = Math.round(((nextX - 50) * 1.4 + (nextY - 50) * 0.8 + 135) * 10) / 10;
      shell.style.setProperty('--pointer-x', `${nextX.toFixed(1)}%`);
      shell.style.setProperty('--pointer-y', `${nextY.toFixed(1)}%`);
      shell.style.setProperty('--refract-angle', `${angle}deg`);
    };

    const scheduleUpdate = (clientX: number, clientY: number) => {
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      nextX = Math.max(0, Math.min(100, (clientX / w) * 100));
      nextY = Math.max(0, Math.min(100, (clientY / h) * 100));
      if (!rafId) {
        rafId = window.requestAnimationFrame(flushCoords);
      }
    };

    const onPointerMove = (e: PointerEvent) => scheduleUpdate(e.clientX, e.clientY);
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches[0]) {
        scheduleUpdate(e.touches[0].clientX, e.touches[0].clientY);
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('touchmove', onTouchMove);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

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
      ref={shellRef}
      className="spotify-shell"
      data-testid="root"
      data-glass-elevation={glassElevation}
      data-glass-legibility={glassLegibility}
      data-playing={isPlaying ? 'true' : 'false'}
      style={{ '--ambient-accent': ambientAccent } as React.CSSProperties}
    >
      {/* Hidden SVG Optical Refraction Filter for Liquid Glass highlights */}
      <svg width="0" height="0" style={{ position: 'absolute', pointerEvents: 'none' }} aria-hidden="true">
        <defs>
          <filter id="liquid-glass-refract" x="-10%" y="-10%" width="120%" height="120%">
            <feTurbulence type="fractalNoise" baseFrequency="0.012 0.018" numOctaves="2" seed="7" result="noise" />
            <feGaussianBlur in="noise" stdDeviation="2.5" result="softNoise" />
            <feDisplacementMap in="SourceGraphic" in2="softNoise" scale="3" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </defs>
      </svg>
      <a href="#main-view" className="skip-link">
        Skip to main content
      </a>

      <GlobalNavBar />
      <LeftSidebar />

      <main className="main-view-panel panel-surface" id="main-view" tabIndex={-1}>
        <div
          ref={scrollRef}
          className="spotify-scroll"
          style={{
            flex: 1,
            overflowY: location.pathname === '/explore' ? 'hidden' : 'auto',
          }}
        >
          <div
            key={location.pathname.startsWith('/search') ? '/search' : location.pathname}
            className="route-transition-pane"
            style={{ height: location.pathname === '/explore' ? '100%' : 'auto', minHeight: '100%' }}
          >
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/home" element={<HomePage />} />
              <Route path="/explore" element={<ExploreFeedPage />} />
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
            <Route path="/import" element={<ImportMusicPage />} />
            <Route path="/user/:username" element={<ProfilePage />} />
              <Route path="/content-feed" element={<WhatsNewPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </div>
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
