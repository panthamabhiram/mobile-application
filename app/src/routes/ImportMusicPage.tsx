import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Clipboard,
  Download,
  ExternalLink,
  Heart,
  Link2,
  ListMusic,
  Loader2,
  Music2,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiUrl } from '../services/apiBase';
import { getAnyTrack, registerEntities } from '../services/MusicApiService';
import { useAuthStore } from '../store/useAuthStore';
import { useLibraryStore } from '../store/useLibraryStore';
import { useUIStore } from '../store/useUIStore';
import { TrackObject } from '../types/spotify';

type ModeTab = 'import' | 'export' | 'syncs';
type WizardStep = 'intro' | 'select-service' | 'connect' | 'select-items' | 'done';

interface ProviderInfo {
  id: string;
  name: string;
  oauthSupported: boolean;
  oauthConfigured: boolean;
  requiresClientIdOnly?: boolean;
  supportsPublicUrl: boolean;
  supportsPush: boolean;
  connected?: { provider: string; display_name?: string; avatar_url?: string } | null;
  note: string;
}

interface RawTrack {
  id?: string;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  imageUrl: string;
  source: string;
  videoId?: string;
}

interface ImportCollection {
  id: string;
  kind: 'liked' | 'playlist' | 'album' | 'artist';
  name: string;
  imageUrl: string;
  trackCount: number;
  tracks: RawTrack[];
}

interface SyncSourceRecord {
  id: string;
  provider: string;
  sourceLabel: string;
  sourceUrl: string;
  targetKind: string;
  targetPlaylistId: string;
  lastTrackCount: number;
  lastSyncedAt: number;
}

interface ServiceTile {
  id: string;
  name: string;
  tag: string;
  glyph: string;
  kind: 'app' | 'manual';
  sampleUrl?: string;
}

const SERVICE_TILES: ServiceTile[] = [
  { id: 'spotify', name: 'Spotify', tag: 'OAuth / Link / CSV', glyph: 'SP', kind: 'app', sampleUrl: 'https://open.spotify.com/playlist/...' },
  { id: 'youtube_music', name: 'YouTube Music', tag: 'Google OAuth / Link', glyph: 'YM', kind: 'app', sampleUrl: 'https://music.youtube.com/playlist?list=...' },
  { id: 'jiosaavn', name: 'JioSaavn', tag: 'Playlist / Album Link', glyph: 'JS', kind: 'app', sampleUrl: 'https://www.jiosaavn.com/featured/...' },
  { id: 'youtube', name: 'YouTube', tag: 'Playlist URL', glyph: 'YT', kind: 'app', sampleUrl: 'https://www.youtube.com/playlist?list=...' },
  { id: 'amazon_music', name: 'Amazon Music', tag: 'Partner / File Export', glyph: 'AM', kind: 'app' },
  { id: 'apple_music', name: 'Apple Music', tag: 'File Export / Text', glyph: 'AP', kind: 'app' },
  { id: 'text', name: 'Free text', tag: 'Artist - Song list', glyph: 'TXT', kind: 'manual' },
  { id: 'file', name: 'Upload file', tag: 'CSV, JSON, M3U, TXT', glyph: 'CSV', kind: 'manual' },
  { id: 'url', name: 'URL', tag: 'Auto-detect any link', glyph: 'URL', kind: 'manual', sampleUrl: 'https://open.spotify.com/playlist/...' },
];

export const ImportMusicPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const token = useAuthStore((s) => s.token);
  const showToast = useUIStore((s) => s.showToast);
  const likedTrackIds = useLibraryStore((s) => s.likedTrackIds);
  const playlists = useLibraryStore((s) => s.playlists);
  const mergeImportedTracks = useLibraryStore((s) => s.mergeImportedTracks);

  const [modeTab, setModeTab] = useState<ModeTab>('import');
  const [step, setStep] = useState<WizardStep>('intro');
  const [serviceFilter, setServiceFilter] = useState('');
  const [selectedService, setSelectedService] = useState<ServiceTile | null>(null);
  const [providers, setProviders] = useState<ProviderInfo[]>([]);

  // Connect & Authorize State
  const [clientIdInput, setClientIdInput] = useState('');
  const [linkInput, setLinkInput] = useState('');
  const [freeTextInput, setFreeTextInput] = useState('');
  const [uploadedFilename, setUploadedFilename] = useState('');
  const [connectMethod, setConnectMethod] = useState<'oauth' | 'url' | 'text' | 'file'>('oauth');
  const [busy, setBusy] = useState(false);
  const [connectError, setConnectError] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  // Loaded Collections for Step 4 Selection
  const [connectedProfile, setConnectedProfile] = useState<{ displayName?: string; avatarUrl?: string } | null>(null);
  const [sourceUrlUsed, setSourceUrlUsed] = useState('');
  const [collections, setCollections] = useState<ImportCollection[]>([]);
  const [selectedColIds, setSelectedColIds] = useState<Record<string, boolean>>({});
  const [addToLikedSongs, setAddToLikedSongs] = useState(true);
  const [savePlaylists, setSavePlaylists] = useState(true);
  const [keepSynced, setKeepSynced] = useState(true);

  // Result Summary
  const [transferResult, setTransferResult] = useState<{
    matchedCount: number;
    requestedCount: number;
    likedTrackIdsAdded: string[];
  } | null>(null);

  // Syncs & Outbound Export & Parallel Bidirectional Transfer
  const [syncs, setSyncs] = useState<SyncSourceRecord[]>([]);
  const [syncBusy, setSyncBusy] = useState(false);
  const [parallelBusy, setParallelBusy] = useState(false);
  const [parallelSummary, setParallelSummary] = useState<string>('');
  const [pushTarget, setPushTarget] = useState<'spotify' | 'youtube_music'>('spotify');
  const [exportSourceId, setExportSourceId] = useState<string>('liked');
  const [exportBusy, setExportBusy] = useState(false);

  const authHeaders = (json = false): Record<string, string> => {
    const h: Record<string, string> = {};
    if (json) h['Content-Type'] = 'application/json';
    if (token) h['Authorization'] = `Bearer ${token}`;
    return h;
  };

  const refreshProvidersAndSyncs = async () => {
    try {
      const [pRes, sRes] = await Promise.all([
        fetch(apiUrl('/api/import/providers'), { headers: authHeaders() }),
        fetch(apiUrl('/api/import/syncs'), { headers: authHeaders() }),
      ]);
      if (pRes.ok) {
        const pd = await pRes.json();
        setProviders(pd.providers || []);
      }
      if (sRes.ok) {
        const sd = await sRes.json();
        setSyncs(sd.syncs || []);
      }
    } catch {
      // ignore offline backend during idle preview
    }
  };

  useEffect(() => {
    void refreshProvidersAndSyncs();
  }, [token]);

  // Handle real OAuth return callback (?code=...&state=...)
  useEffect(() => {
    const code = searchParams.get('code');
    const state = searchParams.get('state');
    const oauthErr = searchParams.get('error');
    if (oauthErr) {
      setConnectError(`Authorization canceled or denied: ${oauthErr}`);
      setStep('connect');
      setSearchParams({});
      return;
    }
    if (code && state) {
      setBusy(true);
      setStep('connect');
      void (async () => {
        try {
          const redirectUri = `${window.location.origin}/import`;
          const res = await fetch(apiUrl('/api/import/oauth/exchange'), {
            method: 'POST',
            headers: authHeaders(true),
            body: JSON.stringify({ state, code, redirectUri }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.detail || 'OAuth authorization failed');
          const svc = SERVICE_TILES.find((t) => t.id === data.provider) || SERVICE_TILES[0];
          setSelectedService(svc);
          setConnectedProfile(data.profile || null);
          applyLoadedCollections(data.collections || [], '');
          showToast(`Connected ${svc.name} library`);
          void refreshProvidersAndSyncs();
        } catch (err) {
          setConnectError(err instanceof Error ? err.message : 'Could not complete OAuth authorization');
        } finally {
          setBusy(false);
          setSearchParams({});
        }
      })();
    }
  }, []);

  const filteredTiles = useMemo(() => {
    const q = serviceFilter.trim().toLowerCase();
    if (!q) return SERVICE_TILES;
    return SERVICE_TILES.filter(
      (s) => s.name.toLowerCase().includes(q) || s.tag.toLowerCase().includes(q)
    );
  }, [serviceFilter]);

  const activeProviderInfo = useMemo(
    () => providers.find((p) => p.id === selectedService?.id) || null,
    [providers, selectedService]
  );

  const applyLoadedCollections = (cols: ImportCollection[], usedUrl: string) => {
    setCollections(cols);
    setSourceUrlUsed(usedUrl);
    const nextSel: Record<string, boolean> = {};
    cols.forEach((c) => {
      nextSel[c.id] = true;
    });
    setSelectedColIds(nextSel);
    setStep('select-items');
  };

  const handleChooseTile = (tile: ServiceTile) => {
    setSelectedService(tile);
    setConnectError('');
    setConnectedProfile(null);
    const info = providers.find((p) => p.id === tile.id);
    if (tile.id === 'text') setConnectMethod('text');
    else if (tile.id === 'file') setConnectMethod('file');
    else if (tile.id === 'url' || tile.id === 'jiosaavn' || tile.id === 'youtube') setConnectMethod('url');
    else if (info?.oauthSupported) setConnectMethod('oauth');
    else setConnectMethod('file');
    setStep('connect');
  };

  const handleLaunchOAuth = async () => {
    if (!selectedService) return;
    setConnectError('');
    setBusy(true);
    try {
      const redirectUri = `${window.location.origin}/import`;
      const res = await fetch(apiUrl('/api/import/oauth/authorize-url'), {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          provider: selectedService.id,
          redirectUri,
          clientId: clientIdInput.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Could not start authorization');
      window.location.assign(data.authorizeUrl);
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : 'Authorization failed');
      setBusy(false);
    }
  };

  const handleLoadConnectedOAuth = async () => {
    if (!selectedService) return;
    setConnectError('');
    setBusy(true);
    try {
      const res = await fetch(apiUrl(`/api/import/oauth/${selectedService.id}/library`), {
        headers: authHeaders(),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Could not fetch connected library');
      setConnectedProfile(data.profile || null);
      applyLoadedCollections(data.collections || [], '');
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : 'Failed loading library');
    } finally {
      setBusy(false);
    }
  };

  const handleParseManual = async (modeOverride?: 'url' | 'text' | 'file', fileText?: string, fileName?: string) => {
    const activeMode = modeOverride || connectMethod;
    setConnectError('');
    setBusy(true);
    try {
      const bodyPayload =
        activeMode === 'url'
          ? { provider: selectedService?.id || 'auto', url: linkInput.trim() }
          : {
              provider: selectedService?.id || 'text',
              text: (fileText ?? freeTextInput).trim(),
              filename: fileName ?? (uploadedFilename || undefined),
            };
      const res = await fetch(apiUrl('/api/import/parse'), {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify(bodyPayload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Could not parse tracks');
      applyLoadedCollections(data.collections || [], data.sourceUrl || (activeMode === 'url' ? linkInput.trim() : ''));
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : 'Import parse error');
    } finally {
      setBusy(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadedFilename(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      setFreeTextInput(content);
      void handleParseManual('file', content, file.name);
    };
    reader.readAsText(file);
  };

  const selectedCollections = collections.filter((c) => selectedColIds[c.id]);
  const totalSelectedTracks = selectedCollections.reduce((acc, c) => acc + c.tracks.length, 0);

  const handleTransferToVerve = async () => {
    if (selectedCollections.length === 0) return;
    setBusy(true);
    setConnectError('');
    try {
      const res = await fetch(apiUrl('/api/import/commit'), {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          provider: selectedService?.id || 'external',
          sourceUrl: sourceUrlUsed || undefined,
          addToLikedSongs,
          savePlaylists,
          keepSynced: Boolean(keepSynced && (sourceUrlUsed || activeProviderInfo?.connected)),
          collections: selectedCollections,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Transfer failed');
      const matched: TrackObject[] = data.hydratedTracks || [];
      if (matched.length > 0) {
        registerEntities({ tracks: matched, playlists: data.createdPlaylists || [] });
      }
      mergeImportedTracks(data.likedTrackIdsAdded || [], data.createdPlaylists || []);
      setTransferResult({
        matchedCount: data.matchedCount || 0,
        requestedCount: data.requestedCount || 0,
        likedTrackIdsAdded: data.likedTrackIdsAdded || [],
      });
      setStep('done');
      showToast(`Transferred ${data.matchedCount || 0} songs to Verve`);
      void refreshProvidersAndSyncs();
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : 'Transfer error');
    } finally {
      setBusy(false);
    }
  };

  // Build tracks list for Outbound Transfer / Export
  const exportTracks = useMemo(() => {
    const ids =
      exportSourceId === 'liked'
        ? likedTrackIds
        : playlists.find((p) => p.id === exportSourceId)?.trackIds || [];
    return ids
      .map((id) => getAnyTrack(id))
      .filter((t): t is TrackObject => Boolean(t))
      .map((t) => ({
        id: t.id,
        title: t.name,
        artist: t.artists.map((a) => a.name).join(', '),
        album: t.albumName,
        durationMs: t.duration_ms,
        imageUrl: t.images[0]?.url || '',
        source: t.source || 'verve',
        videoId: t.id,
      }));
  }, [exportSourceId, likedTrackIds, playlists]);

  const handleDownloadExport = async (format: 'csv' | 'json' | 'txt') => {
    setExportBusy(true);
    try {
      const name =
        exportSourceId === 'liked'
          ? 'Liked Songs'
          : playlists.find((p) => p.id === exportSourceId)?.name || 'Verve Playlist';
      const res = await fetch(apiUrl('/api/import/export'), {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ format, name, tracks: exportTracks }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Export failed');
      const blob = new Blob([data.content], { type: data.mimeType || 'text/plain' });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = data.filename || `verve-export.${format}`;
      a.click();
      URL.revokeObjectURL(blobUrl);
      showToast(`Exported ${exportTracks.length} songs (${format.toUpperCase()})`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Export error');
    } finally {
      setExportBusy(false);
    }
  };

  const handleCopyTracklist = async () => {
    const lines = exportTracks.map((t) => `${t.artist} - ${t.title}`).join('\n');
    await navigator.clipboard.writeText(lines);
    showToast(`Copied ${exportTracks.length} songs for TuneMyMusic / external apps`);
  };

  const handlePushToConnected = async () => {
    setExportBusy(true);
    try {
      const name =
        exportSourceId === 'liked'
          ? 'Verve Liked Songs'
          : playlists.find((p) => p.id === exportSourceId)?.name || 'Verve Playlist';
      const res = await fetch(apiUrl(`/api/import/push/${pushTarget}`), {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ provider: pushTarget, playlistName: name, tracks: exportTracks }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Push failed');
      showToast(`Transferred ${data.pushedCount} songs to ${pushTarget === 'spotify' ? 'Spotify' : 'YouTube Music'}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Connect OAuth first to transfer directly');
    } finally {
      setExportBusy(false);
    }
  };

  const handleRunSavedSync = async (syncId: string) => {
    setSyncBusy(true);
    try {
      const res = await fetch(apiUrl(`/api/import/syncs/${syncId}/run`), {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Sync failed');
      const matched: TrackObject[] = data.hydratedTracks || [];
      if (matched.length > 0 || (data.createdPlaylists && data.createdPlaylists.length > 0)) {
        registerEntities({ tracks: matched, playlists: data.createdPlaylists || [] });
      }
      mergeImportedTracks(data.likedTrackIdsAdded || [], data.createdPlaylists || []);
      if (data.updatedPlaylistId) {
        void useLibraryStore.getState().hydrateFromBackend();
      }
      showToast(`Synced ${data.matchedCount || 0} songs${data.updatedPlaylistId ? ' to playlist' : ' into Liked Songs'}`);
      void refreshProvidersAndSyncs();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setSyncBusy(false);
    }
  };

  const handleRunAllSyncs = async () => {
    setSyncBusy(true);
    try {
      const res = await fetch(apiUrl('/api/import/syncs/run-all'), {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Parallel sync failed');
      const matched: TrackObject[] = data.hydratedTracks || [];
      if (matched.length > 0 || (data.createdPlaylists && data.createdPlaylists.length > 0)) {
        registerEntities({ tracks: matched, playlists: data.createdPlaylists || [] });
      }
      mergeImportedTracks(data.likedTrackIdsAdded || [], data.createdPlaylists || []);
      if ((data.updatedPlaylistIds && data.updatedPlaylistIds.length > 0) || (data.createdPlaylists && data.createdPlaylists.length > 0)) {
        void useLibraryStore.getState().hydrateFromBackend();
      }
      showToast(`Synced ${data.matchedCount || 0} tracks across ${data.syncedSourcesCount || 0} sources in parallel`);
      void refreshProvidersAndSyncs();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Parallel sync failed');
    } finally {
      setSyncBusy(false);
    }
  };

  const handleRunParallelTransfer = async (outboundMode: 'oauth' | 'csv' = 'oauth') => {
    setParallelBusy(true);
    setParallelSummary('');
    try {
      const sourceName =
        exportSourceId === 'liked'
          ? 'Verve Liked Songs'
          : playlists.find((p) => p.id === exportSourceId)?.name || 'Verve Playlist';
      const outboundTargets =
        exportTracks.length > 0
          ? [
              {
                provider: outboundMode === 'csv' ? 'csv' : pushTarget,
                playlistName: sourceName,
                tracks: exportTracks,
              },
            ]
          : [];
      const res = await fetch(apiUrl('/api/import/parallel-transfer'), {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({
          runSavedSyncs: true,
          inboundUrl: linkInput.trim() || undefined,
          outboundTargets,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Parallel transfer failed');

      const inbound = data.inbound || {};
      const matched: TrackObject[] = inbound.hydratedTracks || [];
      if (matched.length > 0 || (inbound.createdPlaylists && inbound.createdPlaylists.length > 0)) {
        registerEntities({ tracks: matched, playlists: inbound.createdPlaylists || [] });
      }
      mergeImportedTracks(inbound.likedTrackIdsAdded || [], inbound.createdPlaylists || []);
      if (
        (inbound.updatedPlaylistIds && inbound.updatedPlaylistIds.length > 0) ||
        (inbound.createdPlaylists && inbound.createdPlaylists.length > 0)
      ) {
        void useLibraryStore.getState().hydrateFromBackend();
      }

      const outRes = (data.outbound?.results || [])[0];
      if (outRes?.content) {
        const blob = new Blob([outRes.content], { type: outRes.mimeType || 'text/csv' });
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = outRes.filename || 'verve-parallel-export.csv';
        a.click();
        URL.revokeObjectURL(blobUrl);
      }

      const outMsg = outRes
        ? outRes.pushedCount !== undefined
          ? `${outRes.pushedCount} pushed to ${outRes.provider}`
          : `exported ${exportTracks.length} tracks`
        : data.outbound?.errors?.[0]?.detail || 'no outbound target';
      const summary = `Parallel transfer (${data.elapsedMs || 0}ms): inbound ${inbound.matchedCount || 0} matched • outbound ${outMsg}`;
      setParallelSummary(summary);
      showToast(summary);
      void refreshProvidersAndSyncs();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Parallel transfer failed');
    } finally {
      setParallelBusy(false);
    }
  };

  return (
    <div style={{ maxWidth: 920, margin: '0 auto', padding: '28px 24px 80px' }}>
      {/* Top Breadcrumb + Mode Switcher */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 24 }}>
        <button
          onClick={() => (step !== 'intro' && modeTab === 'import' ? setStep('select-service') : navigate('/preferences'))}
          className="encore-btn encore-btn-tinted"
          style={{ height: 34, padding: '0 14px', fontSize: 13 }}
        >
          <ArrowLeft size={15} />
          <span>{step !== 'intro' && modeTab === 'import' ? 'All services' : 'Settings'}</span>
        </button>

        <div
          style={{
            display: 'inline-flex',
            background: 'rgba(255, 255, 255, 0.05)',
            border: '1px solid rgba(255, 255, 255, 0.1)',
            borderRadius: 9999,
            padding: 3,
            gap: 2,
          }}
        >
          {([
            { id: 'import', label: 'Import to Verve' },
            { id: 'export', label: 'Transfer from Verve' },
            { id: 'syncs', label: `Active Syncs (${syncs.length})` },
          ] as const).map((tab) => {
            const active = modeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setModeTab(tab.id)}
                style={{
                  borderRadius: 9999,
                  padding: '6px 14px',
                  fontSize: 12.5,
                  fontWeight: 700,
                  background: active ? 'var(--verve-cta-bg, #f4f1ea)' : 'transparent',
                  color: active ? 'var(--verve-cta-ink, #0b0b0d)' : 'var(--text-subdued)',
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* ================= MODE 1: IMPORT WIZARD (4 STEPS) ================= */}
      {modeTab === 'import' && step === 'intro' && (
        <div
          className="glass-control-card"
          style={{
            borderRadius: 24,
            padding: '44px 32px',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 18,
          }}
        >
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 12, marginBottom: 4 }}>
            <div style={{ width: 52, height: 52, borderRadius: 14, background: 'rgba(223,167,80,0.14)', border: '1px solid rgba(223,167,80,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Music2 size={24} color="#efc278" />
            </div>
            <ArrowRight size={20} color="#dfa750" />
            <div style={{ width: 52, height: 52, borderRadius: 14, background: 'var(--verve-cta-bg, #f4f1ea)', color: '#0b0b0d', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, fontSize: 20 }}>
              V
            </div>
          </div>

          <div className="shelf-eyebrow" style={{ marginBottom: 0 }}>CROSS-PLATFORM MUSIC TRANSFER</div>
          <h1 style={{ fontSize: 'clamp(28px, 4vw, 38px)', fontWeight: 900, letterSpacing: '-0.03em', margin: 0, maxWidth: 580 }}>
            Import your existing music to Verve
          </h1>
          <p style={{ fontSize: 15, color: 'var(--text-subdued)', maxWidth: 540, lineHeight: 1.6, margin: 0 }}>
            Transfer Liked Songs, playlists, and collections from Spotify, YouTube Music, JioSaavn, Amazon Music,
            Apple Music, or exported files directly into Your Library. Your original music apps remain untouched.
          </p>

          <button
            onClick={() => setStep('select-service')}
            className="encore-btn encore-btn-white"
            style={{ height: 48, padding: '0 28px', fontSize: 15, fontWeight: 800, marginTop: 6 }}
          >
            Get started
          </button>

          <div style={{ fontSize: 12, color: 'var(--text-subdued)', maxWidth: 480, lineHeight: 1.5, marginTop: 8 }}>
            Supports Spotify &amp; YouTube OAuth authorization when configured, direct public playlist links, and universal CSV/JSON/text track lists.
          </div>
        </div>
      )}

      {modeTab === 'import' && step === 'select-service' && (
        <div>
          <div style={{ textAlign: 'center', marginBottom: 22 }}>
            <h1 style={{ fontSize: 28, fontWeight: 800, margin: '0 0 6px' }}>Transfer your music to Verve</h1>
            <p style={{ fontSize: 14.5, color: 'var(--text-subdued)', margin: 0 }}>Choose a service to transfer from.</p>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              background: 'rgba(255, 255, 255, 0.05)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              borderRadius: 12,
              padding: '10px 14px',
              marginBottom: 20,
            }}
          >
            <Search size={16} color="var(--text-subdued)" />
            <input
              value={serviceFilter}
              onChange={(e) => setServiceFilter(e.target.value)}
              placeholder="Search services (Spotify, YouTube Music, JioSaavn, Amazon Music...)"
              style={{ background: 'transparent', border: 'none', outline: 'none', color: 'var(--text-base)', fontSize: 14, width: '100%' }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))', gap: 12 }}>
            {filteredTiles.map((tile) => {
              const info = providers.find((p) => p.id === tile.id);
              const isConnected = Boolean(info?.connected);
              return (
                <button
                  key={tile.id}
                  onClick={() => handleChooseTile(tile)}
                  className="bento-card"
                  style={{
                    minHeight: 132,
                    padding: 18,
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    textAlign: 'left',
                    borderRadius: 16,
                  }}
                >
                  <div style={{ display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 10,
                        background: 'rgba(223, 167, 80, 0.14)',
                        border: '1px solid rgba(223, 167, 80, 0.35)',
                        color: '#efc278',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontWeight: 900,
                        fontSize: 13,
                      }}
                    >
                      {tile.glyph}
                    </span>
                    {isConnected && (
                      <span style={{ fontSize: 10.5, fontWeight: 700, color: '#efc278', background: 'rgba(223,167,80,0.14)', padding: '2px 8px', borderRadius: 999 }}>
                        Connected
                      </span>
                    )}
                  </div>
                  <div>
                    <div style={{ fontSize: 15.5, fontWeight: 800, color: 'var(--text-base)' }}>{tile.name}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-subdued)', marginTop: 3 }}>{tile.tag}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {modeTab === 'import' && step === 'connect' && selectedService && (
        <div className="glass-control-card" style={{ borderRadius: 20, padding: 28, maxWidth: 680, margin: '0 auto' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 16 }}>
            <div>
              <div className="shelf-eyebrow">STEP 2 • AUTHORIZE &amp; CONNECT</div>
              <h2 style={{ fontSize: 22, fontWeight: 800, margin: '4px 0 0' }}>Connect {selectedService.name}</h2>
            </div>
            <button onClick={() => setStep('select-service')} className="encore-btn encore-btn-tinted" style={{ height: 32, padding: '0 12px', fontSize: 12.5 }}>
              Change app
            </button>
          </div>

          {activeProviderInfo && (
            <div style={{ padding: '12px 14px', borderRadius: 12, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', fontSize: 13, color: 'var(--text-subdued)', marginBottom: 18, lineHeight: 1.5 }}>
              {activeProviderInfo.note}
            </div>
          )}

          {/* Method Switcher */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 18 }}>
            {activeProviderInfo?.oauthSupported && (
              <button
                onClick={() => setConnectMethod('oauth')}
                className={`chip ${connectMethod === 'oauth' ? 'selected' : ''}`}
                style={{ fontSize: 12.5, minHeight: 32, padding: '4px 12px' }}
              >
                Official OAuth Sign-In
              </button>
            )}
            {(selectedService.id === 'url' || activeProviderInfo?.supportsPublicUrl || selectedService.id === 'spotify' || selectedService.id === 'youtube_music' || selectedService.id === 'jiosaavn' || selectedService.id === 'youtube') && (
              <button
                onClick={() => setConnectMethod('url')}
                className={`chip ${connectMethod === 'url' ? 'selected' : ''}`}
                style={{ fontSize: 12.5, minHeight: 32, padding: '4px 12px' }}
              >
                Playlist / Album URL
              </button>
            )}
            <button
              onClick={() => setConnectMethod('file')}
              className={`chip ${connectMethod === 'file' ? 'selected' : ''}`}
              style={{ fontSize: 12.5, minHeight: 32, padding: '4px 12px' }}
            >
              Upload File (CSV / JSON)
            </button>
            <button
              onClick={() => setConnectMethod('text')}
              className={`chip ${connectMethod === 'text' ? 'selected' : ''}`}
              style={{ fontSize: 12.5, minHeight: 32, padding: '4px 12px' }}
            >
              Paste Track List
            </button>
          </div>

          {connectError && (
            <div style={{ padding: '10px 12px', borderRadius: 10, background: 'rgba(227,93,106,0.14)', border: '1px solid rgba(227,93,106,0.4)', color: '#fda4af', fontSize: 13, marginBottom: 14 }}>
              {connectError}
            </div>
          )}

          {connectMethod === 'oauth' && activeProviderInfo?.oauthSupported && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ padding: 14, borderRadius: 12, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', fontSize: 13, lineHeight: 1.55 }}>
                <strong style={{ display: 'block', marginBottom: 6 }}>To grant {selectedService.name} library permissions:</strong>
                <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--text-subdued)' }}>
                  <li>Clicking <strong>Allow &amp; Continue</strong> opens {selectedService.name}&apos;s official OAuth screen.</li>
                  <li>Read permission lets Verve inspect your Liked Songs, Playlists, Albums &amp; Artists so you can choose what to move.</li>
                </ul>
              </div>

              {activeProviderInfo.connected && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', borderRadius: 12, background: 'var(--verve-accent-soft)', border: '1px solid var(--verve-accent-border)' }}>
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: '#efc278' }}>
                      Connected as {activeProviderInfo.connected.display_name || selectedService.name}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-subdued)' }}>Ready to load your playlists &amp; Liked Songs</div>
                  </div>
                  <button onClick={handleLoadConnectedOAuth} disabled={busy} className="encore-btn encore-btn-white" style={{ height: 36, padding: '0 16px', fontSize: 13 }}>
                    {busy ? <Loader2 size={15} className="spin" /> : 'Load My Library'}
                  </button>
                </div>
              )}

              {!activeProviderInfo.oauthConfigured && (
                <div>
                  <label style={{ display: 'block', fontSize: 12, color: 'var(--text-subdued)', marginBottom: 6 }}>
                    App Client ID ({selectedService.id === 'spotify' ? 'SPOTIFY_CLIENT_ID' : 'GOOGLE_CLIENT_ID'} — set in backend `.env` or enter below; Redirect URI: <code>{window.location.origin}/import</code>)
                  </label>
                  <input
                    value={clientIdInput}
                    onChange={(e) => setClientIdInput(e.target.value)}
                    placeholder={`Enter ${selectedService.name} OAuth Client ID`}
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: 10,
                      background: 'rgba(255,255,255,0.06)',
                      border: '1px solid rgba(255,255,255,0.14)',
                      color: 'var(--text-base)',
                      fontSize: 13.5,
                    }}
                  />
                </div>
              )}

              <button
                onClick={handleLaunchOAuth}
                disabled={busy || (!activeProviderInfo.oauthConfigured && !clientIdInput.trim())}
                className="encore-btn encore-btn-green"
                style={{ height: 44, fontSize: 14, width: '100%' }}
              >
                {busy ? <Loader2 size={16} /> : <ExternalLink size={16} />}
                <span>Allow &amp; Continue to {selectedService.name}</span>
              </button>
            </div>
          )}

          {connectMethod === 'url' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label style={{ fontSize: 13, fontWeight: 600 }}>
                Paste public playlist or album link ({selectedService.sampleUrl || 'Spotify / YouTube Music / JioSaavn'})
              </label>
              <div style={{ display: 'flex', gap: 8 }}>
                <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, padding: '0 12px', borderRadius: 10, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.14)' }}>
                  <Link2 size={16} color="var(--text-subdued)" />
                  <input
                    value={linkInput}
                    onChange={(e) => setLinkInput(e.target.value)}
                    placeholder={selectedService.sampleUrl || 'https://open.spotify.com/playlist/...'}
                    style={{ flex: 1, padding: '11px 0', background: 'transparent', border: 'none', outline: 'none', color: 'var(--text-base)', fontSize: 13.5 }}
                  />
                </div>
                <button
                  onClick={() => void handleParseManual('url')}
                  disabled={busy || !linkInput.trim()}
                  className="encore-btn encore-btn-white"
                  style={{ height: 42, padding: '0 18px', fontSize: 13.5 }}
                >
                  {busy ? <Loader2 size={16} /> : 'Connect'}
                </button>
              </div>
            </div>
          )}

          {connectMethod === 'file' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <input ref={fileRef} type="file" accept=".csv,.json,.txt,.m3u,.m3u8" onChange={handleFileUpload} style={{ display: 'none' }} />
              <button
                onClick={() => fileRef.current?.click()}
                disabled={busy}
                style={{
                  border: '1px dashed rgba(223,167,80,0.45)',
                  background: 'rgba(223,167,80,0.07)',
                  borderRadius: 14,
                  padding: '28px 18px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 8,
                  color: 'var(--text-base)',
                }}
              >
                <Upload size={24} color="#efc278" />
                <strong style={{ fontSize: 14.5 }}>{uploadedFilename || `Select ${selectedService.name} export (.csv, .json, .txt, .m3u)`}</strong>
                <span style={{ fontSize: 12, color: 'var(--text-subdued)' }}>Supports Exportify, TuneMyMusic, Soundiiz, Spotify YourLibrary.json &amp; Verve backups</span>
              </button>
            </div>
          )}

          {connectMethod === 'text' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label style={{ fontSize: 13, fontWeight: 600 }}>Enter your song list (`Artist - Song` per line)</label>
              <textarea
                rows={7}
                value={freeTextInput}
                onChange={(e) => setFreeTextInput(e.target.value)}
                placeholder={'The Beatles - Hey Jude\nAnirudh Ravichander - Nuvvunte Chaley\nArijit Singh - Gehra Hua'}
                style={{
                  width: '100%',
                  padding: 12,
                  borderRadius: 12,
                  background: 'rgba(255,255,255,0.06)',
                  border: '1px solid rgba(255,255,255,0.14)',
                  color: 'var(--text-base)',
                  fontSize: 13.5,
                  fontFamily: 'inherit',
                  resize: 'vertical',
                }}
              />
              <button
                onClick={() => void handleParseManual('text')}
                disabled={busy || !freeTextInput.trim()}
                className="encore-btn encore-btn-white"
                style={{ height: 42, fontSize: 14, alignSelf: 'flex-end', padding: '0 22px' }}
              >
                {busy ? <Loader2 size={16} /> : 'Convert song list'}
              </button>
            </div>
          )}
        </div>
      )}

      {modeTab === 'import' && step === 'select-items' && (
        <div className="glass-control-card" style={{ borderRadius: 20, padding: 28, maxWidth: 740, margin: '0 auto' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 18 }}>
            <div>
              <div className="shelf-eyebrow">STEP 3 • SELECT MUSIC TO MOVE</div>
              <h2 style={{ fontSize: 22, fontWeight: 800, margin: '4px 0 0' }}>
                {connectedProfile?.displayName ? `${connectedProfile.displayName}'s Library` : 'Select playlists & Liked Songs to transfer'}
              </h2>
            </div>
            <span style={{ fontSize: 12.5, color: '#efc278', fontWeight: 700 }}>{totalSelectedTracks} songs selected</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 340, overflowY: 'auto', marginBottom: 18 }}>
            {collections.map((col) => {
              const checked = Boolean(selectedColIds[col.id]);
              return (
                <label
                  key={col.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    padding: '10px 14px',
                    borderRadius: 12,
                    cursor: 'pointer',
                    background: checked ? 'rgba(223,167,80,0.11)' : 'rgba(255,255,255,0.04)',
                    border: checked ? '1px solid rgba(223,167,80,0.45)' : '1px solid rgba(255,255,255,0.08)',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => setSelectedColIds((prev) => ({ ...prev, [col.id]: e.target.checked }))}
                    style={{ width: 18, height: 18, accentColor: '#dfa750' }}
                  />
                  {col.imageUrl ? (
                    <img src={col.imageUrl} alt={col.name} style={{ width: 40, height: 40, borderRadius: 6, objectFit: 'cover' }} />
                  ) : (
                    <div style={{ width: 40, height: 40, borderRadius: 6, background: 'rgba(255,255,255,0.08)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      {col.kind === 'liked' ? <Heart size={18} color="#e35d6a" fill="#e35d6a" /> : <ListMusic size={18} color="#efc278" />}
                    </div>
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{col.name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-subdued)', textTransform: 'capitalize' }}>
                      {col.kind === 'liked' ? 'Liked Songs' : col.kind} • {col.trackCount} {col.trackCount === 1 ? 'track' : 'tracks'}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '12px 14px', borderRadius: 12, background: 'rgba(255,255,255,0.03)', marginBottom: 18 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13.5, cursor: 'pointer' }}>
              <input type="checkbox" checked={addToLikedSongs} onChange={(e) => setAddToLikedSongs(e.target.checked)} style={{ accentColor: '#dfa750' }} />
              <span>Save transferred tracks into <strong>Liked Songs</strong> (appears in Your Library)</span>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13.5, cursor: 'pointer' }}>
              <input type="checkbox" checked={savePlaylists} onChange={(e) => setSavePlaylists(e.target.checked)} style={{ accentColor: '#dfa750' }} />
              <span>Also create playable playlist page(s)</span>
            </label>
            {(sourceUrlUsed || activeProviderInfo?.connected) && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13.5, cursor: 'pointer' }}>
                <input type="checkbox" checked={keepSynced} onChange={(e) => setKeepSynced(e.target.checked)} style={{ accentColor: '#dfa750' }} />
                <span>Save connection under <strong>Active Syncs</strong> for ongoing updates</span>
              </label>
            )}
          </div>

          {connectError && (
            <div style={{ padding: '10px 12px', borderRadius: 10, background: 'rgba(227,93,106,0.14)', color: '#fda4af', fontSize: 13, marginBottom: 12 }}>
              {connectError}
            </div>
          )}

          <button
            onClick={handleTransferToVerve}
            disabled={busy || selectedCollections.length === 0}
            className="encore-btn encore-btn-green"
            style={{ height: 48, fontSize: 15, fontWeight: 800, width: '100%' }}
          >
            {busy ? (
              <>
                <Loader2 size={17} />
                <span>Matching &amp; Transferring songs to Verve...</span>
              </>
            ) : (
              <>
                <Sparkles size={17} />
                <span>Transfer to Verve ({totalSelectedTracks} songs)</span>
              </>
            )}
          </button>
        </div>
      )}

      {modeTab === 'import' && step === 'done' && transferResult && (
        <div className="glass-control-card" style={{ borderRadius: 22, padding: '36px 28px', textAlign: 'center', maxWidth: 600, margin: '0 auto' }}>
          <CheckCircle2 size={46} color="#efc278" style={{ margin: '0 auto 12px' }} />
          <h2 style={{ fontSize: 26, fontWeight: 900, margin: '0 0 8px' }}>Transfer Complete</h2>
          <p style={{ fontSize: 14.5, color: 'var(--text-subdued)', margin: '0 0 22px', lineHeight: 1.55 }}>
            Matched <strong>{transferResult.matchedCount}</strong> of <strong>{transferResult.requestedCount}</strong> unique tracks
            and added <strong>{transferResult.likedTrackIdsAdded.length}</strong> songs directly into Verve.
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button onClick={() => navigate('/collection/tracks')} className="encore-btn encore-btn-white" style={{ height: 42, padding: '0 22px', fontSize: 14 }}>
              Open Liked Songs
            </button>
            <button
              onClick={() => {
                setTransferResult(null);
                setStep('select-service');
              }}
              className="encore-btn encore-btn-tinted"
              style={{ height: 42, padding: '0 18px', fontSize: 13.5 }}
            >
              Import more music
            </button>
          </div>
        </div>
      )}

      {/* ================= MODE 2: TRANSFER FROM VERVE (OUTBOUND / EXPORT) ================= */}
      {modeTab === 'export' && (
        <div className="glass-control-card" style={{ borderRadius: 20, padding: 28, display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div>
            <div className="shelf-eyebrow">OUTBOUND TRANSFER &amp; EXPORT</div>
            <h2 style={{ fontSize: 22, fontWeight: 800, margin: '4px 0 6px' }}>Transfer from Verve to other apps</h2>
            <p style={{ fontSize: 13.5, color: 'var(--text-subdued)', margin: 0 }}>
              Push your Verve Liked Songs directly to connected Spotify or YouTube Music OAuth accounts, or export portable files compatible with TuneMyMusic, Soundiiz, JioSaavn, and Amazon Music.
            </p>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>Select source from Verve</label>
            <select
              value={exportSourceId}
              onChange={(e) => setExportSourceId(e.target.value)}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: 10,
                background: 'rgba(255,255,255,0.06)',
                border: '1px solid rgba(255,255,255,0.14)',
                color: 'var(--text-base)',
                fontSize: 14,
              }}
            >
              <option value="liked" style={{ background: '#151518' }}>
                Liked Songs ({likedTrackIds.length} tracks)
              </option>
              {playlists.map((pl) => (
                <option key={pl.id} value={pl.id} style={{ background: '#151518' }}>
                  {pl.name} ({pl.trackIds.length} tracks)
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
            {/* Connected App Push */}
            <div style={{ padding: 16, borderRadius: 14, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 14, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6 }}>
                <ArrowUpRight size={16} color="#efc278" />
                <span>Direct OAuth Push</span>
              </div>
              <select
                value={pushTarget}
                onChange={(e) => setPushTarget(e.target.value as 'spotify' | 'youtube_music')}
                style={{ padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)', color: 'var(--text-base)', fontSize: 13 }}
              >
                <option value="spotify" style={{ background: '#151518' }}>Spotify (Requires Spotify OAuth)</option>
                <option value="youtube_music" style={{ background: '#151518' }}>YouTube Music (Requires Google OAuth)</option>
              </select>
              <button onClick={handlePushToConnected} disabled={exportBusy || exportTracks.length === 0} className="encore-btn encore-btn-green" style={{ height: 38, fontSize: 13 }}>
                Transfer directly to {pushTarget === 'spotify' ? 'Spotify' : 'YouTube Music'}
              </button>
            </div>

            {/* Universal File & TuneMyMusic Export */}
            <div style={{ padding: 16, borderRadius: 14, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 14, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Download size={16} color="#efc278" />
                <span>Universal App Export ({exportTracks.length} tracks)</span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button onClick={() => void handleDownloadExport('csv')} disabled={exportBusy || exportTracks.length === 0} className="encore-btn encore-btn-white" style={{ height: 36, padding: '0 14px', fontSize: 12.5 }}>
                  CSV (TuneMyMusic)
                </button>
                <button onClick={() => void handleDownloadExport('json')} disabled={exportBusy || exportTracks.length === 0} className="encore-btn encore-btn-tinted" style={{ height: 36, padding: '0 14px', fontSize: 12.5 }}>
                  JSON Backup
                </button>
                <button onClick={handleCopyTracklist} disabled={exportTracks.length === 0} className="encore-btn encore-btn-tinted" style={{ height: 36, padding: '0 14px', fontSize: 12.5 }}>
                  <Clipboard size={13} />
                  <span>Copy Text</span>
                </button>
              </div>
            </div>
          </div>

          {/* Parallel Two-Way Cross-Platform Transfer */}
          <div style={{ padding: 16, borderRadius: 14, background: 'var(--verve-accent-soft, rgba(223,167,80,0.1))', border: '1px solid var(--verve-accent-border, rgba(223,167,80,0.35))', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ flex: '1 1 280px' }}>
              <div style={{ fontSize: 14, fontWeight: 800, color: '#efc278' }}>Parallel Two-Way Sync (Import + Export at the Same Time)</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-subdued)', marginTop: 2 }}>
                Syncs all saved external playlists into Verve simultaneously while transferring selected Verve playlists/Liked Songs out.
              </div>
              {parallelSummary && (
                <div style={{ fontSize: 12, color: '#efc278', marginTop: 6, fontWeight: 600 }}>{parallelSummary}</div>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                onClick={() => void handleRunParallelTransfer('oauth')}
                disabled={parallelBusy || exportTracks.length === 0}
                className="encore-btn encore-btn-white"
                style={{ height: 36, padding: '0 14px', fontSize: 12.5 }}
              >
                {parallelBusy ? <Loader2 size={14} /> : <RefreshCw size={14} />}
                <span>Parallel Sync &amp; Push</span>
              </button>
              <button
                onClick={() => void handleRunParallelTransfer('csv')}
                disabled={parallelBusy || exportTracks.length === 0}
                className="encore-btn encore-btn-tinted"
                style={{ height: 36, padding: '0 14px', fontSize: 12.5 }}
              >
                Parallel Sync + CSV
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODE 3: ACTIVE TWO-WAY / LINKED SYNCS ================= */}
      {modeTab === 'syncs' && (
        <div className="glass-control-card" style={{ borderRadius: 20, padding: 28 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
            <div>
              <div className="shelf-eyebrow">CONTINUOUS SYNC CONNECTIONS</div>
              <h2 style={{ fontSize: 22, fontWeight: 800, margin: '4px 0 0' }}>Saved External Library Links</h2>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {syncs.length > 0 && (
                <button
                  onClick={() => void handleRunAllSyncs()}
                  disabled={syncBusy}
                  className="encore-btn encore-btn-green"
                  style={{ height: 36, padding: '0 16px', fontSize: 13 }}
                >
                  <RefreshCw size={14} />
                  <span>{syncBusy ? 'Syncing all...' : 'Sync all in parallel'}</span>
                </button>
              )}
              <button onClick={() => { setModeTab('import'); setStep('select-service'); }} className="encore-btn encore-btn-white" style={{ height: 36, padding: '0 16px', fontSize: 13 }}>
                Add new sync source
              </button>
            </div>
          </div>

          {syncs.length === 0 ? (
            <div style={{ padding: '32px 16px', textAlign: 'center', color: 'var(--text-subdued)', fontSize: 14 }}>
              No linked sync sources saved yet. Import from any Spotify, YouTube Music, or JioSaavn playlist URL with &ldquo;Save for ongoing Sync&rdquo; checked.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {syncs.map((s) => (
                <div
                  key={s.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: '12px 14px',
                    borderRadius: 12,
                    background: 'rgba(255,255,255,0.04)',
                    border: '1px solid rgba(255,255,255,0.08)',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.sourceLabel}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-subdued)' }}>
                      {s.provider} • {s.lastTrackCount} tracks synced • {new Date(s.lastSyncedAt * 1000).toLocaleDateString()}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button onClick={() => void handleRunSavedSync(s.id)} disabled={syncBusy} className="encore-btn encore-btn-tinted" style={{ height: 34, padding: '0 12px', fontSize: 12.5 }}>
                      <RefreshCw size={13} />
                      <span>Sync now</span>
                    </button>
                    <button
                      onClick={async () => {
                        await fetch(apiUrl(`/api/import/syncs/${s.id}`), { method: 'DELETE', headers: authHeaders() });
                        void refreshProvidersAndSyncs();
                      }}
                      className="encore-icon-btn"
                      title="Remove sync source"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
