import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAndValidateBackup } from './backupValidation.ts';

test('parseAndValidateBackup accepts valid backup and builds missing tasteWeight id', () => {
  const json = JSON.stringify({
    schemaVersion: 1,
    exportedAt: '2026-12-05T12:00:00.000Z',
    app: 'adaptive-music-player',
    data: {
      playlists: [
        { id: 'p1', name: 'Focus', trackIds: ['t1'], createdAt: 10, updatedAt: 20 },
      ],
      listeningLogs: [
        {
          id: 'l1',
          trackId: 't1',
          artist: 'Artist',
          timestamp: 1000,
          secondsPlayed: 120,
          completionRatio: 0.85,
          skippedEarly: false,
          seekForwardCount: 0,
          seekBackCount: 1,
          audioMode: 'normal',
          timeBucket: 'evening',
        },
      ],
      tasteWeights: [
        {
          featureKey: 'artist:Artist',
          audioMode: 'normal',
          timeBucket: 'evening',
          weight: 0.42,
          updatedAt: 1000,
        },
      ],
    },
  });

  const parsed = parseAndValidateBackup(json);
  assert.equal(parsed.data.playlists.length, 1);
  assert.equal(parsed.data.listeningLogs[0].completionRatio, 0.85);
  assert.equal(parsed.data.tasteWeights[0].id, 'artist:Artist::normal::evening');
});

test('parseAndValidateBackup rejects malformed JSON, bad version, and negative telemetry', () => {
  assert.throws(() => parseAndValidateBackup('{bad'), /not valid JSON/);
  assert.throws(
    () => parseAndValidateBackup(JSON.stringify({ schemaVersion: 2, data: {} })),
    /Unsupported backup schema version/,
  );
  assert.throws(
    () =>
      parseAndValidateBackup(
        JSON.stringify({
          schemaVersion: 1,
          data: {
            playlists: [],
            tasteWeights: [],
            listeningLogs: [
              {
                id: 'l1',
                trackId: 't1',
                artist: 'A',
                timestamp: 1000,
                secondsPlayed: -5,
                completionRatio: 0.5,
                skippedEarly: false,
                seekForwardCount: 0,
                seekBackCount: 0,
                audioMode: 'normal',
                timeBucket: 'morning',
              },
            ],
          },
        }),
      ),
    /invalid telemetry metrics/,
  );
});
