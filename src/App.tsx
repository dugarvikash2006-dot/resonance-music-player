import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Command, Disc3, Search } from 'lucide-react';
import { AudioEngine, type PlayerSnapshot } from './audio/audioEngine';
import { loadEqState } from './audio/eqStorage';
import { BackupPanel } from './components/BackupPanel';
import { CommandPalette, type PaletteCommand } from './components/CommandPalette';
import { DspControls } from './components/DspControls';
import { InsightsPanel } from './components/InsightsPanel';
import { LibraryPanel } from './components/LibraryPanel';
import { LyricsPanel } from './components/LyricsPanel';
import { MixesPanel } from './components/MixesPanel';
import { PlayerBar, type ShuffleMode } from './components/PlayerBar';
import { PlaylistsPanel } from './components/PlaylistsPanel';
import {
  db,
  type ListeningLogRecord,
  type PlaylistRecord,
  type TasteWeightRecord,
  type TrackRecord,
} from './db/db';
import { bootstrapTasteWeightsIfEmpty, updateTasteFromLog } from './engine/tasteEngine';
import {
  buildSmartShuffleQueue,
  buildVibeRadioQueue,
  type CuratedMix,
} from './engine/tasteMath';
import { getTimeBucket } from './utils/analytics';
import { enrichTrack, trackNeedsEnrichment } from './utils/enrichment';
import { removeTracksFromAllPlaylists } from './utils/playlists';
import { fisherYatesShuffle } from './utils/shuffle';
import { recordListeningLog } from './utils/telemetry';
import {
  applyAccentRgb,
  DEFAULT_ACCENT_RGB,
  extractAccentRgbFromBlob,
} from './utils/theme';

type AppTab = 'library' | 'playlists' | 'mixes' | 'lyrics' | 'insights' | 'dsp' | 'backup';

type SpecialQueue =
  | { kind: 'mix'; mixId: string; trackIds: string[] }
  | { kind: 'radio'; seedId: string; trackIds: string[] }
  | null;

function createInitialSnapshot(): PlayerSnapshot {
  const savedEq = loadEqState();
  return {
    currentTrack: null,
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    volume: 0.85,
    audioMode: 'normal',
    crossfadeSeconds: 3,
    eqPreset: savedEq.presetId,
    eqPreampDb: savedEq.preampDb,
    eqGains: savedEq.gains,
    eqBypassed: savedEq.bypassed,
    reverbWet: 0,
    sleepRemainingSeconds: null,
  };
}

export function App() {
  const [tracks, setTracks] = useState<TrackRecord[]>([]);
  const [playlists, setPlaylists] = useState<PlaylistRecord[]>([]);
  const [listeningLogs, setListeningLogs] = useState<ListeningLogRecord[]>([]);
  const [tasteWeights, setTasteWeights] = useState<TasteWeightRecord[]>([]);
  const [cachedLyricsIds, setCachedLyricsIds] = useState<Set<string>>(new Set());
  const [lyricsRevision, setLyricsRevision] = useState(0);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [isEnriching, setIsEnriching] = useState(false);
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
  const [specialQueue, setSpecialQueue] = useState<SpecialQueue>(null);
  const [shuffleMode, setShuffleMode] = useState<ShuffleMode>('off');
  const [shuffledIds, setShuffledIds] = useState<string[]>([]);
  const [snapshot, setSnapshot] = useState<PlayerSnapshot>(createInitialSnapshot);
  const [activeTab, setActiveTab] = useState<AppTab>('library');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [accentRgb, setAccentRgb] = useState<string>(DEFAULT_ACCENT_RGB);

  const engineRef = useRef<AudioEngine | null>(null);
  const tracksRef = useRef<TrackRecord[]>([]);
  const tasteWeightsRef = useRef<TasteWeightRecord[]>([]);
  const baseQueueRef = useRef<TrackRecord[]>([]);
  const orderedQueueRef = useRef<TrackRecord[]>([]);
  const pendingTracksRef = useRef<TrackRecord[]>([]);
  const enrichmentRunningRef = useRef(false);
  const lastCompletedTrackIdRef = useRef<string | null>(null);
  const manualReplayTrackIdRef = useRef<string | null>(null);

  const refreshData = useCallback(async () => {
    const [allTracks, allPlaylists, allLogs, allWeights, allLyrics] = await Promise.all([
      db.tracks.orderBy('addedAt').toArray(),
      db.playlists.orderBy('createdAt').toArray(),
      db.listeningLogs.orderBy('timestamp').toArray(),
      db.tasteWeights.toArray(),
      db.lyricsCache.toArray(),
    ]);

    let resolvedWeights = allWeights;
    if (allWeights.length === 0 && allLogs.length > 0 && allTracks.length > 0) {
      const bootstrapped = await bootstrapTasteWeightsIfEmpty(allTracks, allLogs);
      if (bootstrapped) {
        resolvedWeights = bootstrapped;
      }
    }

    setTracks(allTracks);
    setPlaylists(allPlaylists);
    setListeningLogs(allLogs);
    setTasteWeights(resolvedWeights);
    setCachedLyricsIds(
      new Set(
        allLyrics
          .filter((l) => Boolean(l.syncedLyrics || l.plainLyrics))
          .map((l) => l.trackId),
      ),
    );
  }, []);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const pendingTracks = useMemo(
    () => tracks.filter((t) => trackNeedsEnrichment(t, cachedLyricsIds)),
    [tracks, cachedLyricsIds],
  );
  pendingTracksRef.current = pendingTracks;
  const hasPendingEnrichment = pendingTracks.length > 0;

  const runEnrichmentQueue = useCallback(async (signal?: AbortSignal, forceAll = false) => {
    if (enrichmentRunningRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    enrichmentRunningRef.current = true;
    setIsEnriching(true);
    const attemptedIds = new Set<string>();

    try {
      while (!signal?.aborted) {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) break;

        const pool = forceAll ? tracksRef.current : pendingTracksRef.current;
        const nextTrack = pool.find((t) => !attemptedIds.has(t.id));
        if (!nextTrack) break;
        attemptedIds.add(nextTrack.id);

        const res = await enrichTrack(nextTrack, { forceRetry: forceAll, signal });
        if (res.status === 'offline') break;

        if (res.metadataChanged) {
          engineRef.current?.updateCurrentTrackMetadata(res.updatedTrack);
        }

        setTracks((prev) =>
          prev.map((item) => (item.id === res.updatedTrack.id ? res.updatedTrack : item)),
        );
        if (res.lyricsUpdated) {
          setLyricsRevision((n) => n + 1);
          setCachedLyricsIds((prev) => {
            const next = new Set(prev);
            next.add(res.updatedTrack.id);
            return next;
          });
        }
        if (res.metadataChanged) {
          const logs = await db.listeningLogs.orderBy('timestamp').toArray();
          setListeningLogs(logs);
        }

        await new Promise<void>((resolve) => {
          window.setTimeout(resolve, 350);
        });
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        // Leave remaining tracks pending for next online cycle
      }
    } finally {
      enrichmentRunningRef.current = false;
      if (!signal?.aborted) {
        setIsEnriching(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!isOnline || !hasPendingEnrichment) return;
    const controller = new AbortController();
    void runEnrichmentQueue(controller.signal);
    return () => {
      controller.abort();
    };
  }, [isOnline, hasPendingEnrichment, runEnrichmentQueue]);

  const baseQueueTracks = useMemo(() => {
    const map = new Map(tracks.map((t) => [t.id, t]));
    if (specialQueue) {
      const resolved = specialQueue.trackIds
        .map((id) => map.get(id))
        .filter((t): t is TrackRecord => t !== undefined);
      if (resolved.length > 0) return resolved;
    }
    if (!activePlaylistId) return tracks;
    const playlist = playlists.find((p) => p.id === activePlaylistId);
    if (!playlist) return tracks;
    return playlist.trackIds
      .map((id) => map.get(id))
      .filter((t): t is TrackRecord => t !== undefined);
  }, [tracks, playlists, activePlaylistId, specialQueue]);

  const orderedQueue = useMemo(() => {
    if (shuffleMode === 'off') return baseQueueTracks;
    const map = new Map(baseQueueTracks.map((t) => [t.id, t]));
    const inOrder = shuffledIds
      .map((id) => map.get(id))
      .filter((t): t is TrackRecord => t !== undefined);
    const seen = new Set(inOrder.map((t) => t.id));
    const missing = baseQueueTracks.filter((t) => !seen.has(t.id));
    return [...inOrder, ...missing];
  }, [baseQueueTracks, shuffleMode, shuffledIds]);

  tracksRef.current = tracks;
  tasteWeightsRef.current = tasteWeights;
  baseQueueRef.current = baseQueueTracks;
  orderedQueueRef.current = orderedQueue;

  const getAdjacentTrack = useCallback((offset: 1 | -1): TrackRecord | null => {
    const list = orderedQueueRef.current;
    if (list.length === 0) return null;
    const currentId = engineRef.current?.getSnapshot().currentTrack?.id;
    const idx = currentId ? list.findIndex((t) => t.id === currentId) : -1;
    if (idx === -1) return list[0];
    return list[(idx + offset + list.length) % list.length];
  }, []);

  useEffect(() => {
    const engine = new AudioEngine({
      onStateChange: setSnapshot,
      onRequestNextTrack: () => getAdjacentTrack(1),
      onRequestPrevTrack: () => getAdjacentTrack(-1),
      onTrackDurationResolved: (trackId, duration) => {
        setTracks((prev) =>
          prev.map((t) => (t.id === trackId ? { ...t, duration } : t)),
        );
      },
      onSessionComplete: (logInput) => {
        const isManualReplay = manualReplayTrackIdRef.current === logInput.trackId;
        if (isManualReplay) {
          manualReplayTrackIdRef.current = null;
        }
        lastCompletedTrackIdRef.current = logInput.trackId;

        void recordListeningLog(logInput).then(async (saved) => {
          setListeningLogs((prev) => [...prev, saved]);
          const track = tracksRef.current.find((t) => t.id === saved.trackId);
          if (track) {
            const updatedWeights = await updateTasteFromLog(track, saved, {
              isManualReplay,
            });
            setTasteWeights((prev) => {
              const merged = new Map(prev.map((w) => [w.id, w]));
              for (const w of updatedWeights) merged.set(w.id, w);
              return Array.from(merged.values());
            });
          }
        });
      },
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [getAdjacentTrack]);

  // Dynamic album-art accent theming
  useEffect(() => {
    let cancelled = false;
    const coverBlob = snapshot.currentTrack?.coverBlob;

    if (!coverBlob) {
      applyAccentRgb(null);
      setAccentRgb(DEFAULT_ACCENT_RGB);
      return;
    }

    extractAccentRgbFromBlob(coverBlob).then((rgb) => {
      if (cancelled) return;
      const resolved = rgb ?? DEFAULT_ACCENT_RGB;
      applyAccentRgb(resolved);
      setAccentRgb(resolved);
    });

    return () => {
      cancelled = true;
    };
  }, [snapshot.currentTrack?.id, snapshot.currentTrack?.coverBlob]);

  // Global keyboard shortcuts (Cmd/Ctrl+K Palette + Space Play/Pause)
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }

      if (
        !paletteOpen &&
        event.code === 'Space' &&
        !(event.target instanceof HTMLInputElement) &&
        !(event.target instanceof HTMLTextAreaElement) &&
        !(event.target instanceof HTMLSelectElement) &&
        !(event.target instanceof HTMLButtonElement)
      ) {
        event.preventDefault();
        void engineRef.current?.togglePlayPause();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [paletteOpen]);

  const computeShuffledIds = useCallback(
    (mode: ShuffleMode, list: readonly TrackRecord[], anchorId?: string): string[] => {
      if (mode === 'off') return [];
      if (mode === 'smart') {
        const audioMode = engineRef.current?.getSnapshot().audioMode ?? 'normal';
        return buildSmartShuffleQueue(
          list,
          tasteWeightsRef.current,
          { audioMode, timeBucket: getTimeBucket() },
          anchorId,
        ).map((t) => t.id);
      }
      return fisherYatesShuffle(
        list,
        anchorId ? (t) => t.id === anchorId : undefined,
      ).map((t) => t.id);
    },
    [],
  );

  const handleCycleShuffle = useCallback(() => {
    setShuffleMode((prev) => {
      const next: ShuffleMode =
        prev === 'off' ? 'shuffle' : prev === 'shuffle' ? 'smart' : 'off';
      const currentId = engineRef.current?.getSnapshot().currentTrack?.id;
      setShuffledIds(computeShuffledIds(next, baseQueueRef.current, currentId));
      return next;
    });
  }, [computeShuffledIds]);

  async function playWithReplayTracking(track: TrackRecord) {
    const activeId = engineRef.current?.getSnapshot().currentTrack?.id;
    manualReplayTrackIdRef.current =
      activeId === track.id || lastCompletedTrackIdRef.current === track.id
        ? track.id
        : null;
    await engineRef.current?.playTrack(track);
  }

  async function handleSelectLibraryTrack(track: TrackRecord) {
    setActivePlaylistId(null);
    setSpecialQueue(null);
    if (shuffleMode !== 'off') {
      setShuffledIds(computeShuffledIds(shuffleMode, tracks, track.id));
    }
    await playWithReplayTracking(track);
  }

  async function handlePlayPlaylist(
    playlist: PlaylistRecord,
    shuffle: boolean,
    startTrackId?: string,
  ) {
    const map = new Map(tracks.map((t) => [t.id, t]));
    const playlistTracks = playlist.trackIds
      .map((id) => map.get(id))
      .filter((t): t is TrackRecord => t !== undefined);

    if (playlistTracks.length === 0) return;

    setSpecialQueue(null);
    setActivePlaylistId(playlist.id);
    const nextMode: ShuffleMode = shuffle ? 'shuffle' : 'off';
    setShuffleMode(nextMode);

    let firstTrack: TrackRecord;
    if (shuffle) {
      const ids = computeShuffledIds('shuffle', playlistTracks, startTrackId);
      setShuffledIds(ids);
      firstTrack = playlistTracks.find((t) => t.id === ids[0]) ?? playlistTracks[0];
    } else {
      setShuffledIds([]);
      firstTrack =
        (startTrackId ? playlistTracks.find((t) => t.id === startTrackId) : undefined) ??
        playlistTracks[0];
    }

    await playWithReplayTracking(firstTrack);
  }

  async function handlePlayMix(mix: CuratedMix, startTrackId?: string) {
    if (mix.tracks.length === 0) return;
    setActivePlaylistId(null);
    setSpecialQueue({
      kind: 'mix',
      mixId: mix.id,
      trackIds: mix.tracks.map((t) => t.id),
    });
    setShuffleMode('off');
    setShuffledIds([]);
    const first =
      (startTrackId ? mix.tracks.find((t) => t.id === startTrackId) : undefined) ??
      mix.tracks[0];
    await playWithReplayTracking(first);
  }

  async function handleStartVibeRadio(seedTrack: TrackRecord) {
    const audioMode = engineRef.current?.getSnapshot().audioMode ?? 'normal';
    const radioTracks = buildVibeRadioQueue(
      seedTrack,
      tracks,
      listeningLogs,
      tasteWeights,
      { audioMode, timeBucket: getTimeBucket() },
    );
    setActivePlaylistId(null);
    setSpecialQueue({
      kind: 'radio',
      seedId: seedTrack.id,
      trackIds: radioTracks.map((t) => t.id),
    });
    setShuffleMode('off');
    setShuffledIds([]);
    await playWithReplayTracking(radioTracks[0]);
  }

  async function handleDeleteTracks(trackIds: string[]) {
    if (trackIds.length === 0) return;
    const activeId = engineRef.current?.getSnapshot().currentTrack?.id;
    if (activeId && trackIds.includes(activeId)) {
      engineRef.current?.stop();
    }
    if (specialQueue?.kind === 'radio' && trackIds.includes(specialQueue.seedId)) {
      setSpecialQueue(null);
    }
    await removeTracksFromAllPlaylists(trackIds);
    await db.tracks.bulkDelete(trackIds);
    await db.lyricsCache.bulkDelete(trackIds);
    await refreshData();
  }

  async function handleDeleteTrack(trackId: string) {
    await handleDeleteTracks([trackId]);
  }

  function handleNext() {
    const next = getAdjacentTrack(1);
    if (next) void engineRef.current?.playTrack(next);
  }

  function handlePrev() {
    const prev = getAdjacentTrack(-1);
    if (prev) void engineRef.current?.playTrack(prev);
  }

  const paletteActions = useMemo<Omit<PaletteCommand, 'group'>[]>(
    () => [
      {
        id: 'action-toggle-play',
        label: snapshot.isPlaying ? 'Pause Playback' : 'Resume Playback',
        subtitle: snapshot.currentTrack?.title,
        run: () => void engineRef.current?.togglePlayPause(),
      },
      {
        id: 'action-next',
        label: 'Next Track',
        run: handleNext,
      },
      {
        id: 'action-prev',
        label: 'Previous Track',
        run: handlePrev,
      },
      {
        id: 'action-shuffle',
        label:
          shuffleMode === 'off'
            ? 'Enable Fisher-Yates Shuffle'
            : shuffleMode === 'shuffle'
              ? 'Switch to Smart Shuffle (85/15)'
              : 'Turn Shuffle Off',
        run: handleCycleShuffle,
      },
      {
        id: 'action-vibe-radio',
        label: 'Start 1-Song Vibe Radio',
        subtitle: snapshot.currentTrack?.title ?? tracks[0]?.title,
        run: () => {
          const seed = snapshot.currentTrack ?? tracks[0];
          if (seed) void handleStartVibeRadio(seed);
        },
      },
      {
        id: 'action-slowed',
        label:
          snapshot.audioMode === 'slowed_reverb'
            ? 'Switch to Normal Audio Mode'
            : 'Enable Slowed + Reverb Mode',
        run: () =>
          engineRef.current?.setAudioMode(
            snapshot.audioMode === 'slowed_reverb' ? 'normal' : 'slowed_reverb',
          ),
      },
      {
        id: 'action-tab-library',
        label: 'Go to Library',
        run: () => setActiveTab('library'),
      },
      {
        id: 'action-tab-playlists',
        label: 'Go to Playlists',
        run: () => setActiveTab('playlists'),
      },
      {
        id: 'action-tab-mixes',
        label: 'Go to Mixes & Vibe Radio',
        run: () => setActiveTab('mixes'),
      },
      {
        id: 'action-tab-lyrics',
        label: 'Go to Synced Lyrics',
        run: () => setActiveTab('lyrics'),
      },
      {
        id: 'action-tab-insights',
        label: 'Go to Insights & Wrapped',
        run: () => setActiveTab('insights'),
      },
      {
        id: 'action-tab-dsp',
        label: 'Go to DSP & EQ',
        run: () => setActiveTab('dsp'),
      },
      {
        id: 'action-tab-backup',
        label: 'Go to JSON Backup & Restore',
        run: () => setActiveTab('backup'),
      },
      {
        id: 'action-sleep-15',
        label: 'Set Sleep Timer · 15m',
        run: () => engineRef.current?.setSleepTimer(15),
      },
      {
        id: 'action-sleep-off',
        label: 'Cancel Sleep Timer',
        run: () => engineRef.current?.setSleepTimer(null),
      },
    ],
    [
      snapshot.isPlaying,
      snapshot.currentTrack,
      snapshot.audioMode,
      shuffleMode,
      tracks,
      listeningLogs,
      tasteWeights,
    ],
  );

  const tabs: Array<{ id: AppTab; label: string }> = [
    { id: 'library', label: 'Library' },
    { id: 'playlists', label: 'Playlists' },
    { id: 'mixes', label: 'Mixes' },
    { id: 'lyrics', label: 'Lyrics' },
    { id: 'insights', label: 'Insights' },
    { id: 'dsp', label: 'DSP & EQ' },
    { id: 'backup', label: 'Backup' },
  ];

  return (
    <div
      className="flex min-h-screen flex-col bg-zinc-950 text-zinc-100"
      style={{
        backgroundImage: `radial-gradient(ellipse 75% 40% at 50% 0%, rgb(${accentRgb} / 0.08), transparent 70%)`,
      }}
    >
      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-6 py-10">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
          <div className="flex items-center gap-3">
            <div
              className="flex h-9 w-9 items-center justify-center rounded-lg border bg-zinc-900 transition-colors duration-500"
              style={{ borderColor: `rgb(${accentRgb} / 0.35)` }}
            >
              <Disc3 className="h-4 w-4" style={{ color: `rgb(${accentRgb})` }} />
            </div>
            <div>
              <h1 className="text-base font-medium tracking-tight text-zinc-100">
                Resonance
              </h1>
              <p className="text-xs text-zinc-500">
                Offline-first adaptive music player
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open command palette"
              className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/60 px-2.5 py-1.5 text-xs text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Search</span>
              <kbd className="inline-flex items-center gap-0.5 rounded border border-zinc-800 bg-zinc-950 px-1 py-0.5 font-mono text-[10px] text-zinc-500">
                <Command className="h-2.5 w-2.5" />K
              </kbd>
            </button>

            <nav
              aria-label="Primary sections"
              className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900/60 p-1 text-xs"
            >
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-md px-2.5 py-1.5 transition-colors ${
                    activeTab === tab.id
                      ? 'bg-zinc-800 font-medium text-zinc-100'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </nav>
          </div>
        </header>

        <main className="flex-1">
          {activeTab === 'library' && (
            <LibraryPanel
              tracks={tracks}
              currentTrackId={snapshot.currentTrack?.id ?? null}
              isPlaying={snapshot.isPlaying}
              isOnline={isOnline}
              isEnriching={isEnriching}
              pendingCount={pendingTracks.length}
              onRetryEnrichment={() =>
                void runEnrichmentQueue(undefined, pendingTracks.length === 0)
              }
              onSelectTrack={handleSelectLibraryTrack}
              onStartVibeRadio={(track) => void handleStartVibeRadio(track)}
              onDeleteTrack={handleDeleteTrack}
              onLibraryChanged={refreshData}
            />
          )}

          {activeTab === 'playlists' && (
            <PlaylistsPanel
              playlists={playlists}
              tracks={tracks}
              activePlaylistId={activePlaylistId}
              currentTrackId={snapshot.currentTrack?.id ?? null}
              onPlaylistsChanged={refreshData}
              onPlayPlaylist={(playlist, shuffle, startId) =>
                void handlePlayPlaylist(playlist, shuffle, startId)
              }
            />
          )}

          {activeTab === 'mixes' && (
            <MixesPanel
              tracks={tracks}
              logs={listeningLogs}
              weights={tasteWeights}
              currentTrack={snapshot.currentTrack}
              audioMode={snapshot.audioMode}
              activeMixId={specialQueue?.kind === 'mix' ? specialQueue.mixId : null}
              activeRadioSeedId={specialQueue?.kind === 'radio' ? specialQueue.seedId : null}
              onPlayMix={(mix, startId) => void handlePlayMix(mix, startId)}
              onStartVibeRadio={(seed) => void handleStartVibeRadio(seed)}
              onClearSpecialQueue={() => setSpecialQueue(null)}
            />
          )}

          {activeTab === 'lyrics' && (
            <LyricsPanel
              track={snapshot.currentTrack}
              currentTime={snapshot.currentTime}
              lyricsRevision={lyricsRevision}
              onSeek={(seconds) => engineRef.current?.seek(seconds)}
              onRefreshMetadataAndLyrics={async (target) => {
                const res = await enrichTrack(target, { forceRetry: true });
                if (res.metadataChanged) {
                  engineRef.current?.updateCurrentTrackMetadata(res.updatedTrack);
                }
                await refreshData();
                return res.updatedTrack;
              }}
            />
          )}

          {activeTab === 'insights' && (
            <InsightsPanel
              tracks={tracks}
              logs={listeningLogs}
              accentRgb={accentRgb}
              onDeleteTracks={handleDeleteTracks}
            />
          )}

          {activeTab === 'dsp' && (
            <DspControls
              audioMode={snapshot.audioMode}
              crossfadeSeconds={snapshot.crossfadeSeconds}
              eqPreset={snapshot.eqPreset}
              eqPreampDb={snapshot.eqPreampDb}
              eqGains={snapshot.eqGains}
              eqBypassed={snapshot.eqBypassed}
              reverbWet={snapshot.reverbWet}
              sleepRemainingSeconds={snapshot.sleepRemainingSeconds}
              onSetAudioMode={(mode) => engineRef.current?.setAudioMode(mode)}
              onSetCrossfade={(sec) => engineRef.current?.setCrossfadeSeconds(sec)}
              onSelectEqPreset={(id) => engineRef.current?.selectEqPreset(id)}
              onSetEqPreamp={(db) => engineRef.current?.setEqPreamp(db)}
              onSetEqBand={(idx, gain) => engineRef.current?.setEqBand(idx, gain)}
              onToggleEqBypass={() => engineRef.current?.setEqBypass(!snapshot.eqBypassed)}
              onResetEq={() => engineRef.current?.resetEq()}
              onSetReverbWet={(wet) => engineRef.current?.setReverbWet(wet)}
              onSetSleepTimer={(mins) => engineRef.current?.setSleepTimer(mins)}
            />
          )}

          {activeTab === 'backup' && <BackupPanel onDatabaseChanged={refreshData} />}
        </main>
      </div>

      <PlayerBar
        snapshot={snapshot}
        analyser={engineRef.current?.getAnalyserNode() ?? null}
        accentRgb={accentRgb}
        shuffleMode={shuffleMode}
        onCycleShuffle={handleCycleShuffle}
        onTogglePlay={() => void engineRef.current?.togglePlayPause()}
        onPrev={handlePrev}
        onNext={handleNext}
        onSeek={(seconds) => engineRef.current?.seek(seconds)}
        onVolumeChange={(volume) => engineRef.current?.setVolume(volume)}
      />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        tracks={tracks}
        playlists={playlists}
        actions={paletteActions}
        onPlayTrack={(track) => void handleSelectLibraryTrack(track)}
        onPlayPlaylist={(playlist) => void handlePlayPlaylist(playlist, false)}
      />
    </div>
  );
}

export default App;
