import {
  buildTasteWeightId,
  db,
  type AudioMode,
  type ListeningLogRecord,
  type PlaylistRecord,
  type TasteWeightRecord,
  type TimeBucket,
} from '../db/db';

export const BACKUP_SCHEMA_VERSION = 1 as const;

export interface BackupPayload {
  schemaVersion: typeof BACKUP_SCHEMA_VERSION;
  exportedAt: string;
  app: 'adaptive-music-player';
  data: {
    playlists: PlaylistRecord[];
    listeningLogs: ListeningLogRecord[];
    tasteWeights: TasteWeightRecord[];
  };
}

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

const VALID_AUDIO_MODES: ReadonlySet<AudioMode> = new Set(['normal', 'slowed_reverb']);
const VALID_TIME_BUCKETS: ReadonlySet<TimeBucket> = new Set([
  'morning',
  'afternoon',
  'evening',
  'late_night',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function validatePlaylist(item: unknown, index: number): PlaylistRecord {
  if (!isRecord(item)) {
    throw new Error(`Invalid playlist entry at index ${index}.`);
  }
  if (!isNonEmptyString(item.id) || typeof item.name !== 'string') {
    throw new Error(`Playlist at index ${index} is missing a valid id or name.`);
  }
  if (!Array.isArray(item.trackIds) || !item.trackIds.every((id) => typeof id === 'string')) {
    throw new Error(`Playlist "${item.name}" has invalid trackIds.`);
  }
  if (!isFiniteNumber(item.createdAt) || !isFiniteNumber(item.updatedAt)) {
    throw new Error(`Playlist "${item.name}" has invalid timestamps.`);
  }

  return {
    id: item.id,
    name: item.name,
    trackIds: [...item.trackIds],
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

function validateListeningLog(item: unknown, index: number): ListeningLogRecord {
  if (!isRecord(item)) {
    throw new Error(`Invalid listening log entry at index ${index}.`);
  }
  if (
    !isNonEmptyString(item.id) ||
    !isNonEmptyString(item.trackId) ||
    typeof item.artist !== 'string'
  ) {
    throw new Error(`Listening log at index ${index} has invalid identifiers.`);
  }
  if (
    !isFiniteNumber(item.timestamp) ||
    !isFiniteNumber(item.secondsPlayed) ||
    !isFiniteNumber(item.completionRatio) ||
    typeof item.skippedEarly !== 'boolean' ||
    !isFiniteNumber(item.seekForwardCount) ||
    !isFiniteNumber(item.seekBackCount)
  ) {
    throw new Error(`Listening log "${item.id}" has invalid telemetry metrics.`);
  }
  if (!VALID_AUDIO_MODES.has(item.audioMode as AudioMode)) {
    throw new Error(`Listening log "${item.id}" has unsupported audioMode.`);
  }
  if (!VALID_TIME_BUCKETS.has(item.timeBucket as TimeBucket)) {
    throw new Error(`Listening log "${item.id}" has unsupported timeBucket.`);
  }

  return {
    id: item.id,
    trackId: item.trackId,
    artist: item.artist,
    timestamp: item.timestamp,
    secondsPlayed: item.secondsPlayed,
    completionRatio: item.completionRatio,
    skippedEarly: item.skippedEarly,
    seekForwardCount: item.seekForwardCount,
    seekBackCount: item.seekBackCount,
    audioMode: item.audioMode as AudioMode,
    timeBucket: item.timeBucket as TimeBucket,
  };
}

function validateTasteWeight(item: unknown, index: number): TasteWeightRecord {
  if (!isRecord(item)) {
    throw new Error(`Invalid taste weight entry at index ${index}.`);
  }
  if (!isNonEmptyString(item.featureKey)) {
    throw new Error(`Taste weight at index ${index} is missing featureKey.`);
  }
  if (!VALID_AUDIO_MODES.has(item.audioMode as AudioMode)) {
    throw new Error(`Taste weight at index ${index} has unsupported audioMode.`);
  }
  if (!VALID_TIME_BUCKETS.has(item.timeBucket as TimeBucket)) {
    throw new Error(`Taste weight at index ${index} has unsupported timeBucket.`);
  }
  if (!isFiniteNumber(item.weight) || !isFiniteNumber(item.updatedAt)) {
    throw new Error(`Taste weight "${item.featureKey}" has invalid weight or updatedAt.`);
  }

  const audioMode = item.audioMode as AudioMode;
  const timeBucket = item.timeBucket as TimeBucket;
  const expectedId = buildTasteWeightId(item.featureKey, audioMode, timeBucket);

  return {
    id: isNonEmptyString(item.id) ? item.id : expectedId,
    featureKey: item.featureKey,
    audioMode,
    timeBucket,
    weight: item.weight,
    updatedAt: item.updatedAt,
  };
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

export function parseAndValidateBackup(rawJson: string): BackupPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Backup file is not valid JSON.');
  }

  if (!isRecord(parsed)) {
    throw new Error('Backup root must be a JSON object.');
  }
  if (parsed.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported backup schema version: ${String(parsed.schemaVersion)}. Expected ${BACKUP_SCHEMA_VERSION}.`,
    );
  }
  if (!isRecord(parsed.data)) {
    throw new Error('Backup file is missing the "data" payload.');
  }

  const { playlists, listeningLogs, tasteWeights } = parsed.data;
  if (!Array.isArray(playlists) || !Array.isArray(listeningLogs) || !Array.isArray(tasteWeights)) {
    throw new Error('Backup data must contain playlists, listeningLogs, and tasteWeights arrays.');
  }

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
    app: 'adaptive-music-player',
    data: {
      playlists: playlists.map(validatePlaylist),
      listeningLogs: listeningLogs.map(validateListeningLog),
      tasteWeights: tasteWeights.map(validateTasteWeight),
    },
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
