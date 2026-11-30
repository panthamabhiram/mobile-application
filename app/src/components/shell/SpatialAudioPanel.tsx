import React, { useRef } from 'react';
import { AudioWaveform, Disc3, Eye, FolderOpen, Headphones, Layers, RotateCcw, ShieldCheck, Sliders } from 'lucide-react';
import {
  AUDIO_QUALITY_OPTIONS,
  EQ_FREQUENCIES,
  SOUND_PRESETS,
  SoundPresetId,
} from '../../services/SpatialAudioDSP';
import { registerLosslessLocalFiles } from '../../services/MusicApiService';
import { useAudioProfileStore } from '../../store/useAudioProfileStore';
import { usePlayerStore } from '../../store/usePlayerStore';
import { GlassElevation, GlassLegibility, useUIStore } from '../../store/useUIStore';

const EQ_LABELS = ['60Hz', '230Hz', '910Hz', '3.6kHz', '14kHz'];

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
  const glassElevation = useUIStore((s) => s.glassElevation);
  const setGlassElevation = useUIStore((s) => s.setGlassElevation);
  const glassLegibility = useUIStore((s) => s.glassLegibility);
  const setGlassLegibility = useUIStore((s) => s.setGlassLegibility);

  const handleImportFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const imported = registerLosslessLocalFiles(files);
    if (imported.length > 0) {
      playTrack(
        imported[0].id,
        imported.map((t) => t.id),
        'verve:local-lossless',
        'Local Lossless Files'
      );
      showToast(`Loaded ${imported.length} local lossless track${imported.length > 1 ? 's' : ''}`);
    }
    e.target.value = '';
  };

  const dspPathText =
    activeStreamInfo.dspMode === 'native-hardware'
      ? 'Android Hardware Direct Output (Bit-Perfect Bypass)'
      : activeStreamInfo.dspMode === 'web-audio-dsp'
      ? 'Web Audio DSP Active (Phase-Safe Spatial + 5-Band EQ)'
      : 'Bit-Perfect Wire Bypass (Zero Compression / Zero EQ)';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Live Stream & Signal Path Telemetry */}
      <div
        style={{
          padding: 14,
          borderRadius: 10,
          background: activeStreamInfo.isLossless
            ? 'linear-gradient(135deg, rgba(16,185,129,0.22) 0%, rgba(16,185,129,0.06) 100%)'
            : 'var(--background-highlight)',
          border: activeStreamInfo.isLossless
            ? '1px solid rgba(16,185,129,0.48)'
            : '1px solid rgba(255,255,255,0.1)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Disc3 size={16} color={activeStreamInfo.isLossless ? '#34d399' : '#10b981'} />
            <span style={{ fontWeight: 800, fontSize: 13.5 }}>Live Signal Telemetry</span>
          </div>
          <span
            style={{
              fontSize: 10.5,
              fontWeight: 800,
              padding: '2px 8px',
              borderRadius: 999,
              backgroundColor: activeStreamInfo.isLossless
                ? 'rgba(16,185,129,0.22)'
                : activeStreamInfo.isPreview
                ? 'rgba(245,158,11,0.2)'
                : 'rgba(255,255,255,0.1)',
              color: activeStreamInfo.isLossless
                ? '#34d399'
                : activeStreamInfo.isPreview
                ? '#fbbf24'
                : '#fff',
            }}
          >
            {activeStreamInfo.isLossless
              ? 'LOSSLESS'
              : activeStreamInfo.bitrateKbps
              ? `${activeStreamInfo.bitrateKbps} kbps`
              : activeStreamInfo.codec}
          </span>
        </div>
        <div style={{ marginTop: 8, fontSize: 12, color: '#fff', fontWeight: 600 }}>
          {activeStreamInfo.sourceLabel}
        </div>
        <div style={{ marginTop: 3, fontSize: 11, color: 'var(--text-subdued)', display: 'flex', alignItems: 'center', gap: 5 }}>
          <ShieldCheck size={12} color="#34d399" />
          <span>{dspPathText}</span>
        </div>
      </div>

      {/* Streaming & Adaptive Quality Selector */}
      <div>
        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-subdued)', textTransform: 'uppercase', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
          <Sliders size={13} color="#10b981" />
          <span>Streaming Quality</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {AUDIO_QUALITY_OPTIONS.map((opt) => {
            const active = qualityMode === opt.id;
            return (
              <button
                key={opt.id}
                onClick={() => {
                  setQualityMode(opt.id);
                  showToast(`Audio quality set to ${opt.label}`);
                }}
                style={{
                  padding: '9px 12px',
                  borderRadius: 8,
                  textAlign: 'left',
                  backgroundColor: active ? 'rgba(16,185,129,0.16)' : 'var(--background-highlight)',
                  border: active ? '1px solid #10b981' : '1px solid rgba(255,255,255,0.06)',
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 700, color: active ? '#34d399' : '#fff' }}>{opt.label}</div>
                <div style={{ fontSize: 11, color: 'var(--text-subdued)', marginTop: 2 }}>{opt.detail}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* True Local Lossless Player Import */}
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
          <FolderOpen size={15} color="#34d399" />
          <span>Play Local FLAC / WAV / ALAC</span>
        </button>
        <div style={{ fontSize: 11, color: 'var(--text-subdued)', marginTop: 6, lineHeight: 1.4 }}>
          Plays your device&apos;s lossless files natively with zero cloud re-encoding.
        </div>
      </div>

      {/* Sound Modes & DSP Toggle */}
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-subdued)', textTransform: 'uppercase' }}>
            Sound Processing
          </div>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: 'var(--text-subdued)', cursor: 'pointer' }}>
            <span>DSP</span>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              aria-label="Enable Spatial Audio DSP"
              style={{ width: 16, height: 16, accentColor: '#10b981', cursor: 'pointer' }}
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
                  backgroundColor: active ? 'rgba(16,185,129,0.16)' : 'var(--background-highlight)',
                  border: active ? '1px solid #10b981' : '1px solid transparent',
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 700, color: active ? '#34d399' : '#fff' }}>{p.label}</div>
                <div style={{ fontSize: 11, color: 'var(--text-subdued)', marginTop: 2 }}>{p.subtitle}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Spatial Controls */}
      <div style={{ backgroundColor: 'var(--background-highlight)', borderRadius: 8, padding: 14, display: 'flex', flexDirection: 'column', gap: 12, opacity: enabled ? 1 : 0.6 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700 }}>
            <Headphones size={15} color="#10b981" />
            <span>HRTF Surround (&gt;350Hz)</span>
          </div>
          <input
            type="checkbox"
            checked={hrtfEnabled}
            onChange={(e) => setHrtfEnabled(e.target.checked)}
            style={{ width: 17, height: 17, accentColor: '#10b981', cursor: 'pointer' }}
          />
        </div>

        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
            <span>Stereo Soundstage Width</span>
            <strong style={{ color: '#34d399' }}>{spatialWidth}%</strong>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={spatialWidth}
            onChange={(e) => setSpatialWidth(Number(e.target.value))}
            style={{ width: '100%', accentColor: '#10b981' }}
          />
        </div>

        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
            <span>Room Depth</span>
            <strong style={{ color: '#34d399' }}>{roomDepth}%</strong>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={roomDepth}
            onChange={(e) => setRoomDepth(Number(e.target.value))}
            style={{ width: '100%', accentColor: '#10b981' }}
          />
        </div>
      </div>

      {/* 5-Band Parametric EQ */}
      <div style={{ backgroundColor: 'var(--background-highlight)', borderRadius: 8, padding: 14, opacity: enabled ? 1 : 0.6 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
            <AudioWaveform size={15} color="#10b981" />
            <span>5-Band Equalizer</span>
          </div>
          <button
            onClick={() => applyPreset('original')}
            title="Reset to Bit-Perfect Original"
            style={{ fontSize: 11, color: 'var(--text-subdued)', display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <RotateCcw size={12} /> Bit-Perfect
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {EQ_FREQUENCIES.map((freq, idx) => (
            <div key={freq} style={{ display: 'grid', gridTemplateColumns: '48px 1fr 42px', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 11, color: 'var(--text-subdued)' }}>{EQ_LABELS[idx]}</span>
              <input
                type="range"
                min={-10}
                max={8}
                step={0.5}
                value={eqBands[idx]}
                onChange={(e) => setEqBand(idx, Number(e.target.value))}
                style={{ width: '100%', accentColor: '#10b981' }}
              />
              <span style={{ fontSize: 11, fontFamily: 'var(--encore-bodyMono-font-stack)', textAlign: 'right', color: eqBands[idx] > 0 ? '#34d399' : '#b3b3b3' }}>
                {eqBands[idx] > 0 ? `+${eqBands[idx]}` : eqBands[idx]}dB
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Liquid Glass Elevation & Legibility Controls */}
      <div className="glass-control-card" style={{ borderRadius: 12, padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
            <Layers size={15} color="#10b981" />
            <span>Liquid Glass &amp; Specular Depth</span>
          </div>
          <span style={{ fontSize: 10.5, fontWeight: 700, color: '#34d399', textTransform: 'uppercase' }}>
            {glassElevation}
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
          {(['subtle', 'elevated', 'ultra'] as GlassElevation[]).map((lvl) => {
            const active = glassElevation === lvl;
            return (
              <button
                key={lvl}
                onClick={() => {
                  setGlassElevation(lvl);
                  showToast(`Glass elevation: ${lvl}`);
                }}
                style={{
                  padding: '7px 8px',
                  borderRadius: 8,
                  fontSize: 12,
                  fontWeight: active ? 700 : 500,
                  textTransform: 'capitalize',
                  border: active ? '1px solid rgba(52,211,153,0.7)' : '1px solid rgba(255,255,255,0.1)',
                  background: active ? 'rgba(16,185,129,0.22)' : 'rgba(255,255,255,0.05)',
                  color: active ? '#34d399' : '#e5e7eb',
                  transition: 'all 220ms cubic-bezier(0.22, 1.18, 0.36, 1)',
                }}
              >
                {lvl}
              </button>
            );
          })}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
            <Eye size={14} color="#34d399" />
            <span>High-Contrast Legibility Scrim</span>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            {(['standard', 'high-contrast'] as GlassLegibility[]).map((mode) => {
              const active = glassLegibility === mode;
              return (
                <button
                  key={mode}
                  onClick={() => {
                    setGlassLegibility(mode);
                    showToast(mode === 'high-contrast' ? 'High-Contrast glass legibility enabled' : 'Standard translucent glass');
                  }}
                  style={{
                    padding: '4px 9px',
                    borderRadius: 999,
                    fontSize: 11,
                    fontWeight: 700,
                    border: active ? '1px solid rgba(52,211,153,0.7)' : '1px solid rgba(255,255,255,0.1)',
                    background: active ? 'rgba(16,185,129,0.22)' : 'rgba(255,255,255,0.05)',
                    color: active ? '#34d399' : '#b3b3b3',
                  }}
                >
                  {mode === 'standard' ? 'Standard' : 'Crisp'}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
