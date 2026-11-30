import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AudioWaveform, Check, ChevronDown, ChevronRight, Disc3, Heart, Link2, ListMusic, ListPlus, Mic2, Minimize2, Pause, Play, Plus, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Trash2, User, X } from 'lucide-react';
import { getAnyArtist, getAnyTrack } from '../../services/MusicApiService';
import { useLibraryStore } from '../../store/useLibraryStore';
import { usePlayerStore } from '../../store/usePlayerStore';
import { useUIStore } from '../../store/useUIStore';
import { formatCompactNumber, formatDuration } from '../../utils/artwork';
import { AuthModal } from '../auth/AuthModal';

export const Overlays: React.FC = () => {
  const navigate = useNavigate();

  const contextMenu = useUIStore((s) => s.contextMenu);
  const closeContextMenu = useUIStore((s) => s.closeContextMenu);
  const modal = useUIStore((s) => s.modal);
  const closeModal = useUIStore((s) => s.closeModal);
  const toasts = useUIStore((s) => s.toasts);
  const showToast = useUIStore((s) => s.showToast);
  const isFullscreen = useUIStore((s) => s.isFullscreen);
  const setFullscreen = useUIStore((s) => s.setFullscreen);
  const toggleRightPanel = useUIStore((s) => s.toggleRightPanel);

  const playlists = useLibraryStore((s) => s.playlists);
  const likedTrackIds = useLibraryStore((s) => s.likedTrackIds);
  const toggleLikeTrack = useLibraryStore((s) => s.toggleLikeTrack);
  const addTrackToPlaylist = useLibraryStore((s) => s.addTrackToPlaylist);
  const removeTrackFromPlaylist = useLibraryStore((s) => s.removeTrackFromPlaylist);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const updatePlaylist = useLibraryStore((s) => s.updatePlaylist);

  const addToQueue = usePlayerStore((s) => s.addToQueue);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const positionMs = usePlayerStore((s) => s.positionMs);
  const durationMs = usePlayerStore((s) => s.durationMs);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const next = usePlayerStore((s) => s.next);
  const previous = usePlayerStore((s) => s.previous);
  const seek = usePlayerStore((s) => s.seek);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);

  const [submenuOpen, setSubmenuOpen] = useState(false);
  const [mobileShowLyrics, setMobileShowLyrics] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');

  useEffect(() => {
    setSubmenuOpen(false);
  }, [contextMenu]);

  useEffect(() => {
    if (modal?.type === 'editPlaylist') {
      const pl = playlists.find((p) => p.id === modal.playlistId);
      if (pl) {
        setEditName(pl.name);
        setEditDesc(pl.description);
      }
    }
  }, [modal, playlists]);

  useEffect(() => {
    const onGlobalClick = () => closeContextMenu();
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeContextMenu();
        closeModal();
        setFullscreen(false);
      }
    };
    window.addEventListener('click', onGlobalClick);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('click', onGlobalClick);
      window.removeEventListener('keydown', onEsc);
    };
  }, [closeContextMenu, closeModal, setFullscreen]);

  const contextTrack = contextMenu?.type === 'track' ? getAnyTrack(contextMenu.id) : null;
  const fsTrack = currentTrackId ? getAnyTrack(currentTrackId) : null;

  return (
    <>
      {/* Context Menu */}
      {contextMenu && contextTrack && (
        <div
          className="context-menu"
          role="menu"
          style={{
            left: Math.min(contextMenu.x, window.innerWidth - 260),
            top: Math.min(contextMenu.y, window.innerHeight - 280),
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            className="context-menu-item"
            onClick={() => {
              addToQueue(contextTrack.id);
              showToast(`Added "${contextTrack.name}" to queue`);
              closeContextMenu();
            }}
          >
            <span>Add to queue</span>
            <ListPlus size={15} />
          </button>

          <button
            className="context-menu-item"
            onClick={() => {
              const added = toggleLikeTrack(contextTrack.id);
              showToast(added ? 'Added to Liked Songs' : 'Removed from Liked Songs');
              closeContextMenu();
            }}
          >
            <span>{likedTrackIds.includes(contextTrack.id) ? 'Remove from Liked Songs' : 'Save to your Liked Songs'}</span>
            <Heart size={15} fill={likedTrackIds.includes(contextTrack.id) ? '#1ed760' : 'none'} />
          </button>

          <div
            style={{ position: 'relative' }}
            onMouseEnter={() => setSubmenuOpen(true)}
            onMouseLeave={() => setSubmenuOpen(false)}
          >
            <button className="context-menu-item">
              <span>Add to playlist</span>
              <ChevronRight size={15} />
            </button>
            {submenuOpen && (
              <div
                className="context-menu"
                style={{ left: '100%', top: 0, width: 210 }}
              >
                <button
                  className="context-menu-item"
                  onClick={() => {
                    const pl = createPlaylist();
                    addTrackToPlaylist(pl.id, contextTrack.id);
                    showToast(`Added to "${pl.name}"`);
                    closeContextMenu();
                  }}
                >
                  <span>New playlist</span>
                  <Plus size={15} />
                </button>
                <div className="context-menu-divider" />
                {playlists.map((pl) => (
                  <button
                    key={pl.id}
                    className="context-menu-item"
                    onClick={() => {
                      addTrackToPlaylist(pl.id, contextTrack.id);
                      showToast(`Added to "${pl.name}"`);
                      closeContextMenu();
                    }}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{pl.name}</span>
                    {pl.trackIds.includes(contextTrack.id) && <Check size={14} color="#1ed760" />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {contextMenu.playlistId && (
            <button
              className="context-menu-item"
              onClick={() => {
                removeTrackFromPlaylist(contextMenu.playlistId!, contextTrack.id);
                showToast('Removed from playlist');
                closeContextMenu();
              }}
            >
              <span>Remove from this playlist</span>
              <Trash2 size={15} />
            </button>
          )}

          <div className="context-menu-divider" />

          <button
            className="context-menu-item"
            onClick={() => {
              navigate(`/artist/${contextTrack.artists[0].id}`);
              closeContextMenu();
            }}
          >
            <span>Go to artist</span>
            <User size={15} />
          </button>

          <button
            className="context-menu-item"
            onClick={() => {
              navigate(`/album/${contextTrack.albumId}`);
              closeContextMenu();
            }}
          >
            <span>Go to album</span>
            <Disc3 size={15} />
          </button>

          <button
            className="context-menu-item"
            onClick={() => {
              void navigator.clipboard?.writeText(`${window.location.origin}/track/${contextTrack.id}`);
              showToast('Link copied to clipboard');
              closeContextMenu();
            }}
          >
            <span>Share / Copy link</span>
            <Link2 size={15} />
          </button>
        </div>
      )}

      {/* Modals */}
      {modal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={closeModal}>
          {modal.type === 'auth' ? (
            <AuthModal onClose={closeModal} />
          ) : (
            <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            {modal.type === 'editPlaylist' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  updatePlaylist(modal.playlistId, { name: editName, description: editDesc });
                  showToast('Playlist details updated');
                  closeModal();
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                  <h2 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>Edit details</h2>
                  <button type="button" className="encore-icon-btn" onClick={closeModal}>
                    <X size={18} />
                  </button>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <input
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    placeholder="Playlist name"
                    style={{
                      background: '#3e3e3e',
                      border: '1px solid transparent',
                      borderRadius: 4,
                      padding: '10px 12px',
                      color: '#fff',
                      fontSize: 14,
                    }}
                  />
                  <textarea
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                    placeholder="Add an optional description"
                    rows={3}
                    style={{
                      background: '#3e3e3e',
                      border: '1px solid transparent',
                      borderRadius: 4,
                      padding: '10px 12px',
                      color: '#fff',
                      fontSize: 14,
                      resize: 'none',
                    }}
                  />
                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 6 }}>
                    <button type="submit" className="encore-btn encore-btn-white" style={{ padding: '10px 26px' }}>
                      Save
                    </button>
                  </div>
                </div>
              </form>
            )}

            {modal.type === 'aboutArtist' && (() => {
              const art = getAnyArtist(modal.artistId);
              if (!art) return null;
              return (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                    <h2 style={{ margin: 0, fontSize: 24, fontWeight: 800 }}>{art.name}</h2>
                    <button className="encore-icon-btn" onClick={closeModal}>
                      <X size={18} />
                    </button>
                  </div>
                  <img
                    src={art.images[0]?.url}
                    alt={art.name}
                    style={{ width: '100%', height: 220, objectFit: 'cover', borderRadius: 8, marginBottom: 14 }}
                  />
                  <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 4 }}>
                    {formatCompactNumber(art.monthlyListeners)}
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-subdued)', marginBottom: 12 }}>Monthly Listeners</div>
                  <p style={{ margin: 0, fontSize: 14, color: 'var(--text-subdued)', lineHeight: 1.55 }}>{art.bio}</p>
                </div>
              );
            })()}

            {modal.type === 'shortcuts' && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                  <h2 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>Keyboard Shortcuts</h2>
                  <button className="encore-icon-btn" onClick={closeModal}>
                    <X size={18} />
                  </button>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 14 }}>
                  {[
                    ['Play / Pause', 'Space'],
                    ['Focus Search', 'Ctrl + K'],
                    ['Next Track', 'Shift + ArrowRight'],
                    ['Previous Track', 'Shift + ArrowLeft'],
                    ['Close Modal / Fullscreen', 'Esc'],
                  ].map(([label, key]) => (
                    <div key={label} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
                      <span>{label}</span>
                      <kbd style={{ background: '#3e3e3e', padding: '2px 8px', borderRadius: 4, fontSize: 12 }}>{key}</kbd>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {modal.type === 'oauthInfo' && (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                  <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Verve Full-Audio Engine Active</h2>
                  <button className="encore-icon-btn" onClick={closeModal}>
                    <X size={18} />
                  </button>
                </div>
                <p style={{ fontSize: 14, color: 'var(--text-subdued)', lineHeight: 1.55, marginTop: 0 }}>
                  Running on <strong style={{ color: '#10b981' }}>Verve FastAPI + Python Backend</strong>:
                  searches any language (Telugu, Hindi, Tamil, English, K-Pop) via <code>ytmusicapi</code>, streams
                  <strong> full-length songs</strong> with HTTP <code>206 Partial Content</code> byte-range seeking via{' '}
                  <code>/api/stream/&#123;id&#125;</code>, fetches time-synced LRC lyrics, and scopes your library by authenticated user.
                </p>
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
                  <button className="encore-btn encore-btn-green" style={{ padding: '10px 22px' }} onClick={closeModal}>
                    Got it
                  </button>
                </div>
              </div>
            )}
          </div>
          )}
        </div>
      )}

      {/* Fullscreen Player Overlay */}
      {isFullscreen && fsTrack && (
        <>
          {/* Desktop Fullscreen Layout (unchanged) */}
          <div
            className="full-player-desktop"
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 1200,
              background: `linear-gradient(160deg, ${fsTrack.accentColor} 0%, #121212 75%)`,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              padding: 36,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 13, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', opacity: 0.85 }}>
                Playing from Verve
              </span>
              <button className="encore-icon-btn" onClick={() => setFullscreen(false)} aria-label="Exit fullscreen">
                <Minimize2 size={22} />
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 36, maxWidth: 1000, margin: '0 auto', width: '100%' }}>
              <img
                src={fsTrack.images[0]?.url}
                alt={fsTrack.name}
                style={{ width: 280, height: 280, borderRadius: 10, boxShadow: '0 18px 48px rgba(0,0,0,0.6)' }}
              />
              <div style={{ flex: 1 }}>
                <h1 style={{ fontSize: 48, fontWeight: 800, margin: '0 0 8px' }}>{fsTrack.name}</h1>
                <div style={{ fontSize: 20, color: 'rgba(255,255,255,0.8)', marginBottom: 24 }}>
                  {fsTrack.artists.map((a) => a.name).join(', ')}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {fsTrack.lyrics.map((line, i) => {
                    const nextLine = fsTrack.lyrics[i + 1];
                    const active = positionMs >= line.timeMs && (!nextLine || positionMs < nextLine.timeMs);
                    return (
                      <div
                        key={i}
                        style={{
                          fontSize: active ? 24 : 18,
                          fontWeight: active ? 800 : 500,
                          color: active ? '#ffffff' : 'rgba(255,255,255,0.45)',
                          transition: 'all 180ms ease',
                        }}
                      >
                        {line.words}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
                <button className="encore-icon-btn" onClick={previous}>
                  <SkipBack size={26} fill="currentColor" />
                </button>
                <button
                  onClick={togglePlay}
                  style={{
                    width: 56,
                    height: 56,
                    borderRadius: '50%',
                    background: '#fff',
                    color: '#000',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {isPlaying ? <Pause size={26} fill="#000" /> : <Play size={26} fill="#000" style={{ marginLeft: 3 }} />}
                </button>
                <button className="encore-icon-btn" onClick={() => next(false)}>
                  <SkipForward size={26} fill="currentColor" />
                </button>
              </div>
              <div style={{ fontSize: 13, fontFamily: 'var(--encore-bodyMono-font-stack)', opacity: 0.85 }}>
                {formatDuration(positionMs)} / {formatDuration(durationMs)}
              </div>
            </div>
          </div>

          {/* Mobile Fullscreen Sheet (SatvikX Now Playing + Apple Liquid Glass) */}
          <div
            className="full-player-mobile"
            style={{
              display: 'none',
              position: 'fixed',
              inset: 0,
              zIndex: 1200,
              background: `radial-gradient(circle at var(--pointer-x, 50%) var(--pointer-y, 25%), ${fsTrack.accentColor}52 0%, rgba(16, 20, 28, 0.88) 48%, rgba(8, 10, 14, 0.96) 100%)`,
              flexDirection: 'column',
              justifyContent: 'space-between',
              padding: 'max(16px, env(safe-area-inset-top)) 22px max(22px, env(safe-area-inset-bottom))',
            }}
          >
            {/* Top Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <button
                className="encore-icon-btn"
                onClick={() => setFullscreen(false)}
                aria-label="Collapse player"
              >
                <ChevronDown size={26} />
              </button>
              <div style={{ textAlign: 'center', minWidth: 0, flex: 1, padding: '0 12px' }}>
                <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.68)' }}>
                  PLAYING FROM ARTIST
                </div>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {fsTrack.artists[0]?.name || 'Verve'}
                </div>
              </div>
              <button
                className="encore-icon-btn"
                onClick={() => {
                  setFullscreen(false);
                  toggleRightPanel('queue');
                }}
                aria-label="Open queue"
              >
                <ListMusic size={22} />
              </button>
            </div>

            {/* Artwork or Lyrics */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 1, minHeight: 0, padding: '14px 0' }}>
              {mobileShowLyrics ? (
                <div
                  style={{
                    width: '100%',
                    maxHeight: '100%',
                    overflowY: 'auto',
                    padding: '12px 4px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 14,
                  }}
                >
                  {fsTrack.lyrics.length > 0 ? (
                    fsTrack.lyrics.map((line, i) => {
                      const nextLine = fsTrack.lyrics[i + 1];
                      const active = positionMs >= line.timeMs && (!nextLine || positionMs < nextLine.timeMs);
                      return (
                        <div
                          key={i}
                          style={{
                            fontSize: active ? 22 : 17,
                            fontWeight: active ? 800 : 600,
                            color: active ? '#ffffff' : 'rgba(255,255,255,0.45)',
                            lineHeight: 1.35,
                          }}
                        >
                          {line.words}
                        </div>
                      );
                    })
                  ) : (
                    <div style={{ textAlign: 'center', color: 'rgba(255,255,255,0.6)', fontSize: 15 }}>
                      No synced lyrics available for this track.
                    </div>
                  )}
                </div>
              ) : (
                <div
                  style={{
                    padding: 6,
                    borderRadius: 18,
                    background: 'linear-gradient(145deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0.04) 100%)',
                    border: '1px solid rgba(255,255,255,0.22)',
                    boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.32), 0 24px 56px rgba(0,0,0,0.68)',
                  }}
                >
                  <img
                    src={fsTrack.images[0]?.url}
                    alt={fsTrack.name}
                    referrerPolicy="no-referrer"
                    style={{
                      width: 'min(80vw, 316px)',
                      height: 'min(80vw, 316px)',
                      objectFit: 'cover',
                      borderRadius: 14,
                      display: 'block',
                    }}
                  />
                </div>
              )}
            </div>

            {/* Track Info + Like */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 21, fontWeight: 800, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {fsTrack.name}
                  </div>
                  <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.72)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {fsTrack.artists.map((a) => a.name).join(', ')}
                  </div>
                </div>
                <button
                  className="encore-icon-btn"
                  aria-label="Toggle Liked"
                  onClick={() => {
                    const added = toggleLikeTrack(fsTrack.id);
                    showToast(added ? 'Added to Liked Songs' : 'Removed from Liked Songs');
                  }}
                >
                  <Heart
                    size={26}
                    color={likedTrackIds.includes(fsTrack.id) ? '#1ed760' : '#ffffff'}
                    fill={likedTrackIds.includes(fsTrack.id) ? '#1ed760' : 'none'}
                  />
                </button>
              </div>

              {/* Seek Bar */}
              <div>
                <div
                  className="range-slider"
                  role="slider"
                  aria-label="Playback progress"
                  aria-valuemin={0}
                  aria-valuemax={durationMs}
                  aria-valuenow={positionMs}
                  style={{ height: 18, cursor: 'pointer' }}
                  onClick={(e) => {
                    if (!durationMs) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                    seek(Math.floor(ratio * durationMs));
                  }}
                >
                  <div className="range-track" style={{ height: 5, background: 'rgba(255,255,255,0.22)' }}>
                    <div
                      className="range-fill"
                      style={{
                        width: `${durationMs > 0 ? Math.min(100, (positionMs / durationMs) * 100) : 0}%`,
                        background: '#ffffff',
                      }}
                    >
                      <span className="range-thumb" style={{ opacity: 1, width: 12, height: 12 }} />
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'rgba(255,255,255,0.65)', marginTop: 4 }}>
                  <span>{formatDuration(positionMs)}</span>
                  <span>{formatDuration(durationMs)}</span>
                </div>
              </div>

              {/* Transport Controls */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 4px' }}>
                <button
                  className={`encore-icon-btn ${shuffle ? 'active' : ''}`}
                  onClick={toggleShuffle}
                  aria-label="Shuffle"
                >
                  <Shuffle size={22} color={shuffle ? '#1ed760' : '#ffffff'} />
                </button>
                <button className="encore-icon-btn" onClick={previous} aria-label="Previous">
                  <SkipBack size={30} fill="currentColor" />
                </button>
                <button
                  onClick={togglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  style={{
                    width: 64,
                    height: 64,
                    borderRadius: '50%',
                    background: '#ffffff',
                    color: '#000000',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
                  }}
                >
                  {isPlaying ? <Pause size={28} fill="#000" /> : <Play size={28} fill="#000" style={{ marginLeft: 3 }} />}
                </button>
                <button className="encore-icon-btn" onClick={() => next(false)} aria-label="Next">
                  <SkipForward size={30} fill="currentColor" />
                </button>
                <button
                  className={`encore-icon-btn ${repeatMode !== 'off' ? 'active' : ''}`}
                  onClick={cycleRepeat}
                  aria-label="Repeat"
                >
                  {repeatMode === 'track' ? (
                    <Repeat1 size={22} color="#1ed760" />
                  ) : (
                    <Repeat size={22} color={repeatMode !== 'off' ? '#1ed760' : '#ffffff'} />
                  )}
                </button>
              </div>

              {/* Bottom Utility Row */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-around',
                  padding: '8px 14px',
                  borderRadius: 16,
                  background: 'linear-gradient(135deg, rgba(255,255,255,0.11) 0%, rgba(255,255,255,0.04) 100%)',
                  backdropFilter: 'blur(20px) saturate(180%)',
                  border: '1px solid rgba(255,255,255,0.16)',
                  boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.2)',
                }}
              >
                <button
                  className="encore-icon-btn"
                  onClick={() => setMobileShowLyrics((v) => !v)}
                  aria-label="Toggle Lyrics"
                >
                  <Mic2 size={20} color={mobileShowLyrics ? '#1ed760' : 'rgba(255,255,255,0.75)'} />
                </button>
                <button
                  className="encore-icon-btn"
                  onClick={() => {
                    setFullscreen(false);
                    toggleRightPanel('spatial');
                  }}
                  aria-label="Audio Quality and DSP"
                >
                  <AudioWaveform size={20} color="rgba(255,255,255,0.75)" />
                </button>
                <button
                  className="encore-icon-btn"
                  onClick={() => {
                    setFullscreen(false);
                    toggleRightPanel('queue');
                  }}
                  aria-label="Queue"
                >
                  <ListMusic size={20} color="rgba(255,255,255,0.75)" />
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Snackbar Toast Queue */}
      <div className="snackbar-container" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="snackbar-toast">
            {t.text}
          </div>
        ))}
      </div>
    </>
  );
};
