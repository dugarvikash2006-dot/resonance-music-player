import { useCallback, useEffect, useState } from 'react';
import { Database, Disc3 } from 'lucide-react';
import { BackupPanel } from './components/BackupPanel';
import { db } from './db/db';

interface StoreCounts {
  tracks: number;
  playlists: number;
  listeningLogs: number;
  tasteWeights: number;
  lyricsCache: number;
}

const INITIAL_COUNTS: StoreCounts = {
  tracks: 0,
  playlists: 0,
  listeningLogs: 0,
  tasteWeights: 0,
  lyricsCache: 0,
};

export function App() {
  const [counts, setCounts] = useState<StoreCounts>(INITIAL_COUNTS);
  const [dbReady, setDbReady] = useState(false);

  const refreshCounts = useCallback(async () => {
    const [tracks, playlists, listeningLogs, tasteWeights, lyricsCache] = await Promise.all([
      db.tracks.count(),
      db.playlists.count(),
      db.listeningLogs.count(),
      db.tasteWeights.count(),
      db.lyricsCache.count(),
    ]);
    setCounts({ tracks, playlists, listeningLogs, tasteWeights, lyricsCache });
    setDbReady(true);
  }, []);

  useEffect(() => {
    void refreshCounts();
  }, [refreshCounts]);

  const stores: Array<{ label: string; key: keyof StoreCounts }> = [
    { label: 'tracks', key: 'tracks' },
    { label: 'playlists', key: 'playlists' },
    { label: 'listeningLogs', key: 'listeningLogs' },
    { label: 'tasteWeights', key: 'tasteWeights' },
    { label: 'lyricsCache', key: 'lyricsCache' },
  ];

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto flex max-w-3xl flex-col gap-8 px-6 py-14">
        <header className="flex items-center justify-between border-b border-zinc-800/80 pb-6">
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
          <span className="rounded-full border border-zinc-800 bg-zinc-900/70 px-3 py-1 text-[11px] font-medium text-zinc-400">
            Phase 1 · Storage Ready
          </span>
        </header>

        <section className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-6">
          <div className="flex items-center justify-between border-b border-zinc-800/70 pb-4">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-zinc-400" />
              <h2 className="text-sm font-medium tracking-wide text-zinc-100">
                IndexedDB Schema
              </h2>
            </div>
            <span className="text-[11px] text-zinc-500">
              {dbReady ? 'Dexie v1 connected' : 'Connecting…'}
            </span>
          </div>

          <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
            {stores.map((store) => (
              <div
                key={store.key}
                className="rounded-lg border border-zinc-800/80 bg-zinc-950/60 px-3.5 py-3"
              >
                <dt className="truncate font-mono text-[11px] text-zinc-500">
                  {store.label}
                </dt>
                <dd className="mt-1 text-lg font-medium tabular-nums text-zinc-100">
                  {counts[store.key]}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <BackupPanel onDatabaseChanged={refreshCounts} />
      </div>
    </div>
  );
}

export default App;
