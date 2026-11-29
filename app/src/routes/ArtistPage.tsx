import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BadgeCheck, Pause, Play, Shuffle } from 'lucide-react';
import { EntityCard, ShelfCarousel } from '../components/cards/EntityCard';
import { TracklistGrid } from '../components/tracklist/TracklistGrid';
import { DEMO_ALBUMS, DEMO_ARTISTS, DEMO_TRACKS } from '../data/demoCatalog';
import { getAllKnownTracks, getAnyArtist, lookupArtistDetail } from '../services/MusicApiService';
import { useLibraryStore } from '../store/useLibraryStore';
import { usePlayerStore } from '../store/usePlayerStore';
import { useUIStore } from '../store/useUIStore';
import { AlbumObject, ArtistObject, TrackObject } from '../types/spotify';
import { formatCompactNumber } from '../utils/artwork';

export const ArtistPage: React.FC = () => {
  const { artistId } = useParams<{ artistId: string }>();
  const navigate = useNavigate();

  const [artist, setArtist] = useState<ArtistObject | undefined>(() => getAnyArtist(artistId));
  const [artistTracks, setArtistTracks] = useState<TrackObject[]>([]);
  const [artistAlbums, setArtistAlbums] = useState<AlbumObject[]>([]);
  const [loading, setLoading] = useState(false);

  const followedArtistIds = useLibraryStore((s) => s.followedArtistIds);
  const toggleFollowArtist = useLibraryStore((s) => s.toggleFollowArtist);

  const currentContextUri = usePlayerStore((s) => s.contextUri);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playContext = usePlayerStore((s) => s.playContext);
  const togglePlay = usePlayerStore((s) => s.togglePlay);

  const openModal = useUIStore((s) => s.openModal);
  const showToast = useUIStore((s) => s.showToast);

  const [discogFilter, setDiscogFilter] = useState<'all' | 'album' | 'single'>('all');

  useEffect(() => {
    if (!artistId) return;
    const initial = getAnyArtist(artistId);
    setArtist(initial);

    if (artistId.startsWith('art-')) {
      setArtistTracks(
        DEMO_TRACKS.filter((t) => t.artists.some((a) => a.id === artistId)).sort((a, b) => b.playCount - a.playCount)
      );
      setArtistAlbums(DEMO_ALBUMS.filter((al) => al.artists.some((a) => a.id === artistId)));
      return;
    }

    setArtistTracks(getAllKnownTracks().filter((t) => t.artists.some((a) => a.id === artistId)));
    setLoading(true);
    void lookupArtistDetail(artistId).then((res) => {
      if (res) {
        setArtist(res.artist);
        setArtistTracks(res.tracks);
        setArtistAlbums(res.albums);
      }
      setLoading(false);
    });
  }, [artistId]);

  if (!artist) {
    return (
      <div style={{ padding: 48, textAlign: 'center' }}>
        <h2>{loading ? 'Loading artist...' : 'Artist not found'}</h2>
        {!loading && (
          <button className="encore-btn encore-btn-white" onClick={() => navigate('/')}>
            Go Home
          </button>
        )}
      </div>
    );
  }

  const filteredAlbums = artistAlbums.filter((al) => discogFilter === 'all' || al.album_type === discogFilter);
  const relatedArtists = DEMO_ARTISTS.filter((a) => a.id !== artist.id);
  const isFollowing = followedArtistIds.includes(artist.id);
  const isContextPlaying = isPlaying && currentContextUri === artist.uri;

  return (
    <div style={{ paddingBottom: 48 }}>
      {/* Hero */}
      <div
        className="entity-hero"
        style={{
          background: `linear-gradient(180deg, ${artist.accentColor}dd 0%, ${artist.accentColor}66 70%, var(--background-base) 100%)`,
          minHeight: 300,
        }}
      >
        <img src={artist.images[0]?.url} alt={artist.name} className="entity-hero-cover round" />
        <div>
          {artist.verified && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600 }}>
              <BadgeCheck size={20} fill="#3d91f4" color="#ffffff" />
              <span>Verified Artist</span>
            </div>
          )}
          <h1 className="entity-hero-title">{artist.name}</h1>
          <div style={{ fontSize: 15 }}>
            {formatCompactNumber(artist.monthlyListeners)} monthly listeners
          </div>
        </div>
      </div>

      {/* Action Bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 18, padding: '18px 24px' }}>
        <button
          className="encore-btn encore-btn-green"
          style={{ width: 56, height: 56 }}
          disabled={artistTracks.length === 0}
          onClick={() => {
            if (isContextPlaying) togglePlay();
            else playContext(artistTracks.map((t) => t.id), artist.uri, artist.name);
          }}
          aria-label={isContextPlaying ? `Pause ${artist.name}` : `Play ${artist.name}`}
        >
          {isContextPlaying ? <Pause size={24} fill="#000" /> : <Play size={24} fill="#000" style={{ marginLeft: 3 }} />}
        </button>

        <button
          className="encore-icon-btn"
          style={{ width: 38, height: 38 }}
          title="Shuffle Artist"
          disabled={artistTracks.length === 0}
          onClick={() => playContext(artistTracks.map((t) => t.id), artist.uri, artist.name, true)}
        >
          <Shuffle size={22} />
        </button>

        <button
          className="encore-btn encore-btn-bordered"
          onClick={() => {
            const added = toggleFollowArtist(artist.id);
            showToast(added ? `Following ${artist.name}` : `Unfollowed ${artist.name}`);
          }}
        >
          {isFollowing ? 'Following' : 'Follow'}
        </button>
        {loading && <span style={{ fontSize: 13, color: 'var(--text-subdued)' }}>Fetching artist catalog...</span>}
      </div>

      {/* Popular Tracks */}
      <section style={{ padding: '0 24px 32px' }}>
        <h2 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 12px' }}>Popular</h2>
        <TracklistGrid
          tracks={artistTracks}
          variant="artist"
          contextUri={artist.uri}
          contextName={artist.name}
          showHeader={false}
        />
      </section>

      {/* Discography */}
      {artistAlbums.length > 0 && (
        <section style={{ padding: '0 24px 32px' }}>
          <h2 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 12px' }}>Discography</h2>
          <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
            {(['all', 'album', 'single'] as const).map((tab) => (
              <button
                key={tab}
                className={`chip ${discogFilter === tab ? 'selected' : ''}`}
                style={{ textTransform: 'capitalize' }}
                onClick={() => setDiscogFilter(tab)}
              >
                {tab === 'all' ? 'Popular releases' : `${tab}s`}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            {filteredAlbums.map((alb) => (
              <EntityCard
                key={alb.id}
                title={alb.name}
                subtitle={`${alb.release_date.slice(0, 4)} • ${alb.album_type}`}
                imageUrl={alb.images[0]?.url || ''}
                contextUri={alb.uri}
                onClick={() => navigate(`/album/${alb.id}`)}
                onPlayClick={() => navigate(`/album/${alb.id}`)}
              />
            ))}
          </div>
        </section>
      )}

      {/* About Card */}
      <section style={{ padding: '0 24px 32px' }}>
        <h2 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 12px' }}>About</h2>
        <div
          onClick={() => openModal({ type: 'aboutArtist', artistId: artist.id })}
          style={{
            background: `linear-gradient(135deg, ${artist.accentColor}99 0%, #1f1f1f 85%)`,
            borderRadius: 8,
            padding: 24,
            maxWidth: 680,
            cursor: 'pointer',
          }}
        >
          <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 8 }}>
            {formatCompactNumber(artist.monthlyListeners)} monthly listeners
          </div>
          <p style={{ margin: 0, fontSize: 14, color: 'rgba(255,255,255,0.88)', lineHeight: 1.5 }}>{artist.bio}</p>
        </div>
      </section>

      <ShelfCarousel title="Fans also like">
        {relatedArtists.map((rel) => (
          <EntityCard
            key={rel.id}
            title={rel.name}
            subtitle="Artist"
            imageUrl={rel.images[0]?.url || ''}
            round
            contextUri={rel.uri}
            onClick={() => navigate(`/artist/${rel.id}`)}
            onPlayClick={() =>
              playContext(
                DEMO_TRACKS.filter((t) => t.artists.some((a) => a.id === rel.id)).map((t) => t.id),
                rel.uri,
                rel.name
              )
            }
          />
        ))}
      </ShelfCarousel>
    </div>
  );
};
