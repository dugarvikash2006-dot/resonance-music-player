import { useCallback, useEffect, useRef, useState } from 'react';
import { Disc3 } from 'lucide-react';
import { AudioEngine, type PlayerSnapshot } from './audio/audioEngine';
import { DEFAULT_EQ_GAINS } from './audio/dspMath';
import { BackupPanel } from './components/BackupPanel';
import { DspControls } from './components/DspControls';
import { LibraryPanel } from './components/LibraryPanel';
import { PlayerBar } from './components/PlayerBar';
import { db, type TrackRecord } from './db/db';

const INITIAL_SNAPSHOT: PlayerSnapshot = {
  currentTrack: null,
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  volume: 0.85,
  audioMode: 'normal',
  crossfadeSeconds: 3,
  eqGains: [...DEFAULT_EQ_GAINS],
  reverbWet: 0,
  sleepRemainingSeconds: null,
};

export function App() {
  const [tracks, setTracks] = useState<TrackRecord[]>([]);
  const [snapshot, setSnapshot] = useState<PlayerSnapshot>(INITIAL_SNAPSHOT);
  const [activeTab, setActiveTab] = useState<'library' | 'dsp' | 'backup'>('library');

  const tracksRef = useRef<TrackRecord[]>([]);
  tracksRef.current = tracks;

  const engineRef = useRef<AudioEngine | null>(null);

  const refreshTracks = useCallback(async () => {
    const all = await db.tracks.orderBy('addedAt').toArray();
    setTracks(all);
  }, []);

  useEffect(() => {
    void refreshTracks();
  }, [refreshTracks]);

  const getAdjacentTrack = useCallback((offset: 1 | -1): TrackRecord | null => {
    const list = tracksRef.current;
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
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [getAdjacentTrack]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (
        event.code === 'Space' &&
        !(event.target instanceof HTMLInputElement) &&
        !(event.target instanceof HTMLTextAreaElement) &&
        !(event.target instanceof HTMLButtonElement)
      ) {
        event.preventDefault();
        void engineRef.current?.togglePlayPause();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  async function handleSelectTrack(track: TrackRecord) {
    await engineRef.current?.playTrack(track);
  }

  async function handleDeleteTrack(trackId: string) {
    if (snapshot.currentTrack?.id === trackId) {
      engineRef.current?.stop();
    }
    await db.tracks.delete(trackId);
    await refreshTracks();
  }

  function handleNext() {
    const next = getAdjacentTrack(1);
    if (next) void engineRef.current?.playTrack(next);
  }

  function handlePrev() {
    const prev = getAdjacentTrack(-1);
    if (prev) void engineRef.current?.playTrack(prev);
  }

  const tabs = [
    { id: 'library', label: 'Library' },
    { id: 'dsp', label: 'DSP & EQ' },
    { id: 'backup', label: 'Backup' },
  ] as const;

  return (
    <div className="flex min-h-screen flex-col bg-zinc-950 text-zinc-100">
      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-6 py-10">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900">
              <Disc3 className="h-4 w-4 text-zinc-300" />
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

          <nav aria-label="Primary sections" className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900/60 p-1 text-xs">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-md px-3 py-1.5 transition-colors ${
                  activeTab === tab.id
                    ? 'bg-zinc-800 text-zinc-100 font-medium'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </header>

        <main className="flex-1">
          {activeTab === 'library' && (
            <LibraryPanel
              tracks={tracks}
              currentTrackId={snapshot.currentTrack?.id ?? null}
              isPlaying={snapshot.isPlaying}
              onSelectTrack={handleSelectTrack}
              onDeleteTrack={handleDeleteTrack}
              onLibraryChanged={refreshTracks}
            />
          )}

          {activeTab === 'dsp' && (
            <DspControls
              audioMode={snapshot.audioMode}
              crossfadeSeconds={snapshot.crossfadeSeconds}
              eqGains={snapshot.eqGains}
              reverbWet={snapshot.reverbWet}
              sleepRemainingSeconds={snapshot.sleepRemainingSeconds}
              onSetAudioMode={(mode) => engineRef.current?.setAudioMode(mode)}
              onSetCrossfade={(sec) => engineRef.current?.setCrossfadeSeconds(sec)}
              onSetEqBand={(idx, gain) => engineRef.current?.setEqBand(idx, gain)}
              onResetEq={() => engineRef.current?.resetEq()}
              onSetReverbWet={(wet) => engineRef.current?.setReverbWet(wet)}
              onSetSleepTimer={(mins) => engineRef.current?.setSleepTimer(mins)}
            />
          )}

          {activeTab === 'backup' && (
            <BackupPanel onDatabaseChanged={refreshTracks} />
          )}
        </main>
      </div>

      <PlayerBar
        snapshot={snapshot}
        onTogglePlay={() => void engineRef.current?.togglePlayPause()}
        onPrev={handlePrev}
        onNext={handleNext}
        onSeek={(seconds) => engineRef.current?.seek(seconds)}
        onVolumeChange={(volume) => engineRef.current?.setVolume(volume)}
      />
    </div>
  );
}

export default App;
