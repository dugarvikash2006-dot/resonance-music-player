import type { TrackRecord } from '../db/db';

export interface SimilarTrackSuggestion {
  title: string;
  artist: string;
  matchPercent: number;
  url?: string;
}

export interface LastfmDiscoveryResult {
  items: SimilarTrackSuggestion[];
  source: 'cache' | 'network' | 'offline' | 'unconfigured';
  error?: string;
}

const CACHE_STORAGE_KEY = 'resonance.lastfm.cache.v1';
const LOCAL_API_KEY_STORAGE = 'resonance.lastfm.apikey';
const MAX_CACHED_QUERIES = 30;

interface CachedEntry {
  key: string;
  items: SimilarTrackSuggestion[];
  fetchedAt: number;
}

function normalizeKeyPart(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildCacheKey(artist: string, title: string): string {
  return `${normalizeKeyPart(artist)}::${normalizeKeyPart(title)}`;
}

export function parseLastfmSimilarTracks(payload: unknown): SimilarTrackSuggestion[] {
  if (typeof payload !== 'object' || payload === null) return [];
  const root = payload as Record<string, unknown>;
  const similar = root.similartracks;
  if (typeof similar !== 'object' || similar === null) return [];

  const rawList = (similar as Record<string, unknown>).track;
  const entries = Array.isArray(rawList) ? rawList : rawList ? [rawList] : [];

  const results: SimilarTrackSuggestion[] = [];
  for (const entry of entries) {
    if (typeof entry !== 'object' || entry === null) continue;
    const item = entry as Record<string, unknown>;
    const title = typeof item.name === 'string' ? item.name.trim() : '';
    const artistObj = item.artist;
    const artist =
      typeof artistObj === 'object' &&
      artistObj !== null &&
      typeof (artistObj as Record<string, unknown>).name === 'string'
        ? ((artistObj as Record<string, unknown>).name as string).trim()
        : typeof item.artist === 'string'
          ? item.artist.trim()
          : '';

    if (!title || !artist) continue;

    const rawMatch = Number(item.match ?? 0);
    const matchPercent = Number.isFinite(rawMatch)
      ? Math.round(Math.min(1, Math.max(0, rawMatch)) * 100)
      : 0;
    const url = typeof item.url === 'string' ? item.url : undefined;

    results.push({ title, artist, matchPercent, url });
  }

  return results;
}

export function findMatchingLocalTrack(
  suggestion: Pick<SimilarTrackSuggestion, 'title' | 'artist'>,
  tracks: readonly TrackRecord[],
): TrackRecord | undefined {
  const targetTitle = normalizeKeyPart(suggestion.title);
  const targetArtist = normalizeKeyPart(suggestion.artist);
  if (!targetTitle) return undefined;

  return tracks.find((t) => {
    const localTitle = normalizeKeyPart(t.title);
    const localArtist = normalizeKeyPart(t.artist);
    return (
      localTitle === targetTitle &&
      (!targetArtist || localArtist.includes(targetArtist) || targetArtist.includes(localArtist))
    );
  });
}

function readCache(): CachedEntry[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CachedEntry[]) : [];
  } catch {
    return [];
  }
}

function writeCache(key: string, items: SimilarTrackSuggestion[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const existing = readCache().filter((entry) => entry.key !== key);
    existing.unshift({ key, items, fetchedAt: Date.now() });
    window.localStorage.setItem(
      CACHE_STORAGE_KEY,
      JSON.stringify(existing.slice(0, MAX_CACHED_QUERIES)),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function getSavedLastfmApiKey(): string {
  if (typeof window === 'undefined' || !window.localStorage) return '';
  try {
    return window.localStorage.getItem(LOCAL_API_KEY_STORAGE) ?? '';
  } catch {
    return '';
  }
}

export function saveLastfmApiKey(key: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const trimmed = key.trim();
    if (trimmed) {
      window.localStorage.setItem(LOCAL_API_KEY_STORAGE, trimmed);
    } else {
      window.localStorage.removeItem(LOCAL_API_KEY_STORAGE);
    }
  } catch {
    // Ignore storage errors
  }
}

export async function discoverSimilarTracks(
  track: TrackRecord,
  options: { forceRefresh?: boolean; signal?: AbortSignal } = {},
): Promise<LastfmDiscoveryResult> {
  if (!track.artist || track.artist === 'Unknown Artist') {
    return {
      items: [],
      source: 'unconfigured',
      error: 'Track artist is unknown. Sync metadata first to discover similar songs.',
    };
  }

  const cacheKey = buildCacheKey(track.artist, track.title);
  if (!options.forceRefresh) {
    const cached = readCache().find((entry) => entry.key === cacheKey);
    if (cached) {
      return { items: cached.items, source: 'cache' };
    }
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { items: [], source: 'offline' };
  }

  const proxyParams = new URLSearchParams({
    method: 'track.getSimilar',
    artist: track.artist,
    track: track.title,
    limit: '12',
  });

  try {
    const proxyRes = await fetch(`/api/lastfm?${proxyParams.toString()}`, {
      signal: options.signal,
    });
    const contentType = proxyRes.headers.get('content-type') ?? '';

    if (proxyRes.ok && contentType.includes('application/json')) {
      const json = (await proxyRes.json()) as unknown;
      const items = parseLastfmSimilarTracks(json);
      writeCache(cacheKey, items);
      return { items, source: 'network' };
    }

    // In local Vite dev (/api returns 404/HTML) or when LASTFM_API_KEY isn't on server (501),
    // use optional user-provided local Last.fm API key if present.
    const localKey = getSavedLastfmApiKey();
    if (localKey) {
      const directParams = new URLSearchParams({
        method: 'track.getSimilar',
        artist: track.artist,
        track: track.title,
        autocorrect: '1',
        limit: '12',
        api_key: localKey,
        format: 'json',
      });
      const directRes = await fetch(
        `https://ws.audioscrobbler.com/2.0/?${directParams.toString()}`,
        { signal: options.signal },
      );
      if (directRes.ok) {
        const json = (await directRes.json()) as unknown;
        const items = parseLastfmSimilarTracks(json);
        writeCache(cacheKey, items);
        return { items, source: 'network' };
      }
    }

    if (proxyRes.status === 501 || proxyRes.status === 404 || !contentType.includes('json')) {
      return {
        items: [],
        source: 'unconfigured',
        error:
          'Configure LASTFM_API_KEY in Vercel (or enter a free Last.fm API key below for local dev).',
      };
    }

    return {
      items: [],
      source: 'network',
      error: `Last.fm proxy returned HTTP ${proxyRes.status}.`,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return { items: [], source: 'offline' };
  }
}
