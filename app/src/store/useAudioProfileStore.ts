import { create } from 'zustand';
import {
  AudioDSPSettings,
  AudioQualityMode,
  SOUND_PRESETS,
  SoundPresetId,
  StreamQualityInfo,
} from '../services/SpatialAudioDSP';
import { localAudioEngine } from '../services/LocalAudioEngine';

const AUDIO_PREF_KEY = 'verve-spatial-audio-v2';
const QUALITY_PREF_KEY = 'verve-audio-quality-v1';

function loadInitialAudioSettings(): AudioDSPSettings {
  try {
    const raw = localStorage.getItem(AUDIO_PREF_KEY);
    if (raw) {
      return JSON.parse(raw) as AudioDSPSettings;
    }
  } catch {
    // ignore
  }
  const def = SOUND_PRESETS.original;
  return {
    preset: 'original',
    enabled: def.enabled,
    hrtfEnabled: def.hrtfEnabled,
    spatialWidth: def.spatialWidth,
    roomDepth: def.roomDepth,
    eqBands: [...def.eqBands],
  };
}

function loadInitialQuality(): AudioQualityMode {
  try {
    const raw = localStorage.getItem(QUALITY_PREF_KEY) as AudioQualityMode | null;
    if (raw && ['auto', 'lossless', 'very-high', 'high', 'normal'].includes(raw)) {
      return raw;
    }
  } catch {
    // ignore
  }
  return 'auto';
}

function saveAudioSettings(s: AudioDSPSettings) {
  try {
    localStorage.setItem(AUDIO_PREF_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}

interface AudioProfileState extends AudioDSPSettings {
  qualityMode: AudioQualityMode;
  activeStreamInfo: StreamQualityInfo;
  setQualityMode: (mode: AudioQualityMode) => void;
  setActiveStreamInfo: (info: StreamQualityInfo) => void;
  applyPreset: (preset: SoundPresetId) => void;
  setEnabled: (enabled: boolean) => void;
  setHrtfEnabled: (hrtf: boolean) => void;
  setSpatialWidth: (width: number) => void;
  setRoomDepth: (depth: number) => void;
  setEqBand: (index: number, db: number) => void;
}

export const useAudioProfileStore = create<AudioProfileState>((set, get) => {
  const initial = loadInitialAudioSettings();
  const initialQuality = loadInitialQuality();
  localAudioEngine.setDSPSettings(initial);
  localAudioEngine.setQualityMode(initialQuality);

  const commit = (next: AudioDSPSettings) => {
    saveAudioSettings(next);
    localAudioEngine.setDSPSettings(next);
    set(next);
  };

  const storeApi = {
    ...initial,
    qualityMode: initialQuality,
    activeStreamInfo: localAudioEngine.getStreamInfo(),

    setQualityMode: (qualityMode: AudioQualityMode) => {
      try {
        localStorage.setItem(QUALITY_PREF_KEY, qualityMode);
      } catch {
        // ignore
      }
      localAudioEngine.setQualityMode(qualityMode);
      set({ qualityMode });
    },

    setActiveStreamInfo: (activeStreamInfo: StreamQualityInfo) => {
      set({ activeStreamInfo });
    },

    applyPreset: (preset: SoundPresetId) => {
      const p = SOUND_PRESETS[preset];
      commit({
        preset,
        enabled: p.enabled,
        hrtfEnabled: p.hrtfEnabled,
        spatialWidth: p.spatialWidth,
        roomDepth: p.roomDepth,
        eqBands: [...p.eqBands],
      });
    },

    setEnabled: (enabled: boolean) => {
      const s = get();
      commit({
        preset: enabled ? (s.preset === 'original' ? 'spatial-atmos' : s.preset) : 'original',
        enabled,
        hrtfEnabled: s.hrtfEnabled,
        spatialWidth: s.spatialWidth,
        roomDepth: s.roomDepth,
        eqBands: s.eqBands,
      });
    },

    setHrtfEnabled: (hrtfEnabled: boolean) => {
      const s = get();
      commit({ ...s, enabled: true, hrtfEnabled });
    },

    setSpatialWidth: (spatialWidth: number) => {
      const s = get();
      commit({ ...s, enabled: true, spatialWidth });
    },

    setRoomDepth: (roomDepth: number) => {
      const s = get();
      commit({ ...s, enabled: true, roomDepth });
    },

    setEqBand: (index: number, db: number) => {
      const s = get();
      const eqBands: [number, number, number, number, number] = [...s.eqBands];
      eqBands[index] = db;
      commit({ ...s, enabled: true, eqBands });
    },
  };

  localAudioEngine.setStreamInfoListener((info) => {
    set({ activeStreamInfo: info });
  });

  return storeApi;
});
