import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Clock, MoreHorizontal, Pause, Play, Plus } from 'lucide-react';
import { EntityCard } from '../cards/EntityCard';
import { TrackObject } from '../../types/spotify';
import { useLibraryStore } from '../../store/useLibraryStore';
import { usePlayerStore } from '../../store/usePlayerStore';
import { useUIStore } from '../../store/useUIStore';
import { formatCompactNumber, formatDuration } from '../../utils/artwork';

interface TracklistGridProps {
  tracks: TrackObject[];
  variant?: 'playlist' | 'album' | 'artist';
  contextUri: string;
  contextName: string;
  playlistId?: string;
  showHeader?: boolean;
  allowGridMode?: boolean;
}

export const TracklistGrid: React.FC<TracklistGridProps> = ({
  tracks,
  variant = 'playlist',
  contextUri,
  contextName,
  playlistId,
  showHeader = true,
  allowGridMode = true,
}) => {
  const navigate = useNavigate();

  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const togglePlay = usePlayerStore((s) => s.togglePlay);

  const likedTrackIds = useLibraryStore((s) => s.likedTrackIds);
  const toggleLikeTrack = useLibraryStore((s) => s.toggleLikeTrack);

  const contentViewMode = useUIStore((s) => s.contentViewMode);
  const openContextMenu = useUIStore((s) => s.openContextMenu);
  const showToast = useUIStore((s) => s.showToast);

  const trackIds = tracks.map((t) => t.id);
  const colsClass = variant === 'album' ? 'cols-3' : 'cols-5';

  if (allowGridMode && contentViewMode === 'grid') {
    return (
      <div className="track-grid-cards" role="grid" aria-rowcount={tracks.length}>
        {tracks.map((track, index) => (
          <EntityCard
            key={`${track.id}-${index}`}
            title={track.name}
            subtitle={track.artists.map((a) => a.name).join(', ')}
            imageUrl={track.images[0]?.url || ''}
            contextUri={`spotify:track:${track.id}`}
            onClick={() => navigate(`/track/${track.id}`)}
            onPlayClick={() => playTrack(track.id, trackIds, contextUri, contextName)}
            onContextMenu={(e) => {
              e.preventDefault();
              openContextMenu({
                x: e.clientX,
                y: e.clientY,
                type: 'track',
                id: track.id,
                playlistId,
              });
            }}
          />
        ))}
      </div>
    );
  }

  return (
    <div role="grid" aria-rowcount={tracks.length}>
      {showHeader && (
        <div className={`tracklist-header ${colsClass}`}>
          <span style={{ textAlign: 'center' }}>#</span>
          <span>Title</span>
          {variant !== 'album' && (
            <>
              <span className="tracklist-col-album">{variant === 'artist' ? 'Plays' : 'Album'}</span>
              <span className="tracklist-col-date">{variant === 'artist' ? '' : 'Style'}</span>
            </>
          )}
          <span style={{ display: 'flex', justifyContent: 'flex-end', paddingRight: 18 }}>
            <Clock size={15} />
          </span>
        </div>
      )}

      {tracks.map((track, index) => {
        const isCurrent = currentTrackId === track.id;
        const isTrackPlaying = isCurrent && isPlaying;
        const isLiked = likedTrackIds.includes(track.id);

        return (
          <div
            key={`${track.id}-${index}`}
            className={`tracklist-row ${colsClass}`}
            role="row"
            onDoubleClick={() => playTrack(track.id, trackIds, contextUri, contextName)}
            onContextMenu={(e) => {
              e.preventDefault();
              openContextMenu({
                x: e.clientX,
                y: e.clientY,
                type: 'track',
                id: track.id,
                playlistId,
              });
            }}
          >
            {/* Index / Hover Play */}
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
              <span className="row-index-num" style={{ color: isCurrent ? 'var(--spotify-green)' : 'var(--text-subdued)', fontSize: 14 }}>
                {isTrackPlaying ? (
                  <div className="eq-bars" aria-label="Playing">
                    <span className="eq-bar" />
                    <span className="eq-bar" />
                    <span className="eq-bar" />
                  </div>
                ) : (
                  index + 1
                )}
              </span>
              <button
                className="row-play-icon"
                aria-label={isTrackPlaying ? `Pause ${track.name}` : `Play ${track.name}`}
                onClick={() => {
                  if (isCurrent) togglePlay();
                  else playTrack(track.id, trackIds, contextUri, contextName);
                }}
              >
                {isTrackPlaying ? <Pause size={15} fill="#fff" /> : <Play size={15} fill="#fff" />}
              </button>
            </div>

            {/* Title + Cover + Artists */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
              {variant !== 'album' && (
                <img
                  src={track.images[0]?.url}
                  alt=""
                  style={{ width: 40, height: 40, borderRadius: 4, objectFit: 'cover', flexShrink: 0 }}
                />
              )}
              <div style={{ minWidth: 0 }}>
                <button
                  onClick={() => navigate(`/track/${track.id}`)}
                  style={{
                    fontSize: 15,
                    fontWeight: 500,
                    color: isCurrent ? 'var(--spotify-green)' : '#ffffff',
                    display: 'block',
                    maxWidth: '100%',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    textAlign: 'left',
                  }}
                >
                  {track.name}
                </button>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--text-subdued)' }}>
                  {track.explicit && <span className="explicit-badge">E</span>}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {track.artists.map((a, i) => (
                      <React.Fragment key={a.id}>
                        {i > 0 && ', '}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/artist/${a.id}`);
                          }}
                          style={{ color: 'inherit' }}
                        >
                          {a.name}
                        </button>
                      </React.Fragment>
                    ))}
                  </span>
                </div>
              </div>
            </div>

            {/* Album / Plays */}
            {variant !== 'album' && (
              <>
                <div
                  className="tracklist-col-album"
                  style={{
                    fontSize: 13,
                    color: 'var(--text-subdued)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {variant === 'artist' ? (
                    formatCompactNumber(track.playCount)
                  ) : (
                    <button onClick={() => navigate(`/album/${track.albumId}`)} style={{ color: 'inherit' }}>
                      {track.albumName}
                    </button>
                  )}
                </div>
                <div
                  className="tracklist-col-date"
                  style={{ fontSize: 12, color: 'var(--text-subdued)', textTransform: 'capitalize' }}
                >
                  {variant === 'artist'
                    ? ''
                    : `${track.genre || 'Full Audio'}${track.releaseDate ? ` • ${track.releaseDate.slice(0, 4)}` : ''}`}
                </div>
              </>
            )}

            {/* Save + Duration + More */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 10 }}>
              <button
                className={`encore-icon-btn row-hover-action ${isLiked ? 'visible' : ''}`}
                aria-label={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                onClick={(e) => {
                  e.stopPropagation();
                  const added = toggleLikeTrack(track.id);
                  showToast(added ? 'Added to Liked Songs' : 'Removed from Liked Songs');
                }}
              >
                {isLiked ? (
                  <span
                    style={{
                      width: 16,
                      height: 16,
                      borderRadius: '50%',
                      background: 'var(--verve-cta-bg, #f4f1ea)',
                      color: '#0b0b0d',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Check size={11} strokeWidth={3} />
                  </span>
                ) : (
                  <Plus size={16} />
                )}
              </button>

              <span
                style={{
                  fontSize: 13,
                  color: 'var(--text-subdued)',
                  fontFamily: 'var(--encore-bodyMono-font-stack)',
                  minWidth: 38,
                  textAlign: 'right',
                }}
              >
                {formatDuration(track.duration_ms)}
              </span>

              <button
                className="encore-icon-btn row-hover-action"
                aria-label={`More options for ${track.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  openContextMenu({
                    x: e.clientX - 180,
                    y: e.clientY + 8,
                    type: 'track',
                    id: track.id,
                    playlistId,
                  });
                }}
              >
                <MoreHorizontal size={16} />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};
