import { create } from 'zustand';
import { AudioDSPSettings, SOUND_PRESETS, SoundPresetId } from '../services/SpatialAudioDSP';
import { localAudioEngine } from '../services/LocalAudioEngine';

const AUDIO_PREF_KEY = 'verve-spatial-audio-v1';

function loadInitialAudioSettings(): AudioDSPSettings {
  try {
    const raw = localStorage.getItem(AUDIO_PREF_KEY);
    if (raw) {
      return JSON.parse(raw) as AudioDSPSettings;
    }
  } catch {
    // ignore
  }
  const def = SOUND_PRESETS['spatial-atmos'];
  return {
    preset: 'spatial-atmos',
    enabled: def.enabled,
    hrtfEnabled: def.hrtfEnabled,
    spatialWidth: def.spatialWidth,
    roomDepth: def.roomDepth,
    eqBands: [...def.eqBands],
  };
}

function saveAudioSettings(s: AudioDSPSettings) {
  try {
    localStorage.setItem(AUDIO_PREF_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}

interface AudioProfileState extends AudioDSPSettings {
  applyPreset: (preset: SoundPresetId) => void;
  setEnabled: (enabled: boolean) => void;
  setHrtfEnabled: (hrtf: boolean) => void;
  setSpatialWidth: (width: number) => void;
  setRoomDepth: (depth: number) => void;
  setEqBand: (index: number, db: number) => void;
}

export const useAudioProfileStore = create<AudioProfileState>((set, get) => {
  const initial = loadInitialAudioSettings();
  localAudioEngine.setDSPSettings(initial);

  const commit = (next: AudioDSPSettings) => {
    saveAudioSettings(next);
    localAudioEngine.setDSPSettings(next);
    set(next);
  };

  return {
    ...initial,

    applyPreset: (preset) => {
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

    setEnabled: (enabled) => {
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

    setHrtfEnabled: (hrtfEnabled) => {
      const s = get();
      commit({ ...s, enabled: true, hrtfEnabled });
    },

    setSpatialWidth: (spatialWidth) => {
      const s = get();
      commit({ ...s, enabled: true, spatialWidth });
    },

    setRoomDepth: (roomDepth) => {
      const s = get();
      commit({ ...s, enabled: true, roomDepth });
    },

    setEqBand: (index, db) => {
      const s = get();
      const eqBands: [number, number, number, number, number] = [...s.eqBands];
      eqBands[index] = db;
      commit({ ...s, enabled: true, eqBands });
    },
  };
});
