import type { TrackRecord } from '../db/db';
import { normalizeLookupText } from './metadataLookup.ts';

export interface SimilarTrackSuggestion {
  title: string;
  artist: string;
  album?: string;
  url?: string;
  sourceLabel?: string;
}

export interface DiscoveryResult {
  items: SimilarTrackSuggestion[];
  relatedArtists: string[];
  provider?: 'deezer' | 'itunes';
  source: 'cache' | 'network' | 'offline' | 'missing_artist';
  error?: string;
}

const CACHE_STORAGE_KEY = 'resonance.discover.cache.v1';
const MAX_CACHED_QUERIES = 30;
const ITUNES_SEARCH_URL = 'https://itunes.apple.com/search';

interface CachedDiscoveryEntry {
  key: string;
  items: SimilarTrackSuggestion[];
  relatedArtists: string[];
  provider?: 'deezer' | 'itunes';
  fetchedAt: number;
}

function buildCacheKey(artist: string, title: string): string {
  return `${normalizeLookupText(artist)}::${normalizeLookupText(title)}`;
}

export function parseDiscoveryPayload(payload: unknown): {
  items: SimilarTrackSuggestion[];
  relatedArtists: string[];
  provider?: 'deezer' | 'itunes';
} {
  if (typeof payload !== 'object' || payload === null) {
    return { items: [], relatedArtists: [] };
  }
  const root = payload as Record<string, unknown>;
  const rawItems = Array.isArray(root.items) ? root.items : [];
  const items: SimilarTrackSuggestion[] = [];

  for (const entry of rawItems) {
    if (typeof entry !== 'object' || entry === null) continue;
    const item = entry as Record<string, unknown>;
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    const artist = typeof item.artist === 'string' ? item.artist.trim() : '';
    if (!title || !artist) continue;

    items.push({
      title,
      artist,
      album: typeof item.album === 'string' && item.album.trim() ? item.album.trim() : undefined,
      url:
        typeof item.url === 'string' &&
        (item.url.startsWith('https://') || item.url.startsWith('http://'))
          ? item.url
          : undefined,
      sourceLabel:
        typeof item.sourceLabel === 'string' && item.sourceLabel.trim()
          ? item.sourceLabel.trim()
          : undefined,
    });
  }

  const relatedArtists = Array.isArray(root.relatedArtists)
    ? root.relatedArtists
        .filter((name): name is string => typeof name === 'string' && name.trim().length > 0)
        .map((name) => name.trim())
    : [];

  const provider =
    root.provider === 'deezer' || root.provider === 'itunes' ? root.provider : undefined;

  return { items, relatedArtists, provider };
}

export function parseItunesDiscoveryFallback(
  payload: unknown,
  seedTitle: string,
): SimilarTrackSuggestion[] {
  if (typeof payload !== 'object' || payload === null) return [];
  const rawResults = (payload as Record<string, unknown>).results;
  if (!Array.isArray(rawResults)) return [];

  const seedTitleNorm = normalizeLookupText(seedTitle);
  const seen = new Set<string>();
  const items: SimilarTrackSuggestion[] = [];

  for (const entry of rawResults) {
    if (typeof entry !== 'object' || entry === null) continue;
    const row = entry as Record<string, unknown>;
    const title = typeof row.trackName === 'string' ? row.trackName.trim() : '';
    const artist = typeof row.artistName === 'string' ? row.artistName.trim() : '';
    if (!title || !artist) continue;

    const titleNorm = normalizeLookupText(title);
    if (seedTitleNorm && titleNorm === seedTitleNorm) continue;

    const key = `${titleNorm}::${normalizeLookupText(artist)}`;
    if (seen.has(key)) continue;
    seen.add(key);

    items.push({
      title,
      artist,
      album:
        typeof row.collectionName === 'string' && row.collectionName.trim()
          ? row.collectionName.trim()
          : undefined,
      url:
        typeof row.trackViewUrl === 'string' && row.trackViewUrl.startsWith('https://')
          ? row.trackViewUrl
          : undefined,
      sourceLabel: 'iTunes Catalog',
    });
  }

  return items.slice(0, 12);
}

export function findMatchingLocalTrack(
  suggestion: Pick<SimilarTrackSuggestion, 'title' | 'artist'>,
  tracks: readonly TrackRecord[],
): TrackRecord | undefined {
  const targetTitle = normalizeLookupText(suggestion.title);
  const targetArtist = normalizeLookupText(suggestion.artist);
  if (!targetTitle) return undefined;

  return tracks.find((t) => {
    const localTitle = normalizeLookupText(t.title);
    const localArtist = normalizeLookupText(t.artist);
    return (
      localTitle === targetTitle &&
      (!targetArtist || localArtist.includes(targetArtist) || targetArtist.includes(localArtist))
    );
  });
}

function readCache(): CachedDiscoveryEntry[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CachedDiscoveryEntry[]) : [];
  } catch {
    return [];
  }
}

function writeCache(
  key: string,
  payload: {
    items: SimilarTrackSuggestion[];
    relatedArtists: string[];
    provider?: 'deezer' | 'itunes';
  },
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const existing = readCache().filter((entry) => entry.key !== key);
    existing.unshift({
      key,
      items: payload.items,
      relatedArtists: payload.relatedArtists,
      provider: payload.provider,
      fetchedAt: Date.now(),
    });
    window.localStorage.setItem(
      CACHE_STORAGE_KEY,
      JSON.stringify(existing.slice(0, MAX_CACHED_QUERIES)),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export async function discoverSimilarTracks(
  track: TrackRecord,
  options: { forceRefresh?: boolean; signal?: AbortSignal } = {},
): Promise<DiscoveryResult> {
  if (!track.artist || track.artist === 'Unknown Artist') {
    return {
      items: [],
      relatedArtists: [],
      source: 'missing_artist',
      error: 'Track artist is unknown. Sync metadata first to discover similar songs.',
    };
  }

  const cacheKey = buildCacheKey(track.artist, track.title);
  if (!options.forceRefresh) {
    const cached = readCache().find((entry) => entry.key === cacheKey);
    if (cached) {
      return {
        items: cached.items,
        relatedArtists: cached.relatedArtists ?? [],
        provider: cached.provider,
        source: 'cache',
      };
    }
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { items: [], relatedArtists: [], source: 'offline' };
  }

  const params = new URLSearchParams({
    artist: track.artist,
    title: track.title,
    limit: '12',
  });

  try {
    const proxyRes = await fetch(`/api/discover?${params.toString()}`, {
      signal: options.signal,
    });
    const contentType = proxyRes.headers.get('content-type') ?? '';

    if (proxyRes.ok && contentType.includes('application/json')) {
      const json = (await proxyRes.json()) as unknown;
      const parsed = parseDiscoveryPayload(json);
      if (parsed.items.length > 0) {
        writeCache(cacheKey, parsed);
        return { ...parsed, source: 'network' };
      }
    }

    // Fallback to CORS-enabled iTunes Search directly in the browser (e.g. vite preview,
    // empty Deezer match, or sandboxed dev server without outbound upstream access).
    const primaryArtist =
      track.artist.split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bx\b)\s*/i)[0]?.trim() ||
      track.artist;
    const itunesParams = new URLSearchParams({
      term: primaryArtist,
      media: 'music',
      entity: 'song',
      limit: '16',
    });
    const itunesRes = await fetch(`${ITUNES_SEARCH_URL}?${itunesParams.toString()}`, {
      signal: options.signal,
    });
    if (itunesRes.ok) {
      const json = (await itunesRes.json()) as unknown;
      const items = parseItunesDiscoveryFallback(json, track.title);
      const fallback = { items, relatedArtists: [], provider: 'itunes' as const };
      if (items.length > 0) {
        writeCache(cacheKey, fallback);
      }
      return { ...fallback, source: 'network' };
    }

    return {
      items: [],
      relatedArtists: [],
      source: 'network',
      error: `Discovery service returned HTTP ${proxyRes.status}.`,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return { items: [], relatedArtists: [], source: 'offline' };
  }
}
