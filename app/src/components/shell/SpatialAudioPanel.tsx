import React from 'react';
import { AudioWaveform, Headphones, RotateCcw, Sparkles } from 'lucide-react';
import { EQ_FREQUENCIES, SOUND_PRESETS, SoundPresetId } from '../../services/SpatialAudioDSP';
import { useAudioProfileStore } from '../../store/useAudioProfileStore';

const EQ_LABELS = ['60Hz', '230Hz', '910Hz', '3.6kHz', '14kHz'];

export const SpatialAudioPanel: React.FC = () => {
  const preset = useAudioProfileStore((s) => s.preset);
  const enabled = useAudioProfileStore((s) => s.enabled);
  const hrtfEnabled = useAudioProfileStore((s) => s.hrtfEnabled);
  const spatialWidth = useAudioProfileStore((s) => s.spatialWidth);
  const roomDepth = useAudioProfileStore((s) => s.roomDepth);
  const eqBands = useAudioProfileStore((s) => s.eqBands);

  const applyPreset = useAudioProfileStore((s) => s.applyPreset);
  const setEnabled = useAudioProfileStore((s) => s.setEnabled);
  const setHrtfEnabled = useAudioProfileStore((s) => s.setHrtfEnabled);
  const setSpatialWidth = useAudioProfileStore((s) => s.setSpatialWidth);
  const setRoomDepth = useAudioProfileStore((s) => s.setRoomDepth);
  const setEqBand = useAudioProfileStore((s) => s.setEqBand);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Status Banner */}
      <div
        style={{
          padding: 14,
          borderRadius: 8,
          background: enabled
            ? 'linear-gradient(135deg, rgba(16,185,129,0.2) 0%, rgba(16,185,129,0.05) 100%)'
            : 'var(--background-highlight)',
          border: enabled ? '1px solid rgba(16,185,129,0.45)' : '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={16} color={enabled ? '#10b981' : '#b3b3b3'} />
            <span style={{ fontWeight: 800, fontSize: 14 }}>Verve Spatial Studio DSP</span>
          </div>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            aria-label="Enable Spatial Audio DSP"
            style={{ width: 18, height: 18, accentColor: '#10b981', cursor: 'pointer' }}
          />
        </div>
        <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--text-subdued)', lineHeight: 1.4 }}>
          {enabled
            ? 'Active: HRTF 3D elevation + Mid/Side stereo widener + acoustic convolver + 5-band mastering EQ.'
            : 'Bypassed: Direct unprocessed audio stream.'}
        </p>
      </div>

      {/* Sound Presets */}
      <div>
        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-subdued)', textTransform: 'uppercase', marginBottom: 8 }}>
          Sound Modes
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
                  padding: '10px 12px',
                  borderRadius: 6,
                  textAlign: 'left',
                  backgroundColor: active ? 'rgba(16,185,129,0.16)' : 'var(--background-highlight)',
                  border: active ? '1px solid #10b981' : '1px solid transparent',
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 700, color: active ? '#34d399' : '#fff' }}>{p.label}</div>
                <div style={{ fontSize: 11, color: 'var(--text-subdued)', marginTop: 2 }}>{p.subtitle}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Spatial Controls */}
      <div style={{ backgroundColor: 'var(--background-highlight)', borderRadius: 8, padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700 }}>
            <Headphones size={15} color="#10b981" />
            <span>HRTF 3D Elevation</span>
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
            <span>Theater Room Depth</span>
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
      <div style={{ backgroundColor: 'var(--background-highlight)', borderRadius: 8, padding: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
            <AudioWaveform size={15} color="#10b981" />
            <span>5-Band Studio Equalizer</span>
          </div>
          <button
            onClick={() => applyPreset('spatial-atmos')}
            title="Reset to Spatial Atmos 3D"
            style={{ fontSize: 11, color: 'var(--text-subdued)', display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <RotateCcw size={12} /> Reset
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {EQ_FREQUENCIES.map((freq, idx) => (
            <div key={freq} style={{ display: 'grid', gridTemplateColumns: '48px 1fr 42px', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 11, color: 'var(--text-subdued)' }}>{EQ_LABELS[idx]}</span>
              <input
                type="range"
                min={-12}
                max={12}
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
    </div>
  );
};
