import { create } from 'zustand';
import { localAudioEngine } from '../services/LocalAudioEngine';
import { getAnyTrack, prefetchStreams, recordPlaybackHistoryEvent } from '../services/MusicApiService';
import { RepeatMode } from '../types/spotify';
import { useUIStore } from './useUIStore';

interface PlayerState {
  currentTrackId: string | null;
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  volume: number;
  muted: boolean;
  contextUri: string | null;
  contextName: string | null;
  explicitQueue: string[];
  contextQueue: string[];
  originalContextTracks: string[];
  history: string[];

  playTrack: (
    trackId: string,
    contextTracks?: string[],
    contextUri?: string,
    contextName?: string
  ) => void;
  playContext: (trackIds: string[], contextUri: string, contextName: string, forceShuffle?: boolean) => void;
  togglePlay: () => void;
  next: (fromAutoEnd?: boolean) => void;
  previous: () => void;
  seek: (ms: number) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  addToQueue: (trackId: string) => void;
  clearExplicitQueue: () => void;
  removeFromExplicitQueue: (index: number) => void;
}

function shuffleArray(arr: string[]): string[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export const usePlayerStore = create<PlayerState>((set, get) => {
  localAudioEngine.setCallbacks({
    onTimeUpdate: (positionMs, durationMs) => {
      set((state) => ({
        positionMs,
        durationMs: durationMs > 0 ? durationMs : state.durationMs,
      }));
    },
    onEnded: () => {
      get().next(true);
    },
    onPlayStateChange: (isPlaying) => {
      set({ isPlaying });
    },
    onPlaybackError: (message) => {
      useUIStore.getState().showToast(message);
    },
  });

  return {
    currentTrackId: null,
    isPlaying: false,
    positionMs: 0,
    durationMs: 0,
    shuffle: false,
    repeatMode: 'off',
    volume: 0.75,
    muted: false,
    contextUri: null,
    contextName: null,
    explicitQueue: [],
    contextQueue: [],
    originalContextTracks: [],
    history: [],

    playTrack: (trackId, contextTracks, contextUri, contextName) => {
      const track = getAnyTrack(trackId);
      if (!track) return;

      const state = get();
      const prevId = state.currentTrackId;
      if (prevId && prevId !== trackId) {
        const prevTrack = getAnyTrack(prevId);
        const earlySkip = state.durationMs >= 45000 && state.positionMs > 0 && state.positionMs < 15000;
        recordPlaybackHistoryEvent(prevTrack, state.positionMs, earlySkip);
      }
      const newHistory = prevId && prevId !== trackId ? [prevId, ...state.history].slice(0, 30) : state.history;

      let nextContextQueue = state.contextQueue;
      let origTracks = state.originalContextTracks;

      if (contextTracks && contextTracks.length > 0) {
        origTracks = contextTracks;
        const idx = contextTracks.indexOf(trackId);
        const remaining = idx >= 0 ? [...contextTracks.slice(idx + 1), ...contextTracks.slice(0, idx)] : contextTracks;
        nextContextQueue = state.shuffle ? shuffleArray(remaining.filter((id) => id !== trackId)) : remaining.filter((id) => id !== trackId);
      }

      set({
        currentTrackId: trackId,
        positionMs: 0,
        durationMs: track.duration_ms,
        contextUri: contextUri ?? state.contextUri,
        contextName: contextName ?? state.contextName,
        contextQueue: nextContextQueue,
        originalContextTracks: origTracks,
        history: newHistory,
      });

      void localAudioEngine.loadAndPlay(track);
      recordPlaybackHistoryEvent(track, track.duration_ms || 180000, false);
      const upcoming = state.explicitQueue[0] || nextContextQueue[0];
      if (upcoming) localAudioEngine.warmNextTrack(getAnyTrack(upcoming));
      prefetchStreams([...state.explicitQueue.slice(0, 2), ...nextContextQueue.slice(0, 2)]);
    },

    playContext: (trackIds, contextUri, contextName, forceShuffle) => {
      if (trackIds.length === 0) return;
      const useShuffle = forceShuffle !== undefined ? forceShuffle : get().shuffle;
      const ordered = useShuffle ? shuffleArray(trackIds) : [...trackIds];
      const [first, ...rest] = ordered;
      const track = getAnyTrack(first);
      if (!track) return;

      const prevId = get().currentTrackId;
      const newHistory = prevId && prevId !== first ? [prevId, ...get().history].slice(0, 30) : get().history;

      set({
        shuffle: useShuffle,
        currentTrackId: first,
        positionMs: 0,
        durationMs: track.duration_ms,
        contextUri,
        contextName,
        contextQueue: rest,
        originalContextTracks: trackIds,
        history: newHistory,
      });

      void localAudioEngine.loadAndPlay(track);
      recordPlaybackHistoryEvent(track, track.duration_ms || 180000, false);
      prefetchStreams(rest.slice(0, 3));
    },

    togglePlay: () => {
      const { isPlaying, currentTrackId } = get();
      if (!currentTrackId) return;
      const track = getAnyTrack(currentTrackId);
      if (!track) return;

      if (isPlaying) {
        localAudioEngine.pause();
        set({ isPlaying: false });
      } else {
        void localAudioEngine.loadAndPlay(track);
      }
    },

    next: (fromAutoEnd = false) => {
      const state = get();
      const { currentTrackId, repeatMode, explicitQueue, contextQueue, originalContextTracks, shuffle } = state;

      if (currentTrackId) {
        const finishedOrSkipped = getAnyTrack(currentTrackId);
        const earlySkip = !fromAutoEnd && state.durationMs >= 45000 && state.positionMs > 0 && state.positionMs < 15000;
        recordPlaybackHistoryEvent(finishedOrSkipped, fromAutoEnd ? state.durationMs : state.positionMs, earlySkip);
      }

      if (fromAutoEnd && repeatMode === 'track' && currentTrackId) {
        const track = getAnyTrack(currentTrackId);
        if (track) {
          localAudioEngine.seek(0);
          void localAudioEngine.loadAndPlay(track);
          set({ positionMs: 0 });
          return;
        }
      }

      if (explicitQueue.length > 0) {
        const [nextId, ...restExplicit] = explicitQueue;
        const track = getAnyTrack(nextId);
        if (!track) return;
        set({
          explicitQueue: restExplicit,
          history: currentTrackId ? [currentTrackId, ...state.history].slice(0, 30) : state.history,
          currentTrackId: nextId,
          positionMs: 0,
          durationMs: track.duration_ms,
        });
        void localAudioEngine.loadAndPlay(track);
        prefetchStreams([...restExplicit.slice(0, 2), ...contextQueue.slice(0, 2)]);
        return;
      }

      if (contextQueue.length > 0) {
        const [nextId, ...restContext] = contextQueue;
        const track = getAnyTrack(nextId);
        if (!track) return;
        set({
          contextQueue: restContext,
          history: currentTrackId ? [currentTrackId, ...state.history].slice(0, 30) : state.history,
          currentTrackId: nextId,
          positionMs: 0,
          durationMs: track.duration_ms,
        });
        void localAudioEngine.loadAndPlay(track);
        prefetchStreams(restContext.slice(0, 2));
        return;
      }

      if (repeatMode === 'context' && originalContextTracks.length > 0) {
        const refilled = shuffle ? shuffleArray(originalContextTracks) : [...originalContextTracks];
        const [nextId, ...rest] = refilled;
        const track = getAnyTrack(nextId);
        if (track) {
          set({
            contextQueue: rest,
            currentTrackId: nextId,
            positionMs: 0,
            durationMs: track.duration_ms,
          });
          void localAudioEngine.loadAndPlay(track);
          return;
        }
      }

      // End of queue
      localAudioEngine.pause();
      set({ isPlaying: false, positionMs: 0 });
    },

    previous: () => {
      const state = get();
      if (state.positionMs > 3000) {
        localAudioEngine.seek(0);
        set({ positionMs: 0 });
        return;
      }

      if (state.history.length > 0) {
        const [prevId, ...restHistory] = state.history;
        const track = getAnyTrack(prevId);
        if (!track) return;
        set({
          history: restHistory,
          contextQueue: state.currentTrackId ? [state.currentTrackId, ...state.contextQueue] : state.contextQueue,
          currentTrackId: prevId,
          positionMs: 0,
          durationMs: track.duration_ms,
        });
        void localAudioEngine.loadAndPlay(track);
      } else {
        localAudioEngine.seek(0);
        set({ positionMs: 0 });
      }
    },

    seek: (ms) => {
      localAudioEngine.seek(ms);
      set({ positionMs: ms });
    },

    setVolume: (vol) => {
      const clamped = Math.max(0, Math.min(1, vol));
      localAudioEngine.setVolume(clamped, clamped === 0);
      set({ volume: clamped, muted: clamped === 0 });
    },

    toggleMute: () => {
      const { muted, volume } = get();
      const nextMuted = !muted;
      localAudioEngine.setVolume(volume, nextMuted);
      set({ muted: nextMuted });
    },

    toggleShuffle: () => {
      const { shuffle, originalContextTracks, currentTrackId } = get();
      const nextShuffle = !shuffle;
      const others = originalContextTracks.filter((id) => id !== currentTrackId);
      const nextQueue = nextShuffle ? shuffleArray(others) : others;
      set({ shuffle: nextShuffle, contextQueue: nextQueue });
    },

    cycleRepeat: () => {
      const order: RepeatMode[] = ['off', 'context', 'track'];
      const idx = order.indexOf(get().repeatMode);
      set({ repeatMode: order[(idx + 1) % order.length] });
    },

    addToQueue: (trackId) => {
      set((state) => ({ explicitQueue: [...state.explicitQueue, trackId] }));
    },

    clearExplicitQueue: () => set({ explicitQueue: [] }),

    removeFromExplicitQueue: (index) => {
      set((state) => ({
        explicitQueue: state.explicitQueue.filter((_, i) => i !== index),
      }));
    },
  };
});
