import React, { useRef } from 'react';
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
  const isFullscreen = useUIStore((s) => s.isFullscreen);
  const fullscreenTab = useUIStore((s) => s.fullscreenTab);
  const openPlayerPopup = useUIStore((s) => s.openPlayerPopup);
  const showToast = useUIStore((s) => s.showToast);
  const spatialEnabled = useAudioProfileStore((s) => s.enabled);

  const progressRef = useRef<HTMLDivElement>(null);
  const volumeRef = useRef<HTMLDivElement>(null);

  const track = currentTrackId ? getAnyTrack(currentTrackId) : null;
  const isLiked = track ? likedTrackIds.includes(track.id) : false;
  const progressPct = durationMs > 0 ? Math.min(100, (positionMs / durationMs) * 100) : 0;
  const effectiveVolPct = muted ? 0 : Math.round(volume * 100);

  const handleSeekClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!progressRef.current || !durationMs) return;
    const rect = progressRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    seek(Math.floor(ratio * durationMs));
  };

  const handleVolumeClick = (e: React.MouseEvent) => {
    e.stopPropagation();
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
      onClick={() => {
        if (track) openPlayerPopup('player');
      }}
      style={
        track
          ? {
              cursor: 'pointer',
              background: `linear-gradient(105deg, ${track.accentColor}2e 0%, rgba(16, 16, 19, 0.72) 46%, rgba(11, 11, 13, 0.8) 100%)`,
            }
          : undefined
      }
    >
      {/* Left: Track Info */}
      <div
        style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, cursor: track ? 'pointer' : 'default' }}
        onClick={(e) => {
          e.stopPropagation();
          if (track) openPlayerPopup('player');
        }}
        title={track ? 'Open Now Playing & Lyrics pop-up' : undefined}
      >
        {track && (
          <>
            <img
              src={track.images[0]?.url}
              alt={track.name}
              referrerPolicy="no-referrer"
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
              <div
                style={{
                  fontSize: 14,
                  fontWeight: 600,
                  color: '#fff',
                  maxWidth: 190,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  textAlign: 'left',
                }}
              >
                {track.name}
              </div>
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
                {track.artists.map((a) => a.name).join(', ')}
              </div>
            </div>
            <button
              className="encore-icon-btn"
              aria-label={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
              title={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
              onClick={(e) => {
                e.stopPropagation();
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
                    backgroundColor: 'var(--verve-rose, #e35d6a)',
                    color: '#ffffff',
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
            onClick={(e) => {
              e.stopPropagation();
              toggleShuffle();
            }}
          >
            <Shuffle size={16} />
          </button>

          <button
            className="encore-icon-btn hide-on-mobile"
            aria-label="Previous"
            title="Previous"
            onClick={(e) => {
              e.stopPropagation();
              previous();
            }}
          >
            <SkipBack size={18} fill="currentColor" />
          </button>

          <button
            onClick={(e) => {
              e.stopPropagation();
              togglePlay();
            }}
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

          <button
            className="encore-icon-btn"
            aria-label="Next"
            title="Next"
            onClick={(e) => {
              e.stopPropagation();
              next(false);
            }}
          >
            <SkipForward size={18} fill="currentColor" />
          </button>

          <button
            className={`encore-icon-btn hide-on-mobile ${repeatMode !== 'off' ? 'active active-dot' : ''}`}
            aria-label="Repeat"
            title={`Repeat: ${repeatMode}`}
            onClick={(e) => {
              e.stopPropagation();
              cycleRepeat();
            }}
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
      <div
        className="hide-on-mobile"
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          className={`encore-icon-btn ${rightPanelMode === 'spatial' ? 'active active-dot' : spatialEnabled ? 'active' : ''}`}
          aria-label="Sound Studio"
          title={spatialEnabled ? 'Sound Studio (3D Active)' : 'Sound Studio'}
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
          className={`encore-icon-btn ${isFullscreen && fullscreenTab === 'lyrics' ? 'active active-dot' : ''}`}
          aria-label="Lyrics Pop-up"
          title="Lyrics"
          onClick={() => openPlayerPopup('lyrics')}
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
          aria-label="Open player pop-up"
          title="Expand player"
          onClick={() => openPlayerPopup('player')}
        >
          <Maximize2 size={16} />
        </button>
      </div>
    </footer>
  );
};
