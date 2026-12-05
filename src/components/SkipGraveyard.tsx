import { useMemo, useState } from 'react';
import { Ghost, Trash2 } from 'lucide-react';
import type { ListeningLogRecord, TrackRecord } from '../db/db';
import { findSkipGraveyardCandidates, formatBytes } from '../utils/analytics';

interface SkipGraveyardProps {
  tracks: TrackRecord[];
  logs: ListeningLogRecord[];
  onDeleteTracks: (trackIds: string[]) => Promise<void>;
}

export function SkipGraveyard({ tracks, logs, onDeleteTracks }: SkipGraveyardProps) {
  const [busy, setBusy] = useState(false);

  const candidates = useMemo(
    () => findSkipGraveyardCandidates(tracks, logs),
    [tracks, logs],
  );

  const totalBytes = useMemo(
    () => candidates.reduce((acc, item) => acc + item.storageBytes, 0),
    [candidates],
  );

  async function handleRemove(ids: string[]) {
    if (ids.length === 0 || busy) return;
    setBusy(true);
    try {
      await onDeleteTracks(ids);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/70 pb-4">
        <div className="flex items-center gap-2">
          <Ghost className="h-4 w-4 text-zinc-400" />
          <div>
            <h2 className="text-sm font-medium tracking-wide text-zinc-100">
              Skip Graveyard
            </h2>
            <p className="text-xs text-zinc-500">
              Tracks you consistently skip early, ranked by local IndexedDB storage used.
            </p>
          </div>
        </div>

        {candidates.length > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRemove(candidates.map((c) => c.track.id))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-900/60 bg-rose-950/30 px-3 py-1.5 text-xs font-medium text-rose-300 transition-colors hover:bg-rose-950/60 disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Prune All ({formatBytes(totalBytes)})
          </button>
        )}
      </div>

      {candidates.length === 0 ? (
        <p className="py-10 text-center text-xs text-zinc-500">
          No graveyard tracks yet. Tracks skipped early repeatedly will surface here.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-zinc-800/60">
          {candidates.map((item) => (
            <li
              key={item.track.id}
              className="flex items-center justify-between gap-4 py-2.5"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-zinc-200">
                  {item.track.title}
                </p>
                <p className="truncate text-xs text-zinc-500">
                  {item.track.artist} · {item.earlySkipCount} early skip
                  {item.earlySkipCount === 1 ? '' : 's'} ({Math.round(item.avgCompletionRatio * 100)}% avg listen)
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-3">
                <span className="font-mono text-xs tabular-nums text-zinc-400">
                  {formatBytes(item.storageBytes)}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`Delete ${item.track.title}`}
                  onClick={() => void handleRemove([item.track.id])}
                  className="rounded-md border border-zinc-800 p-1.5 text-zinc-400 transition-colors hover:border-rose-900/60 hover:text-rose-400 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
