import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDeduplicatedKeywordQuery,
  cleanTrackFilename,
  looksLikeMessyTitle,
  pickBestItunesMatch,
} from './metadataLookup.ts';

test('cleanTrackFilename extracts artist and strips download noise', () => {
  assert.deepEqual(
    cleanTrackFilename('01 - Daft_Punk_-_Instant_Crush_(Official Audio) [320kbps].mp3'),
    { artist: 'Daft Punk', title: 'Instant Crush' },
  );

  assert.deepEqual(
    cleanTrackFilename('Midnight City (Slowed + Reverb) yt1s.com.m4a'),
    { title: 'Midnight City' },
  );

  assert.deepEqual(
    cleanTrackFilename('Dilfek - Rito Riba - Play DMF (128k).mp3'),
    { artist: 'Dilfek', title: 'Rito Riba - Play DMF' },
  );
});

test('buildDeduplicatedKeywordQuery strips unbracketed Official Music Video and duplicates', () => {
  assert.equal(
    buildDeduplicatedKeywordQuery(
      'Asim Azhar',
      'Aarzu (with Asim Azhar) Official Music Video Asim Azhar, Noor, Khan, Madhurxo',
      5,
    ),
    'Asim Azhar Aarzu Noor Khan',
  );
});

test('looksLikeMessyTitle detects YouTube rips and messy artist tags', () => {
  assert.equal(
    looksLikeMessyTitle(
      'Dilfek - Rito Riba Siddhant Kaushal Arjun & Zahabiya Anshul Garg - Play DMF (128k)',
      'DILRUBA DILNASHEEN',
      'Unknown Album',
    ),
    true,
  );
  assert.equal(
    looksLikeMessyTitle(
      'Asim Azhar',
      'Aarzu (with Asim Azhar) Official Music Video Asim Azhar, Noor, Khan, Madhurxo',
      'Aarzu',
    ),
    true,
  );
  assert.equal(looksLikeMessyTitle('Dilruba Dilnasheen', 'Rito Riba', 'Dilfek - EP'), false);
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

test('pickBestItunesMatch resolves swapped/packed YouTube rip tags', () => {
  const rawTitle =
    'Dilfek - Rito Riba Siddhant Kaushal Arjun & Zahabiya Anshul Garg - Play DMF (128k)';
  const rawArtist = 'DILRUBA DILNASHEEN';
  const combined = `${rawArtist} ${cleanTrackFilename(rawTitle).title} ${cleanTrackFilename(rawTitle).artist ?? ''}`;

  const candidates = [
    {
      trackName: 'Makhmali',
      artistName: 'Rito Riba & Saaheal',
      collectionName: 'Dilfek - EP',
      trackTimeMillis: 179_627,
    },
    {
      trackName: 'Dilruba Dilnasheen',
      artistName: 'Rito Riba & Siddhant Kaushal',
      collectionName: 'Dilfek - EP',
      trackTimeMillis: 171_000,
    },
  ];

  const match = pickBestItunesMatch(candidates, rawTitle, rawArtist, 177, combined);
  assert.deepEqual(match, {
    title: 'Dilruba Dilnasheen',
    artist: 'Rito Riba & Siddhant Kaushal',
    album: 'Dilfek - EP',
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
