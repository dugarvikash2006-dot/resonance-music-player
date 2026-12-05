import { db } from '../db/db';
import {
  BACKUP_SCHEMA_VERSION,
  parseAndValidateBackup,
  type BackupPayload,
} from './backupValidation';

export { BACKUP_SCHEMA_VERSION, parseAndValidateBackup, type BackupPayload };

export type RestoreMode = 'merge' | 'replace';

export interface BackupSummary {
  playlists: number;
  listeningLogs: number;
  tasteWeights: number;
}

export interface BackupRestoreSummary extends BackupSummary {
  mode: RestoreMode;
  exportedAt: string;
}

/**
 * Exports playlists, listening logs, and taste weights from IndexedDB.
 * Raw audio and cover blobs in `tracks` are intentionally excluded.
 */
export async function exportBackup(): Promise<BackupPayload> {
  const [playlists, listeningLogs, tasteWeights] = await db.transaction(
    'r',
    db.playlists,
    db.listeningLogs,
    db.tasteWeights,
    async () =>
      Promise.all([
        db.playlists.toArray(),
        db.listeningLogs.toArray(),
        db.tasteWeights.toArray(),
      ]),
  );

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    app: 'adaptive-music-player',
    data: {
      playlists,
      listeningLogs,
      tasteWeights,
    },
  };
}

/**
 * Downloads a formatted JSON backup file and immediately revokes the object URL.
 */
export async function downloadBackupJson(): Promise<BackupSummary> {
  const payload = await exportBackup();
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  try {
    const dateStamp = payload.exportedAt.slice(0, 10);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `resonance-backup-${dateStamp}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(url);
  }

  return {
    playlists: payload.data.playlists.length,
    listeningLogs: payload.data.listeningLogs.length,
    tasteWeights: payload.data.tasteWeights.length,
  };
}

export async function restoreBackupFromJson(
  rawJson: string,
  mode: RestoreMode = 'merge',
): Promise<BackupRestoreSummary> {
  const payload = parseAndValidateBackup(rawJson);

  await db.transaction('rw', db.playlists, db.listeningLogs, db.tasteWeights, async () => {
    if (mode === 'replace') {
      await Promise.all([
        db.playlists.clear(),
        db.listeningLogs.clear(),
        db.tasteWeights.clear(),
      ]);
    }

    if (payload.data.playlists.length > 0) {
      await db.playlists.bulkPut(payload.data.playlists);
    }
    if (payload.data.listeningLogs.length > 0) {
      await db.listeningLogs.bulkPut(payload.data.listeningLogs);
    }
    if (payload.data.tasteWeights.length > 0) {
      await db.tasteWeights.bulkPut(payload.data.tasteWeights);
    }
  });

  return {
    mode,
    exportedAt: payload.exportedAt,
    playlists: payload.data.playlists.length,
    listeningLogs: payload.data.listeningLogs.length,
    tasteWeights: payload.data.tasteWeights.length,
  };
}

export async function restoreBackupFromFile(
  file: File,
  mode: RestoreMode = 'merge',
): Promise<BackupRestoreSummary> {
  const rawJson = await file.text();
  return restoreBackupFromJson(rawJson, mode);
}
