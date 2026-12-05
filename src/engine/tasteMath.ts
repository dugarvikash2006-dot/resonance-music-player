import type {
  AudioMode,
  ListeningLogRecord,
  TasteWeightRecord,
  TimeBucket,
  TrackRecord,
} from '../db/db';
import { fisherYatesShuffle } from '../utils/shuffle.ts';

function tasteWeightId(
  featureKey: string,
  audioMode: AudioMode,
  timeBucket: TimeBucket,
): string {
  return `${featureKey}::${audioMode}::${timeBucket}`;
}

export const DEFAULT_EMA_ALPHA = 0.15;

export interface CuratedMix {
  id: 'on_repeat' | 'forgotten_favorites' | 'late_night_mix';
  name: string;
  description: string;
  tracks: TrackRecord[];
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function normalizeToken(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function emaUpdate(
  oldWeight: number,
  reward: number,
  alpha: number = DEFAULT_EMA_ALPHA,
): number {
  const a = clamp(alpha, 0.01, 1);
  return (1 - a) * oldWeight + a * reward;
}

/**
 * Computes behavioral reward R from a completed listening session.
 * - early skip (<15s): -1.0
 * - mid skip (<50%): -0.4
 * - repeated fast-forwards: -0.2
 * - rewind / scrub back: +0.5
 * - full listen (>80%): +1.0
 * - manual replay: +1.5
 */
export function computeBehavioralReward(
  log: Pick<
    ListeningLogRecord,
    'secondsPlayed' | 'completionRatio' | 'skippedEarly' | 'seekForwardCount' | 'seekBackCount'
  >,
  isManualReplay = false,
): number {
  let reward = 0;

  if (log.skippedEarly || (log.secondsPlayed < 15 && log.completionRatio < 0.5)) {
    reward -= 1.0;
  } else if (log.completionRatio < 0.5) {
    reward -= 0.4;
  } else if (log.completionRatio > 0.8) {
    reward += 1.0;
  } else {
    reward += 0.2;
  }

  if (log.seekForwardCount >= 2) {
    reward -= 0.2;
  }
  if (log.seekBackCount >= 1) {
    reward += 0.5;
  }
  if (isManualReplay) {
    reward += 1.5;
  }

  return clamp(reward, -1.5, 2.5);
}

function getDurationBucket(durationSeconds: number): 'short' | 'medium' | 'long' {
  if (durationSeconds > 0 && durationSeconds < 150) return 'short';
  if (durationSeconds > 270) return 'long';
  return 'medium';
}

function getBpmBucket(bpm: number): 'slow' | 'mid' | 'upbeat' {
  if (bpm < 95) return 'slow';
  if (bpm > 128) return 'upbeat';
  return 'mid';
}

export function extractTrackFeatureKeys(track: Pick<TrackRecord, 'id' | 'artist' | 'album' | 'duration' | 'bpm'>): string[] {
  const keys = [`track:${track.id}`, `duration:${getDurationBucket(track.duration)}`];

  const artistNorm = normalizeToken(track.artist);
  if (artistNorm && artistNorm !== 'unknown artist') {
    keys.push(`artist:${artistNorm}`);
  }

  const albumNorm = normalizeToken(track.album);
  if (albumNorm && albumNorm !== 'unknown album') {
    keys.push(`album:${albumNorm}`);
  }

  if (typeof track.bpm === 'number' && Number.isFinite(track.bpm) && track.bpm > 0) {
    keys.push(`bpm:${getBpmBucket(track.bpm)}`);
  }

  return keys;
}

const FEATURE_WEIGHT_MULTIPLIER: Array<[prefix: string, mult: number]> = [
  ['track:', 1.5],
  ['artist:', 1.2],
  ['album:', 0.8],
  ['bpm:', 0.6],
  ['duration:', 0.3],
];

function getFeatureMultiplier(featureKey: string): number {
  for (const [prefix, mult] of FEATURE_WEIGHT_MULTIPLIER) {
    if (featureKey.startsWith(prefix)) return mult;
  }
  return 1;
}

export function indexTasteWeights(
  weights: readonly TasteWeightRecord[],
): Map<string, TasteWeightRecord> {
  return new Map(weights.map((w) => [w.id, w]));
}

export function scoreTrackForContext(
  track: Pick<TrackRecord, 'id' | 'artist' | 'album' | 'duration' | 'bpm'>,
  weightMap: ReadonlyMap<string, TasteWeightRecord>,
  audioMode: AudioMode,
  timeBucket: TimeBucket,
): number {
  const features = extractTrackFeatureKeys(track);
  let score = 0;

  for (const featureKey of features) {
    const mult = getFeatureMultiplier(featureKey);
    const exactId = tasteWeightId(featureKey, audioMode, timeBucket);
    const exact = weightMap.get(exactId);
    if (exact) {
      score += exact.weight * mult;
      continue;
    }

    // Soft fallback across other modes/buckets for the same feature
    const otherMode: AudioMode = audioMode === 'normal' ? 'slowed_reverb' : 'normal';
    const alt = weightMap.get(tasteWeightId(featureKey, otherMode, timeBucket));
    if (alt) {
      score += alt.weight * mult * 0.45;
    }
  }

  return score;
}

/**
 * Smart Shuffle (85% top-scored for current context + 15% random exploration).
 */
export function buildSmartShuffleQueue(
  tracks: readonly TrackRecord[],
  weights: readonly TasteWeightRecord[],
  context: { audioMode: AudioMode; timeBucket: TimeBucket },
  anchorTrackId?: string,
): TrackRecord[] {
  if (tracks.length <= 1) return [...tracks];

  let anchor: TrackRecord | undefined;
  const pool = tracks.filter((t) => {
    if (anchorTrackId && t.id === anchorTrackId && !anchor) {
      anchor = t;
      return false;
    }
    return true;
  });

  const weightMap = indexTasteWeights(weights);
  const scored = pool.map((track) => ({
    track,
    score: scoreTrackForContext(track, weightMap, context.audioMode, context.timeBucket),
    jitter: (Math.random() - 0.5) * 0.12,
  }));

  scored.sort((a, b) => b.score + b.jitter - (a.score + a.jitter));

  const topCount = Math.max(1, Math.round(scored.length * 0.85));
  const topSlice = scored.slice(0, topCount).map((s) => s.track);
  const exploreSlice = fisherYatesShuffle(scored.slice(topCount).map((s) => s.track));

  // Interleave exploration picks gently across the tail/middle of the 85% queue
  const merged: TrackRecord[] = [...topSlice];
  if (exploreSlice.length > 0) {
    const stride = Math.max(1, Math.floor(merged.length / (exploreSlice.length + 1)));
    exploreSlice.forEach((item, idx) => {
      const insertAt = Math.min(merged.length, (idx + 1) * stride + idx);
      merged.splice(insertAt, 0, item);
    });
  }

  return anchor ? [anchor, ...merged] : merged;
}

export function buildCuratedMixes(
  tracks: readonly TrackRecord[],
  logs: readonly ListeningLogRecord[],
  weights: readonly TasteWeightRecord[],
  nowMs: number = Date.now(),
): CuratedMix[] {
  if (tracks.length === 0) {
    return [
      {
        id: 'on_repeat',
        name: 'On Repeat',
        description: 'Most played & highest completion tracks recently.',
        tracks: [],
      },
      {
        id: 'forgotten_favorites',
        name: 'Forgotten Favorites',
        description: 'Previously loved tracks you have not spun lately.',
        tracks: [],
      },
      {
        id: 'late_night_mix',
        name: 'Late Night Mix',
        description: 'Tracks tuned to your after-hours & slowed vibes.',
        tracks: [],
      },
    ];
  }

  const weightMap = indexTasteWeights(weights);
  const stats = new Map<
    string,
    {
      totalPlays: number;
      recentPlays: number;
      completionSum: number;
      earlySkips: number;
      rewinds: number;
      lateNightPlays: number;
      slowedPlays: number;
      lastPlayedAt: number;
    }
  >();

  const thirtyDaysAgo = nowMs - 30 * 86_400_000;
  const threeDaysAgo = nowMs - 3 * 86_400_000;

  for (const log of logs) {
    const entry = stats.get(log.trackId) ?? {
      totalPlays: 0,
      recentPlays: 0,
      completionSum: 0,
      earlySkips: 0,
      rewinds: 0,
      lateNightPlays: 0,
      slowedPlays: 0,
      lastPlayedAt: 0,
    };
    entry.totalPlays += 1;
    if (log.timestamp >= thirtyDaysAgo) entry.recentPlays += 1;
    entry.completionSum += log.completionRatio;
    if (log.skippedEarly) entry.earlySkips += 1;
    entry.rewinds += log.seekBackCount;
    if (log.timeBucket === 'late_night') entry.lateNightPlays += 1;
    if (log.audioMode === 'slowed_reverb') entry.slowedPlays += 1;
    if (log.timestamp > entry.lastPlayedAt) entry.lastPlayedAt = log.timestamp;
    stats.set(log.trackId, entry);
  }

  // 1. On Repeat
  const onRepeat = tracks
    .map((track) => {
      const s = stats.get(track.id);
      if (!s || s.totalPlays === 0) return null;
      const avgComp = s.completionSum / s.totalPlays;
      if (avgComp < 0.5 && s.earlySkips > s.totalPlays / 2) return null;
      const score = s.recentPlays * 2 + s.totalPlays * 0.5 + avgComp * 2 + s.rewinds * 0.5;
      return { track, score };
    })
    .filter((item): item is { track: TrackRecord; score: number } => item !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, 25)
    .map((i) => i.track);

  // 2. Forgotten Favorites
  const forgottenCandidates = tracks
    .map((track) => {
      const s = stats.get(track.id);
      if (!s || s.totalPlays === 0) return null;
      const avgComp = s.completionSum / s.totalPlays;
      if (avgComp < 0.65 && s.rewinds === 0) return null;
      if (s.earlySkips >= s.totalPlays / 2) return null;
      return { track, avgComp, lastPlayedAt: s.lastPlayedAt };
    })
    .filter(
      (item): item is { track: TrackRecord; avgComp: number; lastPlayedAt: number } =>
        item !== null,
    );

  const olderForgotten = forgottenCandidates.filter((i) => i.lastPlayedAt < threeDaysAgo);
  const forgottenPool = olderForgotten.length > 0 ? olderForgotten : forgottenCandidates;
  const forgottenFavorites = [...forgottenPool]
    .sort((a, b) => a.lastPlayedAt - b.lastPlayedAt || b.avgComp - a.avgComp)
    .slice(0, 25)
    .map((i) => i.track);

  // 3. Late Night Mix
  const lateNightMix = tracks
    .map((track) => {
      const s = stats.get(track.id);
      const normalNight = scoreTrackForContext(track, weightMap, 'normal', 'late_night');
      const slowedNight = scoreTrackForContext(track, weightMap, 'slowed_reverb', 'late_night');
      const logBoost = s ? s.lateNightPlays * 1.4 + s.slowedPlays * 0.9 : 0;
      const skipPenalty = s && s.earlySkips > s.totalPlays / 2 ? -2.0 : 0;
      return {
        track,
        score: Math.max(normalNight, slowedNight) + logBoost + skipPenalty,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 25)
    .map((i) => i.track);

  return [
    {
      id: 'on_repeat',
      name: 'On Repeat',
      description: 'Most played & highest completion tracks recently.',
      tracks: onRepeat,
    },
    {
      id: 'forgotten_favorites',
      name: 'Forgotten Favorites',
      description: 'Previously loved tracks you have not spun lately.',
      tracks: forgottenFavorites,
    },
    {
      id: 'late_night_mix',
      name: 'Late Night Mix',
      description: 'Tracks tuned to your after-hours & slowed vibes.',
      tracks: lateNightMix,
    },
  ];
}

function shareArtistToken(artistA: string, artistB: string): boolean {
  const normA = normalizeToken(artistA);
  const normB = normalizeToken(artistB);
  if (!normA || !normB || normA === 'unknown artist' || normB === 'unknown artist') {
    return false;
  }
  if (normA === normB) return true;
  const primaryA = normA.split(/\s+/)[0];
  const primaryB = normB.split(/\s+/)[0];
  return primaryA.length >= 3 && primaryA === primaryB;
}

/**
 * 1-Song Vibe Radio: seeds with `seedTrack` at index 0 and orders the remaining
 * local library by artist/album similarity, co-listening context, BPM/duration closeness,
 * and learned taste weights.
 */
export function buildVibeRadioQueue(
  seedTrack: TrackRecord,
  allTracks: readonly TrackRecord[],
  logs: readonly ListeningLogRecord[],
  weights: readonly TasteWeightRecord[],
  context: { audioMode: AudioMode; timeBucket: TimeBucket },
): TrackRecord[] {
  const others = allTracks.filter((t) => t.id !== seedTrack.id);
  if (others.length === 0) return [seedTrack];

  const weightMap = indexTasteWeights(weights);

  // Determine which timeBuckets and audioModes the seed track is commonly played in
  const seedBuckets = new Set<TimeBucket>();
  const seedModes = new Set<AudioMode>();
  for (const log of logs) {
    if (log.trackId === seedTrack.id && !log.skippedEarly) {
      seedBuckets.add(log.timeBucket);
      seedModes.add(log.audioMode);
    }
  }

  const coMap = new Map<string, number>();
  for (const log of logs) {
    if (log.skippedEarly) continue;
    let boost = 0;
    if (seedBuckets.has(log.timeBucket)) boost += 0.4;
    if (seedModes.has(log.audioMode)) boost += 0.3;
    if (boost > 0) {
      coMap.set(log.trackId, Math.min(2.0, (coMap.get(log.trackId) ?? 0) + boost));
    }
  }

  const seedAlbum = normalizeToken(seedTrack.album);

  const scored = others.map((candidate) => {
    let score = 0;

    if (shareArtistToken(seedTrack.artist, candidate.artist)) {
      score += 3.0;
    }

    const candAlbum = normalizeToken(candidate.album);
    if (seedAlbum && seedAlbum !== 'unknown album' && seedAlbum === candAlbum) {
      score += 2.0;
    }

    score += coMap.get(candidate.id) ?? 0;

    if (
      typeof seedTrack.bpm === 'number' &&
      typeof candidate.bpm === 'number' &&
      seedTrack.bpm > 0 &&
      candidate.bpm > 0
    ) {
      const bpmDiff = Math.abs(seedTrack.bpm - candidate.bpm);
      if (bpmDiff <= 15) {
        score += 1.5 * (1 - bpmDiff / 15);
      }
    }

    if (seedTrack.duration > 0 && candidate.duration > 0) {
      const durDiff = Math.abs(seedTrack.duration - candidate.duration);
      if (durDiff <= 45) {
        score += 0.8 * (1 - durDiff / 45);
      }
    }

    score += scoreTrackForContext(candidate, weightMap, context.audioMode, context.timeBucket);

    return {
      track: candidate,
      score: score + (Math.random() - 0.5) * 0.08,
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return [seedTrack, ...scored.map((s) => s.track)];
}
