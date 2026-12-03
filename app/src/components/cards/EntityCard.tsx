import React, { useRef } from 'react';
import { ChevronLeft, ChevronRight, LayoutGrid, List, Pause, Play } from 'lucide-react';
import { usePlayerStore } from '../../store/usePlayerStore';
import { useUIStore } from '../../store/useUIStore';

export const ViewModeToggle: React.FC = () => {
  const contentViewMode = useUIStore((s) => s.contentViewMode);
  const setContentViewMode = useUIStore((s) => s.setContentViewMode);

  return (
    <div className="view-mode-toggle" role="group" aria-label="View layout">
      <button
        type="button"
        className={`view-mode-btn ${contentViewMode === 'grid' ? 'active' : ''}`}
        onClick={() => setContentViewMode('grid')}
        aria-pressed={contentViewMode === 'grid'}
        aria-label="Grid view"
        title="Grid view"
      >
        <LayoutGrid size={13} />
        <span>Grid</span>
      </button>
      <button
        type="button"
        className={`view-mode-btn ${contentViewMode === 'list' ? 'active' : ''}`}
        onClick={() => setContentViewMode('list')}
        aria-pressed={contentViewMode === 'list'}
        aria-label="List view"
        title="List view"
      >
        <List size={13} />
        <span>List</span>
      </button>
    </div>
  );
};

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
  eyebrow?: string;
  onShowAll?: () => void;
  listItems?: BentoItemData[];
  children: React.ReactNode;
}

const EntityListRows: React.FC<{ items: BentoItemData[] }> = ({ items }) => {
  const activeContextUri = usePlayerStore((s) => s.contextUri);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const togglePlay = usePlayerStore((s) => s.togglePlay);

  return (
    <div className="view-list-stack">
      {items.map((item) => {
        const isThisPlaying =
          isPlaying &&
          ((item.contextUri && activeContextUri === item.contextUri) ||
            item.contextUri === `spotify:track:${currentTrackId}`);
        return (
          <div
            key={item.id}
            className="view-list-row"
            role="button"
            tabIndex={0}
            onClick={item.onClick}
            onKeyDown={(e) => {
              if (e.key === 'Enter') item.onClick();
            }}
          >
            <img
              src={item.imageUrl || '/verve-icon.svg'}
              alt={item.title}
              referrerPolicy="no-referrer"
              loading="lazy"
              onError={(e) => {
                e.currentTarget.src = '/verve-icon.svg';
              }}
              style={{
                width: 48,
                height: 48,
                borderRadius: item.round ? '50%' : 8,
                objectFit: 'cover',
                flexShrink: 0,
              }}
            />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 14.5, fontWeight: 700, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {item.title}
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-subdued)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {item.subtitle}
              </div>
            </div>
            {item.badge && (
              <span
                className="hide-on-mobile"
                style={{
                  fontSize: 10.5,
                  fontWeight: 800,
                  padding: '3px 9px',
                  borderRadius: 999,
                  background: 'var(--verve-accent-soft, rgba(223, 167, 80, 0.14))',
                  border: '1px solid var(--verve-accent-border, rgba(223, 167, 80, 0.42))',
                  color: 'var(--verve-accent-bright, #efc278)',
                  textTransform: 'uppercase',
                }}
              >
                {item.badge}
              </span>
            )}
            <button
              className={`bento-play-btn ${isThisPlaying ? 'playing' : ''}`}
              aria-label={isThisPlaying ? `Pause ${item.title}` : `Play ${item.title}`}
              style={{ width: 36, height: 36 }}
              onClick={(e) => {
                e.stopPropagation();
                if (isThisPlaying) togglePlay();
                else item.onPlayClick();
              }}
            >
              {isThisPlaying ? <Pause size={15} fill="#000" /> : <Play size={15} fill="#000" style={{ marginLeft: 2 }} />}
            </button>
          </div>
        );
      })}
    </div>
  );
};

export const ShelfCarousel: React.FC<ShelfCarouselProps> = ({
  title,
  eyebrow,
  onShowAll,
  listItems,
  children,
}) => {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentViewMode = useUIStore((s) => s.contentViewMode);

  const scrollByAmount = (dir: number) => {
    scrollerRef.current?.scrollBy({ left: dir * 460, behavior: 'smooth' });
  };

  return (
    <section className="shelf-section" data-testid="component-shelf">
      <div className="shelf-header">
        <div>
          {eyebrow && <div className="shelf-eyebrow">{eyebrow}</div>}
          <h2 className="shelf-title">{title}</h2>
        </div>
        {onShowAll && (
          <button className="shelf-show-all" onClick={onShowAll}>
            Show all
          </button>
        )}
      </div>
      {contentViewMode === 'list' && listItems && listItems.length > 0 ? (
        <EntityListRows items={listItems} />
      ) : (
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
      )}
    </section>
  );
};

export interface BentoItemData {
  id: string;
  title: string;
  subtitle: string;
  imageUrl: string;
  badge?: string;
  round?: boolean;
  contextUri?: string;
  onClick: () => void;
  onPlayClick: () => void;
}

type BentoLayoutKind = 'hero' | 'wide' | 'banner' | 'tile';

function resolveBentoKind(index: number, total: number): BentoLayoutKind {
  if (total === 1) return 'banner';
  if (total === 2) return 'wide';
  if (total === 3) {
    return index === 0 ? 'hero' : 'wide';
  }
  if (total === 4) {
    if (index === 0) return 'hero';
    if (index === 1) return 'wide';
    return 'tile';
  }
  if (total === 5) {
    return index === 0 ? 'hero' : 'tile';
  }
  // 6+ items: repeat a balanced 6-card Bento mosaic block
  const mod = index % 6;
  if (mod === 0) return 'hero';
  if (mod === 1) return 'wide';
  if (mod === 2 || mod === 3) return 'tile';
  const remaining = total - index;
  if (mod === 4) return remaining === 1 ? 'banner' : 'wide';
  return 'wide';
}

interface BentoSectionProps {
  title: string;
  eyebrow?: string;
  items: BentoItemData[];
  onShowAll?: () => void;
  showViewToggle?: boolean;
  testId?: string;
}

export const BentoSection: React.FC<BentoSectionProps> = ({
  title,
  eyebrow,
  items,
  onShowAll,
  showViewToggle = false,
  testId = 'bento-section',
}) => {
  const activeContextUri = usePlayerStore((s) => s.contextUri);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const contentViewMode = useUIStore((s) => s.contentViewMode);

  if (items.length === 0) return null;

  return (
    <section className="shelf-section" data-testid={testId}>
      <div className="shelf-header">
        <div>
          {eyebrow && <div className="shelf-eyebrow">{eyebrow}</div>}
          <h2 className="shelf-title">{title}</h2>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {showViewToggle && <ViewModeToggle />}
          {onShowAll && (
            <button className="shelf-show-all" onClick={onShowAll}>
              Show all
            </button>
          )}
        </div>
      </div>

      {contentViewMode === 'list' ? (
        <EntityListRows items={items} />
      ) : (
        <div className="bento-grid tab-transition-pane">
        {items.map((item, idx) => {
          const kind = resolveBentoKind(idx, items.length);
          const spanClass =
            kind === 'hero'
              ? 'bento-span-hero'
              : kind === 'banner'
              ? 'bento-span-banner'
              : kind === 'wide'
              ? 'bento-span-wide'
              : 'bento-span-tile';

          const isThisPlaying =
            isPlaying &&
            ((item.contextUri && activeContextUri === item.contextUri) ||
              item.contextUri === `spotify:track:${currentTrackId}`);

          return (
            <div
              key={item.id}
              className={`bento-card ${spanClass}`}
              role="button"
              tabIndex={0}
              onClick={item.onClick}
              onKeyDown={(e) => {
                if (e.key === 'Enter') item.onClick();
              }}
            >
              {kind === 'wide' || kind === 'banner' ? (
                <div className="bento-wide-body">
                  <img
                    src={item.imageUrl || '/verve-icon.svg'}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    onError={(e) => {
                      e.currentTarget.src = '/verve-icon.svg';
                    }}
                    style={{
                      width: kind === 'banner' ? 104 : 92,
                      height: kind === 'banner' ? 104 : 92,
                      borderRadius: item.round ? '50%' : 12,
                      objectFit: 'cover',
                      flexShrink: 0,
                      boxShadow: '0 8px 22px rgba(0, 0, 0, 0.45)',
                    }}
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    {item.badge && (
                      <div
                        style={{
                          fontSize: 10,
                          fontWeight: 800,
                          letterSpacing: '0.06em',
                          textTransform: 'uppercase',
                          color: 'var(--verve-accent-bright, #efc278)',
                          marginBottom: 4,
                        }}
                      >
                        {item.badge}
                      </div>
                    )}
                    <div className="bento-title" style={{ fontSize: kind === 'banner' ? 18 : 15.5 }}>
                      {item.title}
                    </div>
                    <div className="bento-sub">{item.subtitle}</div>
                  </div>
                  <button
                    className={`bento-play-btn ${isThisPlaying ? 'playing' : ''}`}
                    aria-label={isThisPlaying ? `Pause ${item.title}` : `Play ${item.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isThisPlaying) togglePlay();
                      else item.onPlayClick();
                    }}
                  >
                    {isThisPlaying ? <Pause size={18} fill="#000" /> : <Play size={18} fill="#000" style={{ marginLeft: 2 }} />}
                  </button>
                </div>
              ) : (
                <>
                  {item.badge && <span className="bento-badge">{item.badge}</span>}
                  {item.round ? (
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        paddingBottom: kind === 'hero' ? 42 : 34,
                        background:
                          'radial-gradient(circle at 50% 40%, rgba(223, 167, 80, 0.18) 0%, rgba(16, 16, 20, 0.9) 75%)',
                      }}
                    >
                      <img
                        src={item.imageUrl || '/verve-icon.svg'}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        onError={(e) => {
                          e.currentTarget.src = '/verve-icon.svg';
                        }}
                        style={{
                          width: kind === 'hero' ? 148 : 74,
                          height: kind === 'hero' ? 148 : 74,
                          borderRadius: '50%',
                          objectFit: 'cover',
                          border: '2px solid rgba(255,255,255,0.28)',
                          boxShadow: '0 10px 28px rgba(0,0,0,0.55)',
                        }}
                      />
                    </div>
                  ) : (
                    <img
                      src={item.imageUrl || '/verve-icon.svg'}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      onError={(e) => {
                        e.currentTarget.src = '/verve-icon.svg';
                      }}
                      className="bento-bg-img"
                    />
                  )}
                  <div className="bento-scrim" />
                  <div className="bento-overlay-content">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="bento-title" style={{ fontSize: kind === 'hero' ? 19 : 13.5 }}>
                        {item.title}
                      </div>
                      <div className="bento-sub" style={{ fontSize: kind === 'hero' ? 13 : 11 }}>
                        {item.subtitle}
                      </div>
                    </div>
                    <button
                      className={`bento-play-btn ${isThisPlaying ? 'playing' : ''}`}
                      aria-label={isThisPlaying ? `Pause ${item.title}` : `Play ${item.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isThisPlaying) togglePlay();
                        else item.onPlayClick();
                      }}
                    >
                      {isThisPlaying ? (
                        <Pause size={kind === 'hero' ? 20 : 16} fill="#000" />
                      ) : (
                        <Play size={kind === 'hero' ? 20 : 16} fill="#000" style={{ marginLeft: 2 }} />
                      )}
                    </button>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
      )}
    </section>
  );
};
