import { db, type LyricsCacheRecord, type TrackRecord } from '../db/db';

interface LrclibResponse {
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

function toCacheRecord(trackId: string, payload: LrclibResponse | null): LyricsCacheRecord {
  return {
    trackId,
    plainLyrics: payload?.plainLyrics?.trim() || undefined,
    syncedLyrics: payload?.syncedLyrics?.trim() || undefined,
    fetchedAt: Date.now(),
  };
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
      const record = toCacheRecord(track.id, data);
      await db.lyricsCache.put(record);
      return { record, source: 'network' };
    }

    if (res.status === 404) {
      // Fallback to search endpoint when exact duration/album didn't match
      const searchParams = new URLSearchParams({ track_name: track.title });
      if (track.artist && track.artist !== 'Unknown Artist') {
        searchParams.set('artist_name', track.artist);
      }

      const searchRes = await fetch(`${LRCLIB_BASE}/search?${searchParams.toString()}`, {
        signal: options.signal,
      });

      if (searchRes.ok) {
        const items = (await searchRes.json()) as LrclibResponse[];
        const best = items.find((item) => item.syncedLyrics || item.plainLyrics) ?? null;
        const record = toCacheRecord(track.id, best);
        await db.lyricsCache.put(record);
        return { record, source: 'network' };
      }
    }

    return { record: null, source: 'network' };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return { record: null, source: 'offline' };
  }
}
