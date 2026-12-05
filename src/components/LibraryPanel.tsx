import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  CloudOff,
  FileAudio,
  FolderOpen,
  FolderSync,
  Play,
  Radio,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type { SyncedFolderRecord, TrackRecord } from '../db/db';
import { importAudioFiles, type ImportProgress } from '../utils/importer';
import {
  getLinkedSyncFolder,
  isFolderSyncSupported,
  linkAndSyncFolder,
  resyncLinkedFolder,
  unlinkSyncFolder,
  type FolderSyncResult,
} from '../utils/folderSync';
import { formatDuration } from '../utils/format';
import { CoverArt } from './CoverArt';

interface LibraryPanelProps {
  tracks: TrackRecord[];
  currentTrackId: string | null;
  isPlaying: boolean;
  isOnline: boolean;
  isEnriching: boolean;
  pendingCount: number;
  onRetryEnrichment: () => void;
  onSelectTrack: (track: TrackRecord) => void;
  onStartVibeRadio: (track: TrackRecord) => void;
  onDeleteTrack: (trackId: string) => void;
  onLibraryChanged: () => Promise<void>;
}

export function LibraryPanel({
  tracks,
  currentTrackId,
  isPlaying,
  isOnline,
  isEnriching,
  pendingCount,
  onRetryEnrichment,
  onSelectTrack,
  onStartVibeRadio,
  onDeleteTrack,
  onLibraryChanged,
}: LibraryPanelProps) {
  const filesInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [linkedFolder, setLinkedFolder] = useState<SyncedFolderRecord | null>(null);
  const [isSyncingFolder, setIsSyncingFolder] = useState(false);
  const folderSyncSupported = isFolderSyncSupported();

  useEffect(() => {
    if (!folderSyncSupported) return;
    let cancelled = false;
    getLinkedSyncFolder()
      .then((record) => {
        if (!cancelled) {
          setLinkedFolder(record ?? null);
        }
      })
      .catch(() => {
        // Ignore storage read failure
      });
    return () => {
      cancelled = true;
    };
  }, [folderSyncSupported]);

  function formatImportSummary(prefix: string, added: number, skipped: number): string {
    if (added === 0 && skipped === 0) {
      return `${prefix}: no supported audio files (.m4a, .mp3, .mp4) found.`;
    }
    return `${prefix}: added ${added} track${added === 1 ? '' : 's'}${
      skipped > 0 ? `, ${skipped} already in library` : ''
    }.`;
  }

  async function runFolderSync(action: () => Promise<FolderSyncResult | null>) {
    setSummary(null);
    setIsSyncingFolder(true);
    try {
      const result = await action();
      const updated = await getLinkedSyncFolder();
      setLinkedFolder(updated ?? null);
      await onLibraryChanged();
      if (result) {
        setSummary(
          formatImportSummary(`Synced "${result.folderName}"`, result.added, result.skipped),
        );
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (err instanceof DOMException && err.name === 'NotFoundError') {
        setSummary('Linked folder could not be found on disk — try linking it again.');
        return;
      }
      setSummary(err instanceof Error ? err.message : 'Failed to sync linked folder.');
    } finally {
      setIsSyncingFolder(false);
      setProgress(null);
    }
  }

  async function handleUnlinkFolder() {
    await unlinkSyncFolder();
    setLinkedFolder(null);
    setSummary('Unlinked synced folder.');
  }

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files;
    if (!files || files.length === 0) return;
    // Copy FileList before clearing input value
    const fileArray = Array.from(files);
    event.target.value = '';

    setSummary(null);
    try {
      const result = await importAudioFiles(fileArray, setProgress);
      await onLibraryChanged();
      setSummary(formatImportSummary('Import complete', result.added, result.skipped));
    } catch (err) {
      setSummary(err instanceof Error ? err.message : 'Failed to import audio files.');
    } finally {
      setProgress(null);
    }
  }

  const isBusy = progress !== null || isSyncingFolder;

  return (
    <section className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/70 pb-4">
        <div>
          <h2 className="text-sm font-medium tracking-wide text-zinc-100">
            Local Library
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500">
            {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'} stored locally in IndexedDB
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {tracks.length > 0 && (pendingCount > 0 || isEnriching || isOnline) && (
            <button
              type="button"
              onClick={onRetryEnrichment}
              disabled={!isOnline || isEnriching}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/70 px-2.5 py-1.5 text-[11px] text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200 disabled:opacity-70"
            >
              {!isOnline ? (
                <>
                  <CloudOff className="h-3 w-3" />
                  Waiting for internet ({pendingCount})
                </>
              ) : isEnriching ? (
                <>
                  <RefreshCw className="h-3 w-3 animate-spin" />
                  Syncing metadata &amp; lyrics{pendingCount > 0 ? ` (${pendingCount})` : ''}
                </>
              ) : pendingCount > 0 ? (
                <>
                  <RefreshCw className="h-3 w-3" />
                  Sync pending ({pendingCount})
                </>
              ) : (
                <>
                  <RefreshCw className="h-3 w-3" />
                  Resync Tags
                </>
              )}
            </button>
          )}
          <input
            ref={filesInputRef}
            type="file"
            multiple
            accept=".m4a,.mp3,.mp4,audio/*"
            onChange={handleFiles}
            className="hidden"
          />
          <input
            ref={folderInputRef}
            type="file"
            multiple
            webkitdirectory=""
            onChange={handleFiles}
            className="hidden"
          />

          <button
            type="button"
            disabled={isBusy}
            onClick={() => filesInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-700/80 bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-950 transition-colors hover:bg-white disabled:opacity-50"
          >
            <FileAudio className="h-3.5 w-3.5" />
            Import Files
          </button>

          {folderSyncSupported &&
            (linkedFolder ? (
              <div className="inline-flex items-center rounded-lg border border-zinc-700 bg-zinc-900">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => runFolderSync(() => resyncLinkedFolder(setProgress))}
                  title={`Scan "${linkedFolder.name}" for new audio files`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-800 disabled:opacity-50"
                >
                  <FolderSync
                    className={`h-3.5 w-3.5 ${isSyncingFolder ? 'animate-pulse' : ''}`}
                  />
                  <span className="max-w-36 truncate">Sync &ldquo;{linkedFolder.name}&rdquo;</span>
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleUnlinkFolder}
                  aria-label="Unlink synced folder"
                  title="Unlink synced folder"
                  className="border-l border-zinc-800 px-2 py-1.5 text-zinc-500 transition-colors hover:text-zinc-200 disabled:opacity-50"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => runFolderSync(() => linkAndSyncFolder(setProgress))}
                title="Pick a Mac folder once to resync new downloads in one click"
                className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:border-zinc-600 hover:bg-zinc-800 disabled:opacity-50"
              >
                <FolderSync className="h-3.5 w-3.5" />
                Link Sync Folder
              </button>
            ))}

          <button
            type="button"
            disabled={isBusy}
            onClick={() => folderInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-800 disabled:opacity-50"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Import Folder
          </button>
        </div>
      </div>

      {progress && (
        <div className="mt-4 rounded-lg border border-zinc-800 bg-zinc-950/60 px-3.5 py-2.5 text-xs text-zinc-300">
          Importing {progress.processed}/{progress.total}
          {progress.currentFile ? ` · ${progress.currentFile}` : ''}
        </div>
      )}

      {summary && (
        <div className="mt-4 rounded-lg border border-zinc-800 bg-zinc-950/60 px-3.5 py-2 text-xs text-zinc-400">
          {summary}
        </div>
      )}

      {tracks.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-sm text-zinc-400">No tracks imported yet.</p>
          <p className="mt-1 text-xs text-zinc-600">
            Import `.m4a`, `.mp3`, or `.mp4` files or an entire music folder.
          </p>
        </div>
      ) : (
        <ul className="mt-3 divide-y divide-zinc-800/60">
          {tracks.map((track) => {
            const isActive = track.id === currentTrackId;
            return (
              <li
                key={track.id}
                className={`group flex items-center justify-between gap-3 rounded-lg px-2 py-2.5 transition-colors ${
                  isActive ? 'bg-zinc-800/60' : 'hover:bg-zinc-900/80'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectTrack(track)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <CoverArt blob={track.coverBlob} alt={track.title} className="h-10 w-10" />
                  <div className="min-w-0 flex-1">
                    <p
                      className={`truncate text-sm font-medium ${
                        isActive ? 'text-white' : 'text-zinc-200'
                      }`}
                    >
                      {track.title}
                    </p>
                    <p className="truncate text-xs text-zinc-500">
                      {track.artist} · {track.album}
                    </p>
                  </div>
                </button>

                <div className="flex items-center gap-3">
                  {isActive && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-200">
                      <Play className="h-2.5 w-2.5 fill-current" />
                      {isPlaying ? 'Playing' : 'Paused'}
                    </span>
                  )}
                  <span className="w-10 text-right font-mono text-xs tabular-nums text-zinc-500">
                    {formatDuration(track.duration)}
                  </span>
                  <button
                    type="button"
                    title="Start 1-Song Vibe Radio"
                    aria-label={`Start Vibe Radio from ${track.title}`}
                    onClick={() => onStartVibeRadio(track)}
                    className="rounded-md p-1.5 text-zinc-600 opacity-0 transition-opacity hover:bg-zinc-800 hover:text-zinc-200 group-hover:opacity-100 focus:opacity-100"
                  >
                    <Radio className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${track.title}`}
                    onClick={() => onDeleteTrack(track.id)}
                    className="rounded-md p-1.5 text-zinc-600 opacity-0 transition-opacity hover:bg-zinc-800 hover:text-rose-400 group-hover:opacity-100 focus:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
