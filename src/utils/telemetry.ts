import { db, type AudioMode, type ListeningLogRecord, type TimeBucket } from '../db/db';
export { getTimeBucket } from './analytics';

export interface ListeningLogInput {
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

export async function recordListeningLog(input: ListeningLogInput): Promise<ListeningLogRecord> {
  const record: ListeningLogRecord = {
    id: crypto.randomUUID(),
    ...input,
  };
  await db.listeningLogs.put(record);
  return record;
}
