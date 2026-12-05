import { db, type LyricsCacheRecord, type TrackRecord } from '../db/db';
import { localizeLyricsText } from './lyricsTransform';
import {
  buildDeduplicatedKeywordQuery,
  cleanTrackFilename,
  stripNoiseText,
} from './metadataLookup';

interface LrclibResponse {
  trackName?: string | null;
  artistName?: string | null;
  duration?: number | null;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

const LRCLIB_BASE = 'https://lrclib.net/api';

function buildSearchParams(track: TrackRecord): URLSearchParams {
  const params = new URLSearchParams({
    track_name: track.title,
  });
  if (track.artist && track.artist !== 'Unknown Artist') {
    params.set('artist_name', track.artist);
  }
  if (track.album && track.album !== 'Unknown Album') {
    params.set('album_name', track.album);
  }
  if (track.duration > 0) {
    params.set('duration', String(Math.round(track.duration)));
  }
  return params;
}

async function toLocalizedCacheRecord(
  trackId: string,
  payload: LrclibResponse | null,
  signal?: AbortSignal,
): Promise<LyricsCacheRecord> {
  const plainRaw = payload?.plainLyrics?.trim() || undefined;
  const syncedRaw = payload?.syncedLyrics?.trim() || undefined;

  if (!plainRaw && !syncedRaw) {
    return { trackId, fetchedAt: Date.now() };
  }

  const localized = await localizeLyricsText(
    { syncedLyrics: syncedRaw, plainLyrics: plainRaw },
    signal,
  );

  return {
    trackId,
    plainLyrics: localized.plainLyrics,
    syncedLyrics: localized.syncedLyrics,
    fetchedAt: Date.now(),
  };
}

function primaryArtist(artist: string): string {
  if (!artist || artist === 'Unknown Artist') return '';
  return stripNoiseText(artist).split(/\s*(?:&|,|feat\.?|ft\.?|x)\s*/i)[0].trim();
}

function pickBestLrclibItem(
  items: readonly LrclibResponse[],
  durationSec: number,
): LrclibResponse | null {
  const withText = items.filter((item) => item.syncedLyrics || item.plainLyrics);
  if (withText.length === 0) return null;

  const scored = withText.map((item) => {
    const hasSynced = Boolean(item.syncedLyrics);
    const durDiff =
      durationSec > 0 && typeof item.duration === 'number'
        ? Math.abs(item.duration - durationSec)
        : 0;
    const withinDuration = durationSec <= 0 || durDiff <= 45;
    return { item, hasSynced, durDiff, withinDuration };
  });

  const valid = scored.filter((s) => s.withinDuration);
  const pool = valid.length > 0 ? valid : scored;
  pool.sort((a, b) => {
    if (a.hasSynced !== b.hasSynced) return a.hasSynced ? -1 : 1;
    return a.durDiff - b.durDiff;
  });

  return pool[0]?.item ?? null;
}

async function queryLrclibQ(
  q: string,
  durationSec: number,
  signal?: AbortSignal,
): Promise<LrclibResponse | null> {
  if (!q.trim()) return null;
  const res = await fetch(
    `${LRCLIB_BASE}/search?${new URLSearchParams({ q }).toString()}`,
    { signal },
  );
  if (!res.ok) return null;
  const items = (await res.json()) as LrclibResponse[];
  return pickBestLrclibItem(items, durationSec);
}

export async function getLyricsForTrack(
  track: TrackRecord,
  options: { forceRefresh?: boolean; signal?: AbortSignal } = {},
): Promise<{ record: LyricsCacheRecord | null; source: 'cache' | 'network' | 'offline' }> {
  if (!options.forceRefresh) {
    const cached = await db.lyricsCache.get(track.id);
    if (cached) {
      return { record: cached, source: 'cache' };
    }
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { record: null, source: 'offline' };
  }

  const params = buildSearchParams(track);

  try {
    const res = await fetch(`${LRCLIB_BASE}/get?${params.toString()}`, {
      signal: options.signal,
    });

    if (res.ok) {
      const data = (await res.json()) as LrclibResponse;
      const record = await toLocalizedCacheRecord(track.id, data, options.signal);
      await db.lyricsCache.put(record);
      return { record, source: 'network' };
    }

    if (res.status === 404) {
      const cleaned = cleanTrackFilename(track.title);
      const leadArtist = primaryArtist(track.artist);

      // Fallback 1: structured search with cleaned title & primary artist
      const searchParams = new URLSearchParams({ track_name: cleaned.title || track.title });
      if (leadArtist) {
        searchParams.set('artist_name', leadArtist);
      }
      const searchRes = await fetch(`${LRCLIB_BASE}/search?${searchParams.toString()}`, {
        signal: options.signal,
      });

      let best: LrclibResponse | null = null;
      if (searchRes.ok) {
        const items = (await searchRes.json()) as LrclibResponse[];
        best = pickBestLrclibItem(items, track.duration);
      }

      // Fallback 2: deduplicated free-text q= search (5 words, then 3 words)
      if (!best) {
        const q5 = buildDeduplicatedKeywordQuery(track.title, track.artist, 5);
        best = await queryLrclibQ(q5, track.duration, options.signal);
      }
      if (!best) {
        const q3 = buildDeduplicatedKeywordQuery(track.title, track.artist, 3);
        best = await queryLrclibQ(q3, track.duration, options.signal);
      }

      const record = await toLocalizedCacheRecord(track.id, best, options.signal);
      await db.lyricsCache.put(record);
      return { record, source: 'network' };
    }

    return { record: null, source: 'network' };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return { record: null, source: 'offline' };
  }
}
