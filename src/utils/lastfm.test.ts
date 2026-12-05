import test from 'node:test';
import assert from 'node:assert/strict';
import type { TrackRecord } from '../db/db.ts';
import { findMatchingLocalTrack, parseLastfmSimilarTracks } from './lastfm.ts';

test('parseLastfmSimilarTracks extracts tracks, artists, and rounded match percentage', () => {
  const payload = {
    similartracks: {
      track: [
        {
          name: 'Instant Crush',
          match: '0.847',
          url: 'https://www.last.fm/music/Daft+Punk/_/Instant+Crush',
          artist: { name: 'Daft Punk' },
        },
        {
          name: 'Midnight City',
          match: 0.62,
          artist: { name: 'M83' },
        },
      ],
    },
  };

  const parsed = parseLastfmSimilarTracks(payload);
  assert.deepEqual(parsed, [
    {
      title: 'Instant Crush',
      artist: 'Daft Punk',
      matchPercent: 85,
      url: 'https://www.last.fm/music/Daft+Punk/_/Instant+Crush',
    },
    {
      title: 'Midnight City',
      artist: 'M83',
      matchPercent: 62,
      url: undefined,
    },
  ]);
});

test('findMatchingLocalTrack matches local library tracks case-insensitively', () => {
  const localTracks: TrackRecord[] = [
    {
      id: 't1',
      title: 'Dilruba Dilnasheen',
      artist: 'Rito Riba & Siddhant Kaushal',
      album: 'Dilfek - EP',
      duration: 171,
      mimeType: 'audio/mpeg',
      audioBlob: new Blob(),
      addedAt: 1,
    },
  ];

  const found = findMatchingLocalTrack(
    { title: 'dilruba dilnasheen', artist: 'Rito Riba' },
    localTracks,
  );
  assert.equal(found?.id, 't1');

  const missed = findMatchingLocalTrack(
    { title: 'Other Song', artist: 'Rito Riba' },
    localTracks,
  );
  assert.equal(missed, undefined);
});
