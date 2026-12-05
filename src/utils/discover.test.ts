import test from 'node:test';
import assert from 'node:assert/strict';
import type { TrackRecord } from '../db/db.ts';
import { GET as handleDiscoverGet } from '../../api/discover.ts';
import {
  findMatchingLocalTrack,
  parseDiscoveryPayload,
  parseItunesDiscoveryFallback,
} from './discover.ts';

test('parseDiscoveryPayload extracts items, related artists, and provider safely', () => {
  const payload = {
    seedArtist: 'Asim Azhar',
    provider: 'deezer',
    relatedArtists: ['Hasan Raheem', 'Bayaan', ''],
    items: [
      {
        title: 'Shikayat',
        artist: 'AUR',
        album: 'Shikayat',
        url: 'https://www.deezer.com/track/123',
        sourceLabel: 'Deezer Radio',
      },
      {
        title: 'Bad URL Item',
        artist: 'Test Artist',
        url: 'javascript:alert(1)',
      },
    ],
  };

  const parsed = parseDiscoveryPayload(payload);
  assert.equal(parsed.provider, 'deezer');
  assert.deepEqual(parsed.relatedArtists, ['Hasan Raheem', 'Bayaan']);
  assert.deepEqual(parsed.items, [
    {
      title: 'Shikayat',
      artist: 'AUR',
      album: 'Shikayat',
      url: 'https://www.deezer.com/track/123',
      sourceLabel: 'Deezer Radio',
    },
    {
      title: 'Bad URL Item',
      artist: 'Test Artist',
      album: undefined,
      url: undefined,
      sourceLabel: undefined,
    },
  ]);
});

test('parseItunesDiscoveryFallback deduplicates tracks and excludes the seed song', () => {
  const payload = {
    results: [
      {
        trackName: 'Aarzu',
        artistName: 'Asim Azhar',
        collectionName: 'Aarzu',
        trackViewUrl: 'https://music.apple.com/track/1',
      },
      {
        trackName: 'Jo Tu Na Mila',
        artistName: 'Asim Azhar',
        collectionName: 'Single',
        trackViewUrl: 'https://music.apple.com/track/2',
      },
      {
        trackName: 'Jo Tu Na Mila',
        artistName: 'Asim Azhar',
        collectionName: 'Duplicate',
        trackViewUrl: 'https://music.apple.com/track/3',
      },
    ],
  };

  const items = parseItunesDiscoveryFallback(payload, 'Aarzu');
  assert.deepEqual(items, [
    {
      title: 'Jo Tu Na Mila',
      artist: 'Asim Azhar',
      album: 'Single',
      url: 'https://music.apple.com/track/2',
      sourceLabel: 'iTunes Catalog',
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

test('api/discover GET returns 400 without artist and maps Deezer radio + related artists', async () => {
  const missingRes = await handleDiscoverGet(new Request('http://localhost/api/discover'));
  assert.equal(missingRes.status, 400);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes('/search/artist')) {
      return new Response(JSON.stringify({ data: [{ id: 10, name: 'Asim Azhar' }] }));
    }
    if (url.includes('/artist/10/radio')) {
      return new Response(
        JSON.stringify({
          data: [
            { id: 1, title: 'Aarzu (with Asim Azhar)', artist: { name: 'Asim Azhar' } },
            { id: 2, title: 'Shikayat', artist: { name: 'AUR' }, album: { title: 'Shikayat' } },
          ],
        }),
      );
    }
    if (url.includes('/artist/10/related')) {
      return new Response(JSON.stringify({ data: [{ id: 20, name: 'Hasan Raheem' }] }));
    }
    if (url.includes('/artist/20/top')) {
      return new Response(
        JSON.stringify({
          data: [{ id: 3, title: 'Joona', artist: { name: 'Hasan Raheem' } }],
        }),
      );
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;

  try {
    const res = await handleDiscoverGet(
      new Request('http://localhost/api/discover?artist=Asim%20Azhar&title=Aarzu&limit=5'),
    );
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      provider: string;
      relatedArtists: string[];
      items: Array<{ title: string; artist: string }>;
    };
    assert.equal(body.provider, 'deezer');
    assert.deepEqual(body.relatedArtists, ['Hasan Raheem']);
    assert.deepEqual(
      body.items.map((item) => `${item.title} - ${item.artist}`),
      ['Shikayat - AUR', 'Joona - Hasan Raheem'],
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
