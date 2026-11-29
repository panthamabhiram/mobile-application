import React, { useRef } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { usePlayerStore } from '../../store/usePlayerStore';

interface EntityCardProps {
  title: string;
  subtitle: string;
  imageUrl: string;
  round?: boolean;
  contextUri?: string;
  onClick: () => void;
  onPlayClick: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
}

export const EntityCard: React.FC<EntityCardProps> = ({
  title,
  subtitle,
  imageUrl,
  round = false,
  contextUri,
  onClick,
  onPlayClick,
  onContextMenu,
}) => {
  const activeContextUri = usePlayerStore((s) => s.contextUri);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const togglePlay = usePlayerStore((s) => s.togglePlay);

  const isThisPlaying =
    isPlaying && ((contextUri && activeContextUri === contextUri) || contextUri === `spotify:track:${currentTrackId}`);

  return (
    <div
      className="entity-card"
      data-encore-id="card"
      onClick={onClick}
      onContextMenu={onContextMenu}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onClick();
      }}
    >
      <div className="entity-card-art-wrap">
        <img
          src={imageUrl || '/verve-icon.svg'}
          alt={title}
          referrerPolicy="no-referrer"
          onError={(e) => {
            e.currentTarget.src = '/verve-icon.svg';
          }}
          className={`entity-card-art ${round ? 'round' : ''}`}
          loading="lazy"
        />
        <button
          className={`entity-card-play ${isThisPlaying ? 'playing' : ''}`}
          aria-label={isThisPlaying ? `Pause ${title}` : `Play ${title}`}
          onClick={(e) => {
            e.stopPropagation();
            if (isThisPlaying) {
              togglePlay();
            } else {
              onPlayClick();
            }
          }}
        >
          {isThisPlaying ? (
            <Pause size={22} fill="#000" />
          ) : (
            <Play size={22} fill="#000" style={{ marginLeft: 2 }} />
          )}
        </button>
      </div>

      <div className="entity-card-title">{title}</div>
      <div className="entity-card-sub">{subtitle}</div>
    </div>
  );
};

interface ShelfCarouselProps {
  title: string;
  onShowAll?: () => void;
  children: React.ReactNode;
}

export const ShelfCarousel: React.FC<ShelfCarouselProps> = ({ title, onShowAll, children }) => {
  const scrollerRef = useRef<HTMLDivElement>(null);

  const scrollByAmount = (dir: number) => {
    scrollerRef.current?.scrollBy({ left: dir * 480, behavior: 'smooth' });
  };

  return (
    <section className="shelf-section" data-testid="component-shelf">
      <div className="shelf-header">
        <h2 className="shelf-title">{title}</h2>
        {onShowAll && (
          <button className="shelf-show-all" onClick={onShowAll}>
            Show all
          </button>
        )}
      </div>
      <div className="shelf-carousel-wrap">
        <button
          className="carousel-arrow carousel-arrow-left"
          aria-label="Scroll left"
          onClick={() => scrollByAmount(-1)}
        >
          <ChevronLeft size={20} />
        </button>
        <div ref={scrollerRef} className="shelf-carousel">
          {children}
        </div>
        <button
          className="carousel-arrow carousel-arrow-right"
          aria-label="Scroll right"
          onClick={() => scrollByAmount(1)}
        >
          <ChevronRight size={20} />
        </button>
      </div>
    </section>
  );
};
