import type {
  AudioMode,
  ListeningLogRecord,
  PlaylistRecord,
  TasteWeightRecord,
  TimeBucket,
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

function isNonNegativeNumber(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0;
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
    !isNonNegativeNumber(item.secondsPlayed) ||
    !isFiniteNumber(item.completionRatio) ||
    item.completionRatio < 0 ||
    item.completionRatio > 1 ||
    typeof item.skippedEarly !== 'boolean' ||
    !isNonNegativeNumber(item.seekForwardCount) ||
    !isNonNegativeNumber(item.seekBackCount)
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
  const expectedId = `${item.featureKey}::${audioMode}::${timeBucket}`;

  return {
    id: isNonEmptyString(item.id) ? item.id : expectedId,
    featureKey: item.featureKey,
    audioMode,
    timeBucket,
    weight: item.weight,
    updatedAt: item.updatedAt,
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
