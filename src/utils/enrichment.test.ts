import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanTrackFilename, pickBestItunesMatch } from './metadataLookup.ts';

test('cleanTrackFilename extracts artist and strips download noise', () => {
  assert.deepEqual(
    cleanTrackFilename('01 - Daft_Punk_-_Instant_Crush_(Official Audio) [320kbps].mp3'),
    { artist: 'Daft Punk', title: 'Instant Crush' },
  );

  assert.deepEqual(
    cleanTrackFilename('Midnight City (Slowed + Reverb) yt1s.com.m4a'),
    { title: 'Midnight City' },
  );
});

test('pickBestItunesMatch selects closest duration and token match', () => {
  const candidates = [
    {
      trackName: 'Blinding Lights (Live)',
      artistName: 'Cover Band',
      collectionName: 'Live Tribute',
      trackTimeMillis: 260_000,
    },
    {
      trackName: 'Blinding Lights',
      artistName: 'The Weeknd',
      collectionName: 'After Hours',
      trackTimeMillis: 200_000,
    },
  ];

  const match = pickBestItunesMatch(candidates, 'Blinding Lights', 'The Weeknd', 201);
  assert.deepEqual(match, {
    title: 'Blinding Lights',
    artist: 'The Weeknd',
    album: 'After Hours',
  });
});

test('pickBestItunesMatch rejects unrelated results', () => {
  const match = pickBestItunesMatch(
    [{ trackName: 'Completely Different Song', artistName: 'Nobody', trackTimeMillis: 180_000 }],
    'Instant Crush',
    undefined,
    337,
  );
  assert.equal(match, null);
});
