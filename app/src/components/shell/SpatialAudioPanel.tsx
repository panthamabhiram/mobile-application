import React, { useRef } from 'react';
import { AudioWaveform, Disc3, FolderOpen, Headphones, RotateCcw, ShieldCheck, Sliders } from 'lucide-react';
import {
  AUDIO_QUALITY_OPTIONS,
  EQ_FREQUENCIES,
  SOUND_PRESETS,
  SoundPresetId,
} from '../../services/SpatialAudioDSP';
import { registerLosslessLocalFiles } from '../../services/MusicApiService';
import { useAudioProfileStore } from '../../store/useAudioProfileStore';
import { usePlayerStore } from '../../store/usePlayerStore';
import { useUIStore } from '../../store/useUIStore';

const EQ_LABELS = ['Sub Bass', 'Warmth', 'Vocals', 'Clarity', 'Sparkle'];

export const SpatialAudioPanel: React.FC = () => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const preset = useAudioProfileStore((s) => s.preset);
  const enabled = useAudioProfileStore((s) => s.enabled);
  const hrtfEnabled = useAudioProfileStore((s) => s.hrtfEnabled);
  const spatialWidth = useAudioProfileStore((s) => s.spatialWidth);
  const roomDepth = useAudioProfileStore((s) => s.roomDepth);
  const eqBands = useAudioProfileStore((s) => s.eqBands);
  const qualityMode = useAudioProfileStore((s) => s.qualityMode);
  const activeStreamInfo = useAudioProfileStore((s) => s.activeStreamInfo);

  const setQualityMode = useAudioProfileStore((s) => s.setQualityMode);
  const applyPreset = useAudioProfileStore((s) => s.applyPreset);
  const setEnabled = useAudioProfileStore((s) => s.setEnabled);
  const setHrtfEnabled = useAudioProfileStore((s) => s.setHrtfEnabled);
  const setSpatialWidth = useAudioProfileStore((s) => s.setSpatialWidth);
  const setRoomDepth = useAudioProfileStore((s) => s.setRoomDepth);
  const setEqBand = useAudioProfileStore((s) => s.setEqBand);

  const playTrack = usePlayerStore((s) => s.playTrack);
  const showToast = useUIStore((s) => s.showToast);

  const handleImportFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const imported = registerLosslessLocalFiles(files);
    if (imported.length > 0) {
      playTrack(
        imported[0].id,
        imported.map((t) => t.id),
        'verve:local-lossless',
        'Songs From Your Device'
      );
      showToast(`Playing ${imported.length} song${imported.length > 1 ? 's' : ''} from your device`);
    }
    e.target.value = '';
  };

  const soundPathText =
    activeStreamInfo.dspMode === 'native-hardware'
      ? 'Direct Phone Sound — Crystal Clear'
      : activeStreamInfo.dspMode === 'web-audio-dsp'
      ? 'Custom 3D Surround & Tone Active'
      : 'Pure Studio Sound — Untouched Original';

  const qualityBadgeLabel = activeStreamInfo.isLossless
    ? 'Studio HD'
    : activeStreamInfo.isPreview
    ? 'Preview'
    : 'Clear HD';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Now Playing Sound Status */}
      <div
        style={{
          padding: 14,
          borderRadius: 10,
          background: activeStreamInfo.isLossless
            ? 'linear-gradient(135deg, rgba(223, 167, 80, 0.18) 0%, rgba(223, 167, 80, 0.05) 100%)'
            : 'var(--background-highlight)',
          border: activeStreamInfo.isLossless
            ? '1px solid rgba(223, 167, 80, 0.42)'
            : '1px solid rgba(255,255,255,0.1)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Disc3 size={16} color={activeStreamInfo.isLossless ? '#efc278' : '#dfa750'} />
            <span style={{ fontWeight: 800, fontSize: 13.5 }}>Now Playing Sound</span>
          </div>
          <span
            style={{
              fontSize: 10.5,
              fontWeight: 800,
              padding: '2px 8px',
              borderRadius: 999,
              backgroundColor: activeStreamInfo.isLossless
                ? 'rgba(223, 167, 80, 0.18)'
                : activeStreamInfo.isPreview
                ? 'rgba(245,158,11,0.2)'
                : 'rgba(255,255,255,0.1)',
              color: activeStreamInfo.isLossless
                ? '#efc278'
                : activeStreamInfo.isPreview
                ? '#fbbf24'
                : '#f5f3ee',
            }}
          >
            {qualityBadgeLabel}
          </span>
        </div>
        <div style={{ marginTop: 8, fontSize: 12, color: '#f5f3ee', fontWeight: 600 }}>
          {activeStreamInfo.sourceLabel}
        </div>
        <div style={{ marginTop: 3, fontSize: 11, color: 'var(--text-subdued)', display: 'flex', alignItems: 'center', gap: 5 }}>
          <ShieldCheck size={12} color="#efc278" />
          <span>{soundPathText}</span>
        </div>
      </div>

      {/* Sound Clarity Selector */}
      <div>
        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-subdued)', textTransform: 'uppercase', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
          <Sliders size={13} color="#dfa750" />
          <span>Sound Clarity</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {AUDIO_QUALITY_OPTIONS.map((opt) => {
            const active = qualityMode === opt.id;
            return (
              <button
                key={opt.id}
                onClick={() => {
                  setQualityMode(opt.id);
                  showToast(`Sound clarity set to ${opt.label}`);
                }}
                style={{
                  padding: '9px 12px',
                  borderRadius: 8,
                  textAlign: 'left',
                  backgroundColor: active ? 'rgba(223, 167, 80, 0.15)' : 'var(--background-highlight)',
                  border: active ? '1px solid #dfa750' : '1px solid rgba(255,255,255,0.06)',
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 700, color: active ? '#efc278' : '#f5f3ee' }}>{opt.label}</div>
                <div style={{ fontSize: 11, color: 'var(--text-subdued)', marginTop: 2 }}>{opt.detail}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Device Music Picker */}
      <div
        style={{
          padding: 12,
          borderRadius: 8,
          backgroundColor: 'var(--background-highlight)',
          border: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*,.flac,.wav,.alac,.aiff,.m4a"
          multiple
          onChange={handleImportFiles}
          style={{ display: 'none' }}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="encore-btn encore-btn-bordered"
          style={{ width: '100%', height: 38, fontSize: 12.5, gap: 8 }}
        >
          <FolderOpen size={15} color="#efc278" />
          <span>Play Songs From Your Device</span>
        </button>
        <div style={{ fontSize: 11, color: 'var(--text-subdued)', marginTop: 6, lineHeight: 1.4 }}>
          Pick any music file saved on your device for instant studio playback.
        </div>
      </div>

      {/* Sound Moods */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-subdued)', textTransform: 'uppercase' }}>
            Sound Moods
          </div>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: 'var(--text-subdued)', cursor: 'pointer' }}>
            <span>Enhance</span>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              aria-label="Enable Sound Moods"
              style={{ width: 16, height: 16, accentColor: '#dfa750', cursor: 'pointer' }}
            />
          </label>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {(Object.keys(SOUND_PRESETS) as SoundPresetId[]).map((id) => {
            const p = SOUND_PRESETS[id];
            const active = preset === id && (id === 'original' ? !enabled : enabled);
            return (
              <button
                key={id}
                onClick={() => applyPreset(id)}
                style={{
                  padding: '9px 12px',
                  borderRadius: 8,
                  textAlign: 'left',
                  backgroundColor: active ? 'rgba(223, 167, 80, 0.15)' : 'var(--background-highlight)',
                  border: active ? '1px solid #dfa750' : '1px solid transparent',
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 700, color: active ? '#efc278' : '#f5f3ee' }}>{p.label}</div>
                <div style={{ fontSize: 11, color: 'var(--text-subdued)', marginTop: 2 }}>{p.subtitle}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Surround & Room Feel */}
      <div style={{ backgroundColor: 'var(--background-highlight)', borderRadius: 8, padding: 14, display: 'flex', flexDirection: 'column', gap: 12, opacity: enabled ? 1 : 0.6 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700 }}>
            <Headphones size={15} color="#dfa750" />
            <span>3D Headphone Wrap</span>
          </div>
          <input
            type="checkbox"
            checked={hrtfEnabled}
            onChange={(e) => setHrtfEnabled(e.target.checked)}
            style={{ width: 17, height: 17, accentColor: '#dfa750', cursor: 'pointer' }}
          />
        </div>

        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
            <span>Spaciousness</span>
            <strong style={{ color: '#efc278' }}>{spatialWidth}%</strong>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={spatialWidth}
            onChange={(e) => setSpatialWidth(Number(e.target.value))}
            style={{ width: '100%', accentColor: '#dfa750' }}
          />
        </div>

        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
            <span>Live Room Vibe</span>
            <strong style={{ color: '#efc278' }}>{roomDepth}%</strong>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={roomDepth}
            onChange={(e) => setRoomDepth(Number(e.target.value))}
            style={{ width: '100%', accentColor: '#dfa750' }}
          />
        </div>
      </div>

      {/* Tone Balance */}
      <div style={{ backgroundColor: 'var(--background-highlight)', borderRadius: 8, padding: 14, opacity: enabled ? 1 : 0.6 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
            <AudioWaveform size={15} color="#dfa750" />
            <span>Tone Balance</span>
          </div>
          <button
            onClick={() => applyPreset('original')}
            title="Reset to Pure Original"
            style={{ fontSize: 11, color: 'var(--text-subdued)', display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <RotateCcw size={12} /> Reset
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {EQ_FREQUENCIES.map((freq, idx) => (
            <div key={freq} style={{ display: 'grid', gridTemplateColumns: '62px 1fr 38px', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 11, color: 'var(--text-subdued)' }}>{EQ_LABELS[idx]}</span>
              <input
                type="range"
                min={-10}
                max={8}
                step={0.5}
                value={eqBands[idx]}
                onChange={(e) => setEqBand(idx, Number(e.target.value))}
                style={{ width: '100%', accentColor: '#dfa750' }}
              />
              <span style={{ fontSize: 11, fontFamily: 'var(--encore-bodyMono-font-stack)', textAlign: 'right', color: eqBands[idx] > 0 ? '#efc278' : 'var(--text-subdued)' }}>
                {eqBands[idx] > 0 ? `+${eqBands[idx]}` : eqBands[idx]}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
