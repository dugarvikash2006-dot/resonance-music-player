import {
  db,
  type DirectoryHandleLike,
  type SyncedFolderRecord,
} from '../db/db.ts';
import {
  importAudioFiles,
  isSupportedAudioFile,
  type ImportProgress,
  type ImportResult,
} from './importer.ts';

const PRIMARY_FOLDER_ID = 'primary';
const MAX_SCAN_DEPTH = 8;

type WindowWithDirectoryPicker = Window & {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
  }) => Promise<DirectoryHandleLike>;
};

export interface FolderSyncResult extends ImportResult {
  folderName: string;
  scannedAudioFiles: number;
}

export function isFolderSyncSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as WindowWithDirectoryPicker).showDirectoryPicker === 'function'
  );
}

export async function ensureFolderReadPermission(
  handle: DirectoryHandleLike,
): Promise<boolean> {
  if (handle.queryPermission) {
    const existing = await handle.queryPermission({ mode: 'read' });
    if (existing === 'granted') return true;
  } else {
    return true;
  }

  if (handle.requestPermission) {
    const requested = await handle.requestPermission({ mode: 'read' });
    return requested === 'granted';
  }

  return false;
}

export async function collectAudioFilesFromDirectory(
  dirHandle: DirectoryHandleLike,
  depth = 0,
): Promise<File[]> {
  if (depth > MAX_SCAN_DEPTH) return [];

  const collected: File[] = [];
  for await (const entry of dirHandle.values()) {
    if (entry.name.startsWith('.')) continue;

    if (entry.kind === 'file') {
      const file = await entry.getFile();
      if (isSupportedAudioFile(file)) {
        collected.push(file);
      }
    } else if (entry.kind === 'directory') {
      const nested = await collectAudioFilesFromDirectory(entry, depth + 1);
      collected.push(...nested);
    }
  }
  return collected;
}

export async function getLinkedSyncFolder(): Promise<SyncedFolderRecord | undefined> {
  return db.syncedFolders.get(PRIMARY_FOLDER_ID);
}

export async function unlinkSyncFolder(): Promise<void> {
  await db.syncedFolders.delete(PRIMARY_FOLDER_ID);
}

async function syncFolderRecord(
  record: SyncedFolderRecord,
  onProgress?: (progress: ImportProgress) => void,
): Promise<FolderSyncResult> {
  const granted = await ensureFolderReadPermission(record.handle);
  if (!granted) {
    throw new Error(`Read permission denied for "${record.name}".`);
  }

  const audioFiles = await collectAudioFilesFromDirectory(record.handle);
  const result = await importAudioFiles(audioFiles, onProgress);

  const now = Date.now();
  await db.syncedFolders.put({
    ...record,
    lastSyncedAt: now,
    updatedAt: now,
  });

  return {
    folderName: record.name,
    scannedAudioFiles: audioFiles.length,
    ...result,
  };
}

export async function linkAndSyncFolder(
  onProgress?: (progress: ImportProgress) => void,
): Promise<FolderSyncResult> {
  const picker = (window as WindowWithDirectoryPicker).showDirectoryPicker;
  if (!picker) {
    throw new Error('Folder Sync is not supported in this browser.');
  }

  const handle = await picker({
    id: 'resonance-music-folder',
    mode: 'read',
  });

  const now = Date.now();
  const record: SyncedFolderRecord = {
    id: PRIMARY_FOLDER_ID,
    name: handle.name,
    handle,
    updatedAt: now,
  };
  await db.syncedFolders.put(record);
  return syncFolderRecord(record, onProgress);
}

export async function resyncLinkedFolder(
  onProgress?: (progress: ImportProgress) => void,
): Promise<FolderSyncResult | null> {
  const existing = await getLinkedSyncFolder();
  if (!existing) return null;
  return syncFolderRecord(existing, onProgress);
}
