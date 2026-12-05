import test from 'node:test';
import assert from 'node:assert/strict';
import type { ListeningLogRecord, TrackRecord } from '../db/db.ts';
import {
  buildListeningHeatmap,
  buildWrappedSummary,
  findSkipGraveyardCandidates,
  formatBytes,
  getTimeBucket,
} from './analytics.ts';

function makeTrack(id: string, title: string, sizeBytes: number): TrackRecord {
  return {
    id,
    title,
    artist: 'Artist A',
    album: 'Album A',
    duration: 200,
    mimeType: 'audio/mpeg',
    audioBlob: new Blob([new Uint8Array(sizeBytes)]),
    addedAt: 1,
  };
}

function makeLog(overrides: Partial<ListeningLogRecord>): ListeningLogRecord {
  return {
    id: crypto.randomUUID(),
    trackId: 't1',
    artist: 'Artist A',
    timestamp: new Date(2026, 5, 10, 23, 0, 0).getTime(),
    secondsPlayed: 180,
    completionRatio: 0.9,
    skippedEarly: false,
    seekForwardCount: 0,
    seekBackCount: 0,
    audioMode: 'normal',
    timeBucket: 'late_night',
    ...overrides,
  };
}

test('getTimeBucket maps local hours into four buckets', () => {
  assert.equal(getTimeBucket(new Date(2026, 0, 1, 8, 0)), 'morning');
  assert.equal(getTimeBucket(new Date(2026, 0, 1, 14, 0)), 'afternoon');
  assert.equal(getTimeBucket(new Date(2026, 0, 1, 19, 0)), 'evening');
  assert.equal(getTimeBucket(new Date(2026, 0, 1, 2, 0)), 'late_night');
});

test('buildListeningHeatmap computes streaks and intensity levels', () => {
  const end = new Date(2026, 5, 12, 12, 0, 0);
  const logs: ListeningLogRecord[] = [
    makeLog({ timestamp: new Date(2026, 5, 10, 20, 0).getTime(), secondsPlayed: 600 }),
    makeLog({ timestamp: new Date(2026, 5, 11, 20, 0).getTime(), secondsPlayed: 1800 }),
    makeLog({ timestamp: new Date(2026, 5, 12, 20, 0).getTime(), secondsPlayed: 3600 }),
  ];

  const heatmap = buildListeningHeatmap(logs, end, 4);
  assert.equal(heatmap.activeDays, 3);
  assert.equal(heatmap.currentStreak, 3);
  assert.equal(heatmap.longestStreak, 3);
  assert.equal(heatmap.totalSeconds, 6000);

  const flat = heatmap.weeks.flat();
  const peak = flat.find((d) => d.dateKey === '2026-06-12');
  assert.equal(peak?.level, 4);
});

test('findSkipGraveyardCandidates flags repeated early skips and spares loved tracks', () => {
  const tracks = [
    makeTrack('loved', 'Loved Song', 2048),
    makeTrack('skipped', 'Skipped Song', 4096),
  ];
  const logs: ListeningLogRecord[] = [
    makeLog({ trackId: 'loved', skippedEarly: false, completionRatio: 0.95 }),
    makeLog({ trackId: 'loved', skippedEarly: false, completionRatio: 0.9 }),
    makeLog({ trackId: 'skipped', skippedEarly: true, completionRatio: 0.05 }),
    makeLog({ trackId: 'skipped', skippedEarly: true, completionRatio: 0.08 }),
  ];

  const graveyard = findSkipGraveyardCandidates(tracks, logs);
  assert.equal(graveyard.length, 1);
  assert.equal(graveyard[0].track.id, 'skipped');
  assert.equal(graveyard[0].storageBytes, 4096);
  assert.equal(formatBytes(4096), '4.0 KB');
});

test('buildWrappedSummary aggregates yearly stats and persona', () => {
  const tracks = [makeTrack('t1', 'Midnight Echo', 1024)];
  const logs: ListeningLogRecord[] = [
    makeLog({
      trackId: 't1',
      artist: 'Artist A',
      secondsPlayed: 240,
      audioMode: 'slowed_reverb',
      timeBucket: 'late_night',
      seekBackCount: 2,
    }),
    makeLog({
      trackId: 't1',
      artist: 'Artist A',
      secondsPlayed: 180,
      audioMode: 'slowed_reverb',
      timeBucket: 'late_night',
      seekBackCount: 1,
    }),
  ];

  const wrapped = buildWrappedSummary(logs, tracks, 2026);
  assert.equal(wrapped.totalPlays, 2);
  assert.equal(wrapped.totalMinutes, 7);
  assert.equal(wrapped.slowedPercent, 100);
  assert.equal(wrapped.topTrack?.title, 'Midnight Echo');
  assert.equal(wrapped.totalRewinds, 3);
  assert.equal(wrapped.personaLabel, 'Slowed + Reverb Purist');
});
