import React, { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AudioWaveform,
  Check,
  ListMusic,
  Maximize2,
  Mic2,
  MonitorSpeaker,
  Pause,
  Play,
  PlaySquare,
  Plus,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { getAnyTrack } from '../../services/MusicApiService';
import { useAudioProfileStore } from '../../store/useAudioProfileStore';
import { useLibraryStore } from '../../store/useLibraryStore';
import { usePlayerStore } from '../../store/usePlayerStore';
import { useUIStore } from '../../store/useUIStore';
import { formatDuration } from '../../utils/artwork';

export const NowPlayingBar: React.FC = () => {
  const navigate = useNavigate();

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const positionMs = usePlayerStore((s) => s.positionMs);
  const durationMs = usePlayerStore((s) => s.durationMs);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);

  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const next = usePlayerStore((s) => s.next);
  const previous = usePlayerStore((s) => s.previous);
  const seek = usePlayerStore((s) => s.seek);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);

  const likedTrackIds = useLibraryStore((s) => s.likedTrackIds);
  const toggleLikeTrack = useLibraryStore((s) => s.toggleLikeTrack);

  const rightPanelMode = useUIStore((s) => s.rightPanelMode);
  const toggleRightPanel = useUIStore((s) => s.toggleRightPanel);
  const setFullscreen = useUIStore((s) => s.setFullscreen);
  const showToast = useUIStore((s) => s.showToast);
  const spatialEnabled = useAudioProfileStore((s) => s.enabled);
  const activeStreamInfo = useAudioProfileStore((s) => s.activeStreamInfo);

  const progressRef = useRef<HTMLDivElement>(null);
  const volumeRef = useRef<HTMLDivElement>(null);

  const track = currentTrackId ? getAnyTrack(currentTrackId) : null;
  const isLiked = track ? likedTrackIds.includes(track.id) : false;
  const progressPct = durationMs > 0 ? Math.min(100, (positionMs / durationMs) * 100) : 0;
  const effectiveVolPct = muted ? 0 : Math.round(volume * 100);

  const handleSeekClick = (e: React.MouseEvent) => {
    if (!progressRef.current || !durationMs) return;
    const rect = progressRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    seek(Math.floor(ratio * durationMs));
  };

  const handleVolumeClick = (e: React.MouseEvent) => {
    if (!volumeRef.current) return;
    const rect = volumeRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setVolume(ratio);
  };

  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  return (
    <footer
      className="now-playing-bar"
      data-testid="now-playing-bar"
      style={
        track
          ? {
              background: `linear-gradient(105deg, ${track.accentColor}44 0%, rgba(16, 20, 26, 0.56) 46%, rgba(12, 16, 22, 0.62) 100%)`,
            }
          : undefined
      }
    >
      {/* Left: Track Info */}
      <div
        style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}
        onClick={() => {
          if (track && window.innerWidth <= 767) {
            setFullscreen(true);
          }
        }}
      >
        {track && (
          <>
            <img
              src={track.images[0]?.url}
              alt={track.name}
              referrerPolicy="no-referrer"
              onClick={(e) => {
                if (window.innerWidth <= 767) return;
                e.stopPropagation();
                navigate(`/album/${track.albumId}`);
              }}
              className="npb-cover-img"
              style={{
                width: 56,
                height: 56,
                borderRadius: 4,
                objectFit: 'cover',
                cursor: 'pointer',
                flexShrink: 0,
                boxShadow: '0 2px 8px rgba(0,0,0,0.45)',
              }}
            />
            <div style={{ minWidth: 0, flex: 1 }}>
              <button
                onClick={(e) => {
                  if (window.innerWidth <= 767) return;
                  e.stopPropagation();
                  navigate(`/track/${track.id}`);
                }}
                style={{
                  fontSize: 14,
                  fontWeight: 600,
                  color: '#fff',
                  display: 'block',
                  width: '100%',
                  maxWidth: 190,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  textAlign: 'left',
                }}
              >
                {track.name}
              </button>
              <div
                style={{
                  fontSize: 12,
                  color: 'var(--text-subdued)',
                  maxWidth: 190,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {track.artists.map((a, idx) => (
                  <React.Fragment key={a.id}>
                    {idx > 0 && ', '}
                    <button
                      onClick={(e) => {
                        if (window.innerWidth <= 767) return;
                        e.stopPropagation();
                        navigate(`/artist/${a.id}`);
                      }}
                      style={{ color: 'inherit' }}
                    >
                      {a.name}
                    </button>
                  </React.Fragment>
                ))}
                <span
                  className="npb-mobile-quality"
                  style={{
                    display: 'none',
                    marginLeft: 6,
                    fontSize: 10,
                    fontWeight: 700,
                    color: '#00e5ff',
                    letterSpacing: '0.03em',
                  }}
                >
                  •{' '}
                  {activeStreamInfo.isLossless
                    ? activeStreamInfo.codec
                    : activeStreamInfo.isPreview
                    ? '30s'
                    : `${activeStreamInfo.bitrateKbps || 320}K`}
                </span>
              </div>
            </div>
            <button
              className="encore-icon-btn"
              aria-label={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
              title={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
              onClick={() => {
                const added = toggleLikeTrack(track.id);
                showToast(added ? 'Added to Liked Songs' : 'Removed from Liked Songs');
              }}
            >
              {isLiked ? (
                <span
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: '50%',
                    backgroundColor: '#1ed760',
                    color: '#000',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Check size={12} strokeWidth={3} />
                </span>
              ) : (
                <span
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: '50%',
                    border: '1.5px solid var(--text-subdued)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Plus size={12} />
                </span>
              )}
            </button>
          </>
        )}
      </div>

      {/* Center: Playback Controls & Progress Bar */}
      <div className="npb-center-controls" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, width: '100%' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <button
            className={`encore-icon-btn hide-on-mobile ${shuffle ? 'active active-dot' : ''}`}
            aria-label="Enable shuffle"
            title="Shuffle"
            onClick={toggleShuffle}
          >
            <Shuffle size={16} />
          </button>

          <button className="encore-icon-btn hide-on-mobile" aria-label="Previous" title="Previous" onClick={previous}>
            <SkipBack size={18} fill="currentColor" />
          </button>

          <button
            onClick={togglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
            style={{
              width: 34,
              height: 34,
              borderRadius: '50%',
              backgroundColor: '#ffffff',
              color: '#000000',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'transform 100ms ease',
            }}
          >
            {isPlaying ? <Pause size={17} fill="#000" /> : <Play size={17} fill="#000" style={{ marginLeft: 2 }} />}
          </button>

          <button className="encore-icon-btn" aria-label="Next" title="Next" onClick={() => next(false)}>
            <SkipForward size={18} fill="currentColor" />
          </button>

          <button
            className={`encore-icon-btn hide-on-mobile ${repeatMode !== 'off' ? 'active active-dot' : ''}`}
            aria-label="Repeat"
            title={`Repeat: ${repeatMode}`}
            onClick={cycleRepeat}
          >
            {repeatMode === 'track' ? <Repeat1 size={17} /> : <Repeat size={17} />}
          </button>
        </div>

        <div className="npb-progress-row" style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%', maxWidth: 620 }}>
          <span
            className="npb-time-label"
            style={{
              fontSize: 11,
              color: 'var(--text-subdued)',
              fontFamily: 'var(--encore-bodyMono-font-stack)',
              minWidth: 34,
              textAlign: 'right',
            }}
          >
            {formatDuration(positionMs)}
          </span>

          <div
            ref={progressRef}
            className="range-slider"
            onClick={handleSeekClick}
            role="slider"
            aria-label="Playback progress"
            aria-valuemin={0}
            aria-valuemax={durationMs}
            aria-valuenow={positionMs}
          >
            <div className="range-track">
              <div className="range-fill" style={{ width: `${progressPct}%` }}>
                <span className="range-thumb" />
              </div>
            </div>
          </div>

          <span
            className="npb-time-label"
            style={{
              fontSize: 11,
              color: 'var(--text-subdued)',
              fontFamily: 'var(--encore-bodyMono-font-stack)',
              minWidth: 34,
            }}
          >
            {formatDuration(durationMs)}
          </span>
        </div>
      </div>

      {/* Right: Utility & Volume */}
      <div className="hide-on-mobile" style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>
        <button
          onClick={() => toggleRightPanel('spatial')}
          title={`${activeStreamInfo.sourceLabel} • Click to change quality or load FLAC/WAV`}
          aria-label="Audio Quality and DSP Settings"
          style={{
            fontSize: 10.5,
            fontWeight: 800,
            padding: '3px 8px',
            borderRadius: 999,
            border: activeStreamInfo.isLossless
              ? '1px solid rgba(16,185,129,0.55)'
              : '1px solid rgba(255,255,255,0.16)',
            backgroundColor: activeStreamInfo.isLossless
              ? 'rgba(16,185,129,0.18)'
              : 'rgba(255,255,255,0.06)',
            color: activeStreamInfo.isLossless
              ? '#34d399'
              : activeStreamInfo.isPreview
              ? '#fbbf24'
              : '#e5e7eb',
            marginRight: 4,
            whiteSpace: 'nowrap',
          }}
        >
          {activeStreamInfo.isLossless
            ? activeStreamInfo.codec
            : activeStreamInfo.isPreview
            ? '30s Preview'
            : `${activeStreamInfo.bitrateKbps || 320}k AAC`}
        </button>

        <button
          className={`encore-icon-btn ${rightPanelMode === 'spatial' ? 'active active-dot' : spatialEnabled ? 'active' : ''}`}
          aria-label="Spatial Audio Studio"
          title={spatialEnabled ? 'Spatial Atmos 3D DSP (Active)' : 'Spatial Audio Studio'}
          onClick={() => toggleRightPanel('spatial')}
        >
          <AudioWaveform size={17} />
        </button>

        <button
          className={`encore-icon-btn ${rightPanelMode === 'npv' ? 'active active-dot' : ''}`}
          aria-label="Now Playing View"
          title="Now Playing View"
          onClick={() => toggleRightPanel('npv')}
        >
          <PlaySquare size={17} />
        </button>

        <button
          className={`encore-icon-btn ${window.location.pathname === '/lyrics' ? 'active active-dot' : ''}`}
          aria-label="Lyrics"
          title="Lyrics"
          onClick={() => navigate('/lyrics')}
        >
          <Mic2 size={17} />
        </button>

        <button
          className={`encore-icon-btn ${rightPanelMode === 'queue' ? 'active active-dot' : ''}`}
          aria-label="Queue"
          title="Queue"
          onClick={() => toggleRightPanel('queue')}
        >
          <ListMusic size={17} />
        </button>

        <button
          className={`encore-icon-btn ${rightPanelMode === 'devices' ? 'active active-dot' : ''}`}
          aria-label="Connect to a device"
          title="Connect to a device"
          onClick={() => toggleRightPanel('devices')}
        >
          <MonitorSpeaker size={17} />
        </button>

        <button
          className="encore-icon-btn"
          aria-label={muted ? 'Unmute' : 'Mute'}
          title={muted ? 'Unmute' : 'Mute'}
          onClick={toggleMute}
        >
          <VolumeIcon size={18} />
        </button>

        <div
          ref={volumeRef}
          className="range-slider"
          style={{ width: 96, flex: 'none' }}
          onClick={handleVolumeClick}
          role="slider"
          aria-label="Volume"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={effectiveVolPct}
        >
          <div className="range-track">
            <div className="range-fill" style={{ width: `${effectiveVolPct}%` }}>
              <span className="range-thumb" />
            </div>
          </div>
        </div>

        <button
          className="encore-icon-btn"
          aria-label="Full screen"
          title="Full screen"
          onClick={() => setFullscreen(true)}
        >
          <Maximize2 size={16} />
        </button>
      </div>
    </footer>
  );
};
