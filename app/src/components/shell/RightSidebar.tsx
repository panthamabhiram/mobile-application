import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Laptop, ListMusic, Plus, Smartphone, Speaker, Trash2, X } from 'lucide-react';
import { getAnyArtist, getAnyTrack } from '../../services/MusicApiService';
import { localAudioEngine } from '../../services/LocalAudioEngine';
import { useLibraryStore } from '../../store/useLibraryStore';
import { usePlayerStore } from '../../store/usePlayerStore';
import { useUIStore } from '../../store/useUIStore';
import { formatCompactNumber } from '../../utils/artwork';
import { AiAgentsPanel } from './AiAgentsPanel';
import { SpatialAudioPanel } from './SpatialAudioPanel';

const LiveSpectrum: React.FC<{ isPlaying: boolean; accent: string }> = ({ isPlaying, accent }) => {
  const [bars, setBars] = useState<number[]>(new Array(16).fill(12));

  useEffect(() => {
    if (!isPlaying) {
      setBars(new Array(16).fill(8));
      return;
    }
    const buf = new Uint8Array(32);
    let raf = 0;
    const tick = () => {
      if (localAudioEngine.getFrequencyData(buf)) {
        const next: number[] = [];
        for (let i = 0; i < 16; i++) {
          next.push(Math.max(8, Math.round((buf[i] / 255) * 44)));
        }
        setBars(next);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying]);

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'flex-end',
        gap: 3,
        height: 48,
        padding: '8px 12px',
        backgroundColor: 'rgba(255,255,255,0.04)',
        borderRadius: 8,
      }}
      aria-label="Live Web Audio Spectrum"
    >
      {bars.map((h, i) => (
        <div
          key={i}
          style={{
            flex: 1,
            height: h,
            borderRadius: 2,
            backgroundColor: accent || 'var(--verve-accent, #dfa750)',
            opacity: isPlaying ? 0.9 : 0.35,
            transition: 'height 60ms linear',
          }}
        />
      ))}
    </div>
  );
};

export const RightSidebar: React.FC = () => {
  const navigate = useNavigate();
  const rightPanelMode = useUIStore((s) => s.rightPanelMode);
  const rightSidebarWidth = useUIStore((s) => s.rightSidebarWidth);
  const setRightPanelMode = useUIStore((s) => s.setRightPanelMode);
  const setRightSidebarWidth = useUIStore((s) => s.setRightSidebarWidth);
  const activeDeviceName = useUIStore((s) => s.activeDeviceName);
  const setActiveDeviceName = useUIStore((s) => s.setActiveDeviceName);
  const showToast = useUIStore((s) => s.showToast);

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const contextName = usePlayerStore((s) => s.contextName);
  const explicitQueue = usePlayerStore((s) => s.explicitQueue);
  const contextQueue = usePlayerStore((s) => s.contextQueue);
  const history = usePlayerStore((s) => s.history);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const clearExplicitQueue = usePlayerStore((s) => s.clearExplicitQueue);
  const removeFromExplicitQueue = usePlayerStore((s) => s.removeFromExplicitQueue);

  const likedTrackIds = useLibraryStore((s) => s.likedTrackIds);
  const followedArtistIds = useLibraryStore((s) => s.followedArtistIds);
  const toggleLikeTrack = useLibraryStore((s) => s.toggleLikeTrack);
  const toggleFollowArtist = useLibraryStore((s) => s.toggleFollowArtist);

  const [queueTab, setQueueTab] = useState<'queue' | 'recent'>('queue');
  const [dragging, setDragging] = useState(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(rightSidebarWidth);

  if (!rightPanelMode) return null;

  const currentTrack = currentTrackId ? getAnyTrack(currentTrackId) : null;
  const primaryArtist = currentTrack ? getAnyArtist(currentTrack.artists[0]?.id) : null;

  const handleMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    setDragging(true);
    startXRef.current = e.clientX;
    startWidthRef.current = rightSidebarWidth;

    const onMove = (ev: MouseEvent) => {
      setRightSidebarWidth(startWidthRef.current - (ev.clientX - startXRef.current));
    };
    const onUp = () => {
      setDragging(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <aside className="right-sidebar panel-surface" aria-label="Right Panel">
      <div
        className={`panel-resizer panel-resizer-left ${dragging ? 'dragging' : ''}`}
        onMouseDown={handleMouseDown}
        title="Drag to resize panel"
      />

      {/* Panel Header */}
      <div
        style={{
          height: 56,
          padding: '0 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: '1px solid rgba(255,255,255,0.06)',
        }}
      >
        <div style={{ fontWeight: 700, fontSize: 15 }}>
          {rightPanelMode === 'npv' && (contextName || 'Now Playing')}
          {rightPanelMode === 'queue' && 'Queue'}
          {rightPanelMode === 'devices' && 'Connect to a device'}
          {rightPanelMode === 'spatial' && 'Sound Studio'}
          {rightPanelMode === 'ai' && 'Verve AI DJ'}
        </div>
        <button
          className="encore-icon-btn"
          aria-label="Close panel"
          onClick={() => setRightPanelMode(null)}
        >
          <X size={18} />
        </button>
      </div>

      {/* Body */}
      <div className="spotify-scroll" style={{ flex: 1, padding: 16 }}>
        <div key={rightPanelMode} className="panel-transition-pane">
        {rightPanelMode === 'npv' && currentTrack && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <img
              src={currentTrack.images[0]?.url}
              alt={currentTrack.name}
              style={{ width: '100%', aspectRatio: '1 / 1', borderRadius: 8, objectFit: 'cover' }}
            />

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div style={{ minWidth: 0 }}>
                <button
                  onClick={() => navigate(`/track/${currentTrack.id}`)}
                  style={{ fontSize: 22, fontWeight: 800, textAlign: 'left', display: 'block', width: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                >
                  {currentTrack.name}
                </button>
                <div style={{ color: 'var(--text-subdued)', fontSize: 14 }}>
                  {currentTrack.artists.map((a, i) => (
                    <React.Fragment key={a.id}>
                      {i > 0 && ', '}
                      <button onClick={() => navigate(`/artist/${a.id}`)} style={{ color: 'inherit' }}>
                        {a.name}
                      </button>
                    </React.Fragment>
                  ))}
                </div>
              </div>
              <button
                className="encore-icon-btn"
                onClick={() => {
                  const added = toggleLikeTrack(currentTrack.id);
                  showToast(added ? 'Added to Liked Songs' : 'Removed from Liked Songs');
                }}
                aria-label="Save to Liked Songs"
              >
                {likedTrackIds.includes(currentTrack.id) ? (
                  <span
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: '50%',
                      background: 'var(--verve-accent, #dfa750)',
                      color: '#0b0b0d',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Check size={14} strokeWidth={3} />
                  </span>
                ) : (
                  <Plus size={20} />
                )}
              </button>
            </div>

            <LiveSpectrum isPlaying={isPlaying} accent={currentTrack.accentColor} />

            {/* About the Artist Card */}
            {primaryArtist && (
              <div
                style={{
                  backgroundColor: 'var(--background-highlight)',
                  borderRadius: 8,
                  overflow: 'hidden',
                }}
              >
                <div style={{ position: 'relative', height: 150 }}>
                  <img
                    src={primaryArtist.images[0]?.url}
                    alt={primaryArtist.name}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      inset: 0,
                      background: 'linear-gradient(180deg, rgba(0,0,0,0.5) 0%, transparent 60%)',
                      padding: 14,
                      fontWeight: 700,
                      fontSize: 15,
                    }}
                  >
                    About the artist
                  </div>
                </div>
                <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div>
                      <button
                        style={{ fontWeight: 700, fontSize: 16 }}
                        onClick={() => navigate(`/artist/${primaryArtist.id}`)}
                      >
                        {primaryArtist.name}
                      </button>
                      <div style={{ fontSize: 13, color: 'var(--text-subdued)' }}>
                        {formatCompactNumber(primaryArtist.monthlyListeners)} monthly listeners
                      </div>
                    </div>
                    <button
                      className="encore-btn encore-btn-bordered"
                      style={{ height: 30, fontSize: 13 }}
                      onClick={() => {
                        const followed = toggleFollowArtist(primaryArtist.id);
                        showToast(followed ? `Following ${primaryArtist.name}` : `Unfollowed ${primaryArtist.name}`);
                      }}
                    >
                      {followedArtistIds.includes(primaryArtist.id) ? 'Following' : 'Follow'}
                    </button>
                  </div>
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--text-subdued)', lineHeight: 1.45 }}>
                    {primaryArtist.bio}
                  </p>
                </div>
              </div>
            )}

            {/* Next in Queue preview */}
            {(explicitQueue[0] || contextQueue[0]) && (
              <div style={{ backgroundColor: 'var(--background-highlight)', borderRadius: 8, padding: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                  <span style={{ fontWeight: 700, fontSize: 14 }}>Next in queue</span>
                  <button
                    style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-subdued)' }}
                    onClick={() => setRightPanelMode('queue')}
                  >
                    Open queue
                  </button>
                </div>
                {(() => {
                  const nextTrack = getAnyTrack(explicitQueue[0] || contextQueue[0]);
                  if (!nextTrack) return null;
                  return (
                    <button
                      onClick={() => playTrack(nextTrack.id)}
                      style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left' }}
                    >
                      <img src={nextTrack.images[0]?.url} alt="" style={{ width: 42, height: 42, borderRadius: 4 }} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {nextTrack.name}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-subdued)' }}>
                          {nextTrack.artists.map((a) => a.name).join(', ')}
                        </div>
                      </div>
                    </button>
                  );
                })()}
              </div>
            )}
          </div>
        )}

        {rightPanelMode === 'queue' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className={`chip ${queueTab === 'queue' ? 'selected' : ''}`}
                onClick={() => setQueueTab('queue')}
              >
                Queue
              </button>
              <button
                className={`chip ${queueTab === 'recent' ? 'selected' : ''}`}
                onClick={() => setQueueTab('recent')}
              >
                Recently played
              </button>
            </div>

            {queueTab === 'queue' ? (
              <>
                {currentTrack && (
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-subdued)', marginBottom: 8 }}>
                      Now playing
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 6, borderRadius: 6, background: 'var(--background-tinted-base)' }}>
                      <img src={currentTrack.images[0]?.url} alt="" style={{ width: 42, height: 42, borderRadius: 4 }} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--spotify-green)' }}>{currentTrack.name}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-subdued)' }}>
                          {currentTrack.artists.map((a) => a.name).join(', ')}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {explicitQueue.length > 0 && (
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-subdued)' }}>Next in queue</span>
                      <button
                        className="encore-btn encore-btn-bordered"
                        style={{ height: 24, padding: '0 10px', fontSize: 12 }}
                        onClick={clearExplicitQueue}
                      >
                        Clear queue
                      </button>
                    </div>
                    {explicitQueue.map((id, idx) => {
                      const t = getAnyTrack(id);
                      if (!t) return null;
                      return (
                        <div
                          key={`${id}-${idx}`}
                          style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 4px', borderRadius: 6 }}
                        >
                          <img src={t.images[0]?.url} alt="" style={{ width: 40, height: 40, borderRadius: 4 }} />
                          <button onClick={() => playTrack(t.id)} style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                            <div style={{ fontWeight: 600, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.name}</div>
                            <div style={{ fontSize: 12, color: 'var(--text-subdued)' }}>{t.artists.map((a) => a.name).join(', ')}</div>
                          </button>
                          <button
                            className="encore-icon-btn"
                            aria-label="Remove from queue"
                            onClick={() => removeFromExplicitQueue(idx)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-subdued)', marginBottom: 8 }}>
                    Next from: {contextName || 'Demo Catalog'}
                  </div>
                  {contextQueue.length === 0 ? (
                    <div style={{ fontSize: 13, color: 'var(--text-subdued)', display: 'flex', alignItems: 'center', gap: 8 }}>
                      <ListMusic size={16} /> End of context queue
                    </div>
                  ) : (
                    contextQueue.map((id, idx) => {
                      const t = getAnyTrack(id);
                      if (!t) return null;
                      return (
                        <button
                          key={`${id}-${idx}`}
                          onClick={() => playTrack(t.id)}
                          style={{
                            width: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                            padding: '6px 4px',
                            borderRadius: 6,
                            textAlign: 'left',
                          }}
                        >
                          <img src={t.images[0]?.url} alt="" style={{ width: 40, height: 40, borderRadius: 4 }} />
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontWeight: 600, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.name}</div>
                            <div style={{ fontSize: 12, color: 'var(--text-subdued)' }}>{t.artists.map((a) => a.name).join(', ')}</div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </>
            ) : (
              <div>
                {history.length === 0 ? (
                  <p style={{ fontSize: 13, color: 'var(--text-subdued)' }}>Play some tracks to populate listening history.</p>
                ) : (
                  history.map((id, idx) => {
                    const t = getAnyTrack(id);
                    if (!t) return null;
                    return (
                      <button
                        key={`${id}-${idx}`}
                        onClick={() => playTrack(t.id)}
                        style={{
                          width: '100%',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          padding: '6px 4px',
                          textAlign: 'left',
                        }}
                      >
                        <img src={t.images[0]?.url} alt="" style={{ width: 40, height: 40, borderRadius: 4 }} />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: 14 }}>{t.name}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-subdued)' }}>{t.artists.map((a) => a.name).join(', ')}</div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
        )}

        {rightPanelMode === 'spatial' && <SpatialAudioPanel />}

        {rightPanelMode === 'ai' && <AiAgentsPanel />}

        {rightPanelMode === 'devices' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ padding: 14, borderRadius: 8, background: 'var(--verve-accent-soft, rgba(223, 167, 80, 0.14))', border: '1px solid var(--verve-accent-border, rgba(223, 167, 80, 0.42))' }}>
              <div style={{ fontSize: 12, color: 'var(--verve-accent-bright, #efc278)', fontWeight: 700, textTransform: 'uppercase' }}>
                Current device
              </div>
              <div style={{ fontSize: 15, fontWeight: 700, marginTop: 4 }}>{activeDeviceName}</div>
              <div style={{ fontSize: 12, color: 'var(--text-subdued)', marginTop: 4 }}>
                Web Audio API GainNode + Offline PCM Synth Active
              </div>
            </div>

            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-subdued)', marginTop: 8 }}>
              Simulated Connect Targets
            </div>

            {[
              { name: 'This Web Browser (Demo Synth)', icon: Laptop },
              { name: 'Living Room Studio Speaker', icon: Speaker },
              { name: 'Mobile Companion (Simulated)', icon: Smartphone },
            ].map((dev) => {
              const Icon = dev.icon;
              const selected = activeDeviceName === dev.name;
              return (
                <button
                  key={dev.name}
                  onClick={() => {
                    setActiveDeviceName(dev.name);
                    showToast(`Playback routed to ${dev.name}`);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    padding: '10px 12px',
                    borderRadius: 6,
                    background: selected ? 'var(--background-tinted-base)' : 'transparent',
                    color: selected ? 'var(--verve-accent-bright, #efc278)' : '#f5f3ee',
                    textAlign: 'left',
                  }}
                >
                  <Icon size={20} />
                  <span style={{ fontSize: 14, fontWeight: 600 }}>{dev.name}</span>
                </button>
              );
            })}
          </div>
        )}
        </div>
      </div>
    </aside>
  );
};
