import Dexie, { type EntityTable } from 'dexie';

export type AudioMode = 'normal' | 'slowed_reverb';
export type TimeBucket = 'morning' | 'afternoon' | 'evening' | 'late_night';

export type EnrichmentStatus = 'pending' | 'complete' | 'unmatched';

export interface TrackRecord {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  mimeType: string;
  audioBlob: Blob;
  coverBlob?: Blob;
  bpm?: number;
  energy?: number;
  enrichmentStatus?: EnrichmentStatus;
  enrichmentVersion?: number;
  addedAt: number;
}

export interface PlaylistRecord {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface ListeningLogRecord {
  id: string;
  trackId: string;
  artist: string;
  timestamp: number;
  secondsPlayed: number;
  completionRatio: number;
  skippedEarly: boolean;
  seekForwardCount: number;
  seekBackCount: number;
  audioMode: AudioMode;
  timeBucket: TimeBucket;
}

export interface TasteWeightRecord {
  /** Composite key built from `${featureKey}::${audioMode}::${timeBucket}` */
  id: string;
  featureKey: string;
  audioMode: AudioMode;
  timeBucket: TimeBucket;
  weight: number;
  updatedAt: number;
}

export interface LyricsCacheRecord {
  trackId: string;
  plainLyrics?: string;
  syncedLyrics?: string;
  fetchedAt: number;
}

export function buildTasteWeightId(
  featureKey: string,
  audioMode: AudioMode,
  timeBucket: TimeBucket,
): string {
  return `${featureKey}::${audioMode}::${timeBucket}`;
}

export class MusicPlayerDB extends Dexie {
  tracks!: EntityTable<TrackRecord, 'id'>;
  playlists!: EntityTable<PlaylistRecord, 'id'>;
  listeningLogs!: EntityTable<ListeningLogRecord, 'id'>;
  tasteWeights!: EntityTable<TasteWeightRecord, 'id'>;
  lyricsCache!: EntityTable<LyricsCacheRecord, 'trackId'>;

  constructor(name = 'adaptive_music_player_db') {
    super(name);

    this.version(1).stores({
      tracks: 'id, title, artist, album, addedAt',
      playlists: 'id, name, *trackIds, createdAt, updatedAt',
      listeningLogs: 'id, trackId, artist, timestamp, audioMode, timeBucket, skippedEarly',
      tasteWeights: 'id, featureKey, audioMode, timeBucket, updatedAt',
      lyricsCache: 'trackId, fetchedAt',
    });
  }
}

export const db = new MusicPlayerDB();
