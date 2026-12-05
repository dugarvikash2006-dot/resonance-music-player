import {
  buildTasteWeightId,
  db,
  type ListeningLogRecord,
  type TasteWeightRecord,
  type TrackRecord,
} from '../db/db';
import {
  computeBehavioralReward,
  DEFAULT_EMA_ALPHA,
  emaUpdate,
  extractTrackFeatureKeys,
} from './tasteMath';

export async function updateTasteFromLog(
  track: TrackRecord,
  log: ListeningLogRecord,
  options: { isManualReplay?: boolean; alpha?: number } = {},
): Promise<TasteWeightRecord[]> {
  const alpha = options.alpha ?? DEFAULT_EMA_ALPHA;
  const reward = computeBehavioralReward(log, options.isManualReplay);
  const featureKeys = extractTrackFeatureKeys(track);
  const ids = featureKeys.map((key) =>
    buildTasteWeightId(key, log.audioMode, log.timeBucket),
  );
  const now = Date.now();

  const updatedRecords: TasteWeightRecord[] = [];

  await db.transaction('rw', db.tasteWeights, async () => {
    const existing = await db.tasteWeights.bulkGet(ids);

    for (let i = 0; i < featureKeys.length; i += 1) {
      const prevWeight = existing[i]?.weight ?? 0;
      updatedRecords.push({
        id: ids[i],
        featureKey: featureKeys[i],
        audioMode: log.audioMode,
        timeBucket: log.timeBucket,
        weight: emaUpdate(prevWeight, reward, alpha),
        updatedAt: now,
      });
    }

    await db.tasteWeights.bulkPut(updatedRecords);
  });

  return updatedRecords;
}

/**
 * Bootstraps taste weights from historical listening logs if tasteWeights is empty
 * (e.g., logs recorded during Phase 4 before Phase 5 was enabled).
 */
export async function bootstrapTasteWeightsIfEmpty(
  tracks: readonly TrackRecord[],
  logs: readonly ListeningLogRecord[],
): Promise<TasteWeightRecord[] | null> {
  if (logs.length === 0 || tracks.length === 0) return null;
  const existingCount = await db.tasteWeights.count();
  if (existingCount > 0) return null;

  const trackMap = new Map(tracks.map((t) => [t.id, t]));
  const weightAccumulator = new Map<string, TasteWeightRecord>();
  const orderedLogs = [...logs].sort((a, b) => a.timestamp - b.timestamp);

  let prevTrackId: string | null = null;
  for (const log of orderedLogs) {
    const track = trackMap.get(log.trackId);
    if (!track) continue;

    const isReplay = prevTrackId === log.trackId && !log.skippedEarly;
    const reward = computeBehavioralReward(log, isReplay);
    const featureKeys = extractTrackFeatureKeys(track);

    for (const key of featureKeys) {
      const id = buildTasteWeightId(key, log.audioMode, log.timeBucket);
      const prev = weightAccumulator.get(id)?.weight ?? 0;
      weightAccumulator.set(id, {
        id,
        featureKey: key,
        audioMode: log.audioMode,
        timeBucket: log.timeBucket,
        weight: emaUpdate(prev, reward, DEFAULT_EMA_ALPHA),
        updatedAt: log.timestamp,
      });
    }

    prevTrackId = log.trackId;
  }

  const records = Array.from(weightAccumulator.values());
  if (records.length > 0) {
    await db.tasteWeights.bulkPut(records);
  }
  return records;
}
