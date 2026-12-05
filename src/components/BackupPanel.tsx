import { useRef, useState, type ChangeEvent } from 'react';
import { CheckCircle2, Download, AlertCircle, Upload } from 'lucide-react';
import {
  downloadBackupJson,
  restoreBackupFromFile,
  type RestoreMode,
} from '../utils/backup';

interface BackupPanelProps {
  onDatabaseChanged: () => Promise<void> | void;
}

interface StatusMessage {
  kind: 'success' | 'error';
  text: string;
}

export function BackupPanel({ onDatabaseChanged }: BackupPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [restoreMode, setRestoreMode] = useState<RestoreMode>('merge');
  const [isBusy, setIsBusy] = useState(false);
  const [status, setStatus] = useState<StatusMessage | null>(null);

  async function handleExport() {
    setIsBusy(true);
    setStatus(null);
    try {
      const summary = await downloadBackupJson();
      setStatus({
        kind: 'success',
        text: `Exported ${summary.playlists} playlists, ${summary.listeningLogs} logs, and ${summary.tasteWeights} taste weights.`,
      });
    } catch (err) {
      setStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to export JSON backup.',
      });
    } finally {
      setIsBusy(false);
    }
  }

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setIsBusy(true);
    setStatus(null);
    try {
      const summary = await restoreBackupFromFile(file, restoreMode);
      await onDatabaseChanged();
      setStatus({
        kind: 'success',
        text: `Restored (${summary.mode}) ${summary.playlists} playlists, ${summary.listeningLogs} logs, and ${summary.tasteWeights} taste weights.`,
      });
    } catch (err) {
      setStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to restore JSON backup.',
      });
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-6">
      <div className="flex flex-col gap-1 border-b border-zinc-800/70 pb-4">
        <h2 className="text-sm font-medium tracking-wide text-zinc-100">
          JSON Backup &amp; Restore
        </h2>
        <p className="text-xs leading-relaxed text-zinc-400">
          Exports and restores playlists, listening telemetry logs, and adaptive taste weights.
          Raw audio and cover blobs remain strictly local in IndexedDB.
        </p>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950/60 p-1 text-xs">
          <button
            type="button"
            onClick={() => setRestoreMode('merge')}
            disabled={isBusy}
            className={`rounded-md px-2.5 py-1 transition-colors ${
              restoreMode === 'merge'
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Merge
          </button>
          <button
            type="button"
            onClick={() => setRestoreMode('replace')}
            disabled={isBusy}
            className={`rounded-md px-2.5 py-1 transition-colors ${
              restoreMode === 'replace'
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Replace
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleExport}
            disabled={isBusy}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-700/80 bg-zinc-100 px-3.5 py-2 text-xs font-medium text-zinc-950 transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export Backup
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleFileSelect}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isBusy}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-800/80 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            Restore JSON
          </button>
        </div>
      </div>

      {status && (
        <div
          role="status"
          className={`mt-4 flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs ${
            status.kind === 'success'
              ? 'border-emerald-900/60 bg-emerald-950/30 text-emerald-300'
              : 'border-rose-900/60 bg-rose-950/30 text-rose-300'
          }`}
        >
          {status.kind === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          ) : (
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          )}
          <span>{status.text}</span>
        </div>
      )}
    </section>
  );
}
