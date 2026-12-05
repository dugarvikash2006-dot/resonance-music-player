import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  ListeningLogRecord,
  TasteWeightRecord,
  TrackRecord,
} from '../db/db.ts';
import {
  buildCuratedMixes,
  buildSmartShuffleQueue,
  buildVibeRadioQueue,
  computeBehavioralReward,
  emaUpdate,
} from './tasteMath.ts';

function makeTrack(
  id: string,
  artist: string,
  album = 'Album',
  bpm?: number,
  duration = 200,
): TrackRecord {
  return {
    id,
    title: `Title ${id}`,
    artist,
    album,
    duration,
    mimeType: 'audio/mpeg',
    audioBlob: new Blob(),
    bpm,
    addedAt: 1,
  };
}

test('emaUpdate and computeBehavioralReward compute exact rewards and EMA steps', () => {
  assert.equal(
    computeBehavioralReward({
      secondsPlayed: 8,
      completionRatio: 0.04,
      skippedEarly: true,
      seekForwardCount: 0,
      seekBackCount: 0,
    }),
    -1.0,
  );
  assert.equal(
    computeBehavioralReward(
      {
        secondsPlayed: 190,
        completionRatio: 0.95,
        skippedEarly: false,
        seekForwardCount: 0,
        seekBackCount: 1,
      },
      true,
    ),
    2.5,
  );

  // w_new = (1 - 0.15) * 0 + 0.15 * 1.0 = 0.15
  assert.ok(Math.abs(emaUpdate(0, 1.0, 0.15) - 0.15) < 1e-12);
  // w_new = 0.85 * 0.15 + 0.15 * (-1.0) = -0.0225
  assert.ok(Math.abs(emaUpdate(0.15, -1.0, 0.15) - -0.0225) < 1e-12);
});

test('buildSmartShuffleQueue anchors current track and prioritizes higher-scored tracks', () => {
  const tracks = Array.from({ length: 10 }, (_, i) => makeTrack(`t${i}`, `Artist ${i}`));
  const weights: TasteWeightRecord[] = [
    {
      id: 'track:t9::normal::evening',
      featureKey: 'track:t9',
      audioMode: 'normal',
      timeBucket: 'evening',
      weight: 1.5,
      updatedAt: 1,
    },
    {
      id: 'track:t1::normal::evening',
      featureKey: 'track:t1',
      audioMode: 'normal',
      timeBucket: 'evening',
      weight: -1.2,
      updatedAt: 1,
    },
  ];

  const queue = buildSmartShuffleQueue(
    tracks,
    weights,
    { audioMode: 'normal', timeBucket: 'evening' },
    't0',
  );

  assert.equal(queue[0].id, 't0');
  assert.equal(queue.length, 10);
  // t9 (strongest positive weight) should land near the front of the 85% slice
  const idx9 = queue.findIndex((t) => t.id === 't9');
  assert.ok(idx9 >= 1 && idx9 <= 3, `Expected t9 near top, got index ${idx9}`);
});

test('buildCuratedMixes populates On Repeat, Forgotten Favorites, and Late Night Mix', () => {
  const now = Date.UTC(2026, 11, 5, 22, 0, 0);
  const tRepeat = makeTrack('rep', 'Artist R');
  const tOldFav = makeTrack('old', 'Artist O');
  const tNight = makeTrack('night', 'Artist N');

  const logs: ListeningLogRecord[] = [
    {
      id: 'l1',
      trackId: 'rep',
      artist: 'Artist R',
      timestamp: now - 3600_000,
      secondsPlayed: 190,
      completionRatio: 0.95,
      skippedEarly: false,
      seekForwardCount: 0,
      seekBackCount: 1,
      audioMode: 'normal',
      timeBucket: 'evening',
    },
    {
      id: 'l2',
      trackId: 'old',
      artist: 'Artist O',
      timestamp: now - 20 * 86_400_000,
      secondsPlayed: 185,
      completionRatio: 0.92,
      skippedEarly: false,
      seekForwardCount: 0,
      seekBackCount: 0,
      audioMode: 'normal',
      timeBucket: 'afternoon',
    },
    {
      id: 'l3',
      trackId: 'night',
      artist: 'Artist N',
      timestamp: now - 2 * 86_400_000,
      secondsPlayed: 200,
      completionRatio: 0.98,
      skippedEarly: false,
      seekForwardCount: 0,
      seekBackCount: 0,
      audioMode: 'slowed_reverb',
      timeBucket: 'late_night',
    },
  ];

  const mixes = buildCuratedMixes([tRepeat, tOldFav, tNight], logs, [], now);
  assert.equal(mixes.length, 3);
  assert.equal(mixes[0].tracks[0].id, 'rep');
  assert.equal(mixes[1].tracks[0].id, 'old');
  assert.equal(mixes[2].tracks[0].id, 'night');
});

test('buildVibeRadioQueue places seed first and ranks same artist/BPM higher', () => {
  const seed = makeTrack('seed', 'Rito Riba', 'Dilfek - EP', 100, 180);
  const sameArtist = makeTrack('same', 'Rito Riba & Saaheal', 'Dilfek - EP', 102, 182);
  const distant = makeTrack('far', 'Someone Else', 'Other', 150, 340);

  const radio = buildVibeRadioQueue(
    seed,
    [distant, seed, sameArtist],
    [],
    [],
    { audioMode: 'normal', timeBucket: 'evening' },
  );

  assert.equal(radio[0].id, 'seed');
  assert.equal(radio[1].id, 'same');
  assert.equal(radio[2].id, 'far');
});
