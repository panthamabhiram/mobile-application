export interface ImageObject {
  url: string;
  width?: number;
  height?: number;
}

export type SynthStyle = 'synthwave' | 'lofi' | 'house' | 'ambient' | 'acoustic' | 'rock' | 'jazz';

export interface LyricsLine {
  timeMs: number;
  words: string;
}

export interface SimplifiedArtist {
  id: string;
  name: string;
  uri: string;
}

export interface ArtistObject extends SimplifiedArtist {
  images: ImageObject[];
  genres: string[];
  monthlyListeners: number;
  verified: boolean;
  bio: string;
  accentColor: string;
  source?: 'demo' | 'itunes' | 'youtube';
}

export interface SimplifiedAlbum {
  id: string;
  name: string;
  uri: string;
  album_type: 'album' | 'single' | 'compilation';
  release_date: string;
  images: ImageObject[];
  artists: SimplifiedArtist[];
  accentColor: string;
  source?: 'demo' | 'itunes' | 'youtube';
}

export interface AlbumObject extends SimplifiedAlbum {
  label: string;
  copyright: string;
  trackIds: string[];
}

export interface TrackObject {
  id: string;
  name: string;
  uri: string;
  albumId: string;
  albumName: string;
  artists: SimplifiedArtist[];
  duration_ms: number;
  explicit: boolean;
  track_number: number;
  playCount: number;
  images: ImageObject[];
  accentColor: string;
  previewUrl?: string;
  releaseDate?: string;
  genre?: string;
  source?: 'demo' | 'itunes' | 'youtube' | 'local-lossless';
  codecLabel?: string;
  synth: {
    bpm: number;
    rootMidi: number;
    chords: number[][];
    style: SynthStyle;
  };
  lyrics: LyricsLine[];
}

export interface PlaylistObject {
  id: string;
  name: string;
  uri: string;
  description: string;
  owner: {
    id: string;
    display_name: string;
  };
  public: boolean;
  collaborative: boolean;
  followers: number;
  images: ImageObject[];
  accentColor: string;
  trackIds: string[];
  addedAtMap?: Record<string, string>;
  isUserCreated?: boolean;
}

export interface CategoryObject {
  id: string;
  name: string;
  color: string;
  imageUrl: string;
  playlistIds: string[];
}

export type RepeatMode = 'off' | 'context' | 'track';

export type RightPanelMode = 'npv' | 'queue' | 'devices' | 'spatial' | null;

export interface ContextMenuState {
  x: number;
  y: number;
  type: 'track' | 'playlist' | 'album' | 'artist';
  id: string;
  playlistId?: string;
}

export type ModalState =
  | { type: 'auth' }
  | { type: 'createPlaylist' }
  | { type: 'editPlaylist'; playlistId: string }
  | { type: 'shortcuts' }
  | { type: 'aboutArtist'; artistId: string }
  | { type: 'oauthInfo' }
  | null;
