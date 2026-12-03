import React, { useState } from 'react';
import { ListPlus, Play, Send, Sparkles } from 'lucide-react';
import { AITrackCard, getAnyTrack, runAIChat } from '../../services/MusicApiService';
import { useLibraryStore } from '../../store/useLibraryStore';
import { usePlayerStore } from '../../store/usePlayerStore';
import { useUIStore } from '../../store/useUIStore';
import { TrackObject } from '../../types/spotify';

type QuickIntent = {
  label: string;
  prompt: string;
  mode: 'auto' | 'history_only' | 'new_releases_only';
};

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  tracks?: AITrackCard[];
}

const QUICK_PROMPTS: QuickIntent[] = [
  { label: 'Played Recently', prompt: 'Bring back songs I listened to recently', mode: 'history_only' },
  { label: 'Fresh Drops', prompt: 'Play fresh trending Telugu and Hindi hits', mode: 'new_releases_only' },
  { label: 'Surprise Mix', prompt: 'Mix my recent favorites with brand new hits', mode: 'auto' },
];

export const AiAgentsPanel: React.FC = () => {
  const playTrack = usePlayerStore((s) => s.playTrack);
  const playContext = usePlayerStore((s) => s.playContext);
  const currentTrackId = usePlayerStore((s) => s.currentTrackId);
  const likedTrackIds = useLibraryStore((s) => s.likedTrackIds);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const addTrackToPlaylist = useLibraryStore((s) => s.addTrackToPlaylist);
  const showToast = useUIStore((s) => s.showToast);

  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Tell me what kind of music you are craving right now—chill nights, fresh hits, or that song still stuck in your head.',
    },
  ]);

  const submitPrompt = async (
    customPrompt?: string,
    mode: 'auto' | 'history_only' | 'new_releases_only' = 'auto'
  ) => {
    const q = (customPrompt ?? prompt).trim();
    if (!q || loading) return;
    if (!customPrompt) setPrompt('');

    const userTurn: ChatTurn = { id: `u-${Date.now()}`, role: 'user', text: q };
    setTurns((prev) => [...prev, userTurn]);
    setLoading(true);

    try {
      const likedTracks = likedTrackIds
        .map((id) => getAnyTrack(id))
        .filter((t): t is TrackObject => Boolean(t));
      const res = await runAIChat(q, mode, likedTracks);
      const botTurn: ChatTurn = {
        id: `b-${Date.now()}`,
        role: 'assistant',
        text: res.reply,
        tracks: res.tracks,
      };
      setTurns((prev) => [...prev, botTurn]);
    } catch (err) {
      setTurns((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text: err instanceof Error ? err.message : 'Verve AI DJ is taking a quick break. Try again in a moment.',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSavePlaylist = (tracks: AITrackCard[], queryLabel: string) => {
    if (!tracks.length) return;
    const pl = createPlaylist(`Verve Mix: ${queryLabel.slice(0, 26)}`);
    tracks.forEach((t) => addTrackToPlaylist(pl.id, t.id));
    showToast(`Saved ${tracks.length} songs to "${pl.name}"`);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, height: '100%' }}>
      {/* Clean Listener Header */}
      <div className="glass-control-card" style={{ borderRadius: 14, padding: '12px 14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 14, color: '#fff' }}>
          <Sparkles size={16} color="var(--verve-accent, #dfa750)" />
          <span>Your Personal AI DJ</span>
        </div>
        <div style={{ fontSize: 12, color: '#d1d5db', marginTop: 4, lineHeight: 1.45 }}>
          Say your vibe—discover fresh hits, revisit favorites, and press play.
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
          {QUICK_PROMPTS.map((item) => (
            <button
              key={item.label}
              onClick={() => void submitPrompt(item.prompt, item.mode)}
              className="chip"
              style={{ fontSize: 11.5, minHeight: 28, padding: '4px 11px' }}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Chat & Playable Track Cards */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: 1, overflowY: 'auto', minHeight: 180 }}>
        {turns.map((turn) => (
          <div
            key={turn.id}
            style={{
              padding: 12,
              borderRadius: 14,
              background:
                turn.role === 'user'
                  ? 'linear-gradient(135deg, rgba(223, 167, 80, 0.18) 0%, rgba(223, 167, 80, 0.06) 100%)'
                  : 'rgba(255,255,255,0.055)',
              border:
                turn.role === 'user'
                  ? '1px solid rgba(223, 167, 80, 0.36)'
                  : '1px solid rgba(255,255,255,0.1)',
              alignSelf: turn.role === 'user' ? 'flex-end' : 'stretch',
              maxWidth: turn.role === 'user' ? '90%' : '100%',
            }}
          >
            <div style={{ fontSize: 13, lineHeight: 1.45, color: '#fff' }}>{turn.text}</div>

            {turn.tracks && turn.tracks.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    className="encore-btn encore-btn-green"
                    style={{ fontSize: 11.5, padding: '6px 12px' }}
                    onClick={() =>
                      playContext(
                        turn.tracks!.map((t) => t.id),
                        `verve:ai:${turn.id}`,
                        'Verve AI Mix'
                      )
                    }
                  >
                    <Play size={12} fill="#000" /> Play All ({turn.tracks.length})
                  </button>
                  <button
                    className="encore-btn encore-btn-bordered"
                    style={{ fontSize: 11.5, padding: '6px 12px' }}
                    onClick={() => handleSavePlaylist(turn.tracks!, turn.text)}
                  >
                    <ListPlus size={13} /> Save Playlist
                  </button>
                </div>

                {turn.tracks.map((t) => {
                  const isActive = currentTrackId === t.id;
                  const cleanReason = (t.reason || '').trim();
                  return (
                    <div
                      key={t.id}
                      className="tracklist-row"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 9,
                        padding: '6px 8px',
                        height: 'auto',
                        cursor: 'pointer',
                        background: isActive ? 'rgba(223, 167, 80, 0.14)' : 'rgba(255,255,255,0.04)',
                      }}
                      onClick={() =>
                        playTrack(
                          t.id,
                          turn.tracks!.map((x) => x.id),
                          `verve:ai:${turn.id}`,
                          'Verve AI Mix'
                        )
                      }
                    >
                      <img
                        src={t.images?.[0]?.url || '/verve-icon.svg'}
                        alt=""
                        style={{ width: 40, height: 40, borderRadius: 6, objectFit: 'cover', flexShrink: 0 }}
                      />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            fontSize: 12.5,
                            fontWeight: 700,
                            color: isActive ? '#efc278' : '#f5f3ee',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {t.name}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-subdued)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {t.artists.map((a) => a.name).join(', ')}
                        </div>
                        {cleanReason && (
                          <div style={{ fontSize: 10, color: '#9ca3af', marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {cleanReason}
                          </div>
                        )}
                      </div>
                      <Play size={14} color="#dfa750" />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ))}
        {loading && (
          <div style={{ fontSize: 12, color: '#efc278', display: 'flex', alignItems: 'center', gap: 6, padding: 6 }}>
            <Sparkles size={14} /> Tuning into your vibe...
          </div>
        )}
      </div>

      {/* Chat Prompt Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitPrompt();
        }}
        style={{ display: 'flex', gap: 6 }}
      >
        <input
          type="text"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Say a mood, moment, or song you heard..."
          aria-label="Ask Verve AI DJ"
          style={{
            flex: 1,
            padding: '9px 12px',
            borderRadius: 999,
            border: '1px solid rgba(255,255,255,0.16)',
            background: 'rgba(255,255,255,0.07)',
            color: '#fff',
            fontSize: 12.5,
            outline: 'none',
          }}
        />
        <button
          type="submit"
          disabled={loading || !prompt.trim()}
          className="encore-btn encore-btn-green"
          aria-label="Send to Verve AI DJ"
          style={{ width: 36, height: 36, borderRadius: '50%', flexShrink: 0 }}
        >
          <Send size={15} color="#000" />
        </button>
      </form>
    </div>
  );
};
