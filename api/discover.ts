const DEEZER_API_BASE = 'https://api.deezer.com';
const ITUNES_SEARCH_URL = 'https://itunes.apple.com/search';

export interface DiscoverTrackItem {
  title: string;
  artist: string;
  album?: string;
  url?: string;
  sourceLabel?: string;
}

export interface DiscoverApiPayload {
  seedArtist: string;
  provider: 'deezer' | 'itunes';
  relatedArtists: string[];
  items: DiscoverTrackItem[];
}

interface DeezerArtist {
  id: number;
  name: string;
}

interface DeezerTrackRaw {
  id?: number;
  title?: string;
  link?: string;
  artist?: { name?: string };
  album?: { title?: string };
}

interface ItunesTrackRaw {
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  trackViewUrl?: string;
}

function jsonResponse(
  body: unknown,
  status: number,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  });
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getArtistCandidates(rawArtist: string): string[] {
  const full = rawArtist.trim();
  const primary = full.split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bx\b)\s*/i)[0]?.trim() ?? '';
  const candidates = [full];
  if (primary && primary.toLowerCase() !== full.toLowerCase()) {
    candidates.push(primary);
  }
  return candidates;
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T | null> {
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function findDeezerArtist(artist: string, signal?: AbortSignal): Promise<DeezerArtist | null> {
  for (const query of getArtistCandidates(artist)) {
    const data = await fetchJson<{ data?: DeezerArtist[] }>(
      `${DEEZER_API_BASE}/search/artist?q=${encodeURIComponent(query)}&limit=5`,
      signal,
    );
    const list = data?.data ?? [];
    if (list.length === 0) continue;

    const normalizedQuery = normalizeText(query);
    const exact = list.find((a) => normalizeText(a.name) === normalizedQuery);
    return exact ?? list[0];
  }
  return null;
}

function mapDeezerTracks(
  rawTracks: DeezerTrackRaw[],
  seedTitleNorm: string,
  seenKeys: Set<string>,
  sourceLabel: string,
): DiscoverTrackItem[] {
  const mapped: DiscoverTrackItem[] = [];
  for (const raw of rawTracks) {
    const title = typeof raw.title === 'string' ? raw.title.trim() : '';
    const artist = typeof raw.artist?.name === 'string' ? raw.artist.name.trim() : '';
    if (!title || !artist) continue;

    const titleNorm = normalizeText(title);
    const isSeedSong =
      Boolean(seedTitleNorm) &&
      (titleNorm === seedTitleNorm ||
        (seedTitleNorm.length >= 4 && titleNorm.startsWith(`${seedTitleNorm} `)));
    if (isSeedSong) {
      continue;
    }

    const dedupeKey = `${titleNorm}::${normalizeText(artist)}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const url =
      typeof raw.link === 'string' && raw.link.startsWith('https://')
        ? raw.link
        : typeof raw.id === 'number' && Number.isFinite(raw.id) && raw.id > 0
          ? `https://www.deezer.com/track/${raw.id}`
          : undefined;

    mapped.push({
      title,
      artist,
      album: typeof raw.album?.title === 'string' ? raw.album.title.trim() : undefined,
      url,
      sourceLabel,
    });
  }
  return mapped;
}

async function discoverViaDeezer(
  artist: string,
  title: string,
  limit: number,
  signal?: AbortSignal,
): Promise<DiscoverApiPayload | null> {
  const deezerArtist = await findDeezerArtist(artist, signal);
  if (!deezerArtist) return null;

  const [radioJson, relatedJson] = await Promise.all([
    fetchJson<{ data?: DeezerTrackRaw[] }>(
      `${DEEZER_API_BASE}/artist/${deezerArtist.id}/radio?limit=16`,
      signal,
    ),
    fetchJson<{ data?: DeezerArtist[] }>(
      `${DEEZER_API_BASE}/artist/${deezerArtist.id}/related?limit=6`,
      signal,
    ),
  ]);

  const related = relatedJson?.data ?? [];
  const seedTitleNorm = normalizeText(title);
  const seenKeys = new Set<string>();
  const items = mapDeezerTracks(
    radioJson?.data ?? [],
    seedTitleNorm,
    seenKeys,
    'Deezer Radio',
  );

  // Enrich with top tracks from related artists if radio returned few results.
  if (items.length < limit && related.length > 0) {
    const relatedTops = await Promise.all(
      related.slice(0, 3).map((rel) =>
        fetchJson<{ data?: DeezerTrackRaw[] }>(
          `${DEEZER_API_BASE}/artist/${rel.id}/top?limit=3`,
          signal,
        ),
      ),
    );
    for (const topJson of relatedTops) {
      items.push(
        ...mapDeezerTracks(topJson?.data ?? [], seedTitleNorm, seenKeys, 'Related Artist'),
      );
    }
  }

  if (items.length === 0) return null;

  return {
    seedArtist: deezerArtist.name,
    provider: 'deezer',
    relatedArtists: related.map((r) => r.name).filter(Boolean),
    items: items.slice(0, limit),
  };
}

async function discoverViaItunes(
  artist: string,
  title: string,
  limit: number,
  signal?: AbortSignal,
): Promise<DiscoverApiPayload | null> {
  const query = getArtistCandidates(artist).at(-1) ?? artist;
  const params = new URLSearchParams({
    term: query,
    media: 'music',
    entity: 'song',
    limit: String(Math.min(25, limit + 6)),
  });
  const data = await fetchJson<{ results?: ItunesTrackRaw[] }>(
    `${ITUNES_SEARCH_URL}?${params.toString()}`,
    signal,
  );
  const seedTitleNorm = normalizeText(title);
  const seenKeys = new Set<string>();
  const items: DiscoverTrackItem[] = [];

  for (const row of data?.results ?? []) {
    const trackTitle = typeof row.trackName === 'string' ? row.trackName.trim() : '';
    const trackArtist = typeof row.artistName === 'string' ? row.artistName.trim() : '';
    if (!trackTitle || !trackArtist) continue;

    const titleNorm = normalizeText(trackTitle);
    if (seedTitleNorm && titleNorm === seedTitleNorm) continue;

    const dedupeKey = `${titleNorm}::${normalizeText(trackArtist)}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    items.push({
      title: trackTitle,
      artist: trackArtist,
      album: typeof row.collectionName === 'string' ? row.collectionName.trim() : undefined,
      url:
        typeof row.trackViewUrl === 'string' && row.trackViewUrl.startsWith('https://')
          ? row.trackViewUrl
          : undefined,
      sourceLabel: 'iTunes Catalog',
    });
  }

  if (items.length === 0) return null;

  return {
    seedArtist: query,
    provider: 'itunes',
    relatedArtists: [],
    items: items.slice(0, limit),
  };
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const artist = url.searchParams.get('artist')?.trim() ?? '';
  const title = url.searchParams.get('title')?.trim() ?? '';
  if (!artist) {
    return jsonResponse({ error: 'Missing required artist parameter.' }, 400);
  }

  const rawLimit = Number(url.searchParams.get('limit') ?? '12');
  const limit = Number.isFinite(rawLimit) ? Math.min(20, Math.max(1, Math.round(rawLimit))) : 12;

  const deezerResult = await discoverViaDeezer(artist, title, limit, request.signal);
  if (deezerResult) {
    return jsonResponse(deezerResult, 200, {
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    });
  }

  const itunesResult = await discoverViaItunes(artist, title, limit, request.signal);
  if (itunesResult) {
    return jsonResponse(itunesResult, 200, {
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    });
  }

  return jsonResponse(
    {
      seedArtist: artist,
      provider: 'deezer',
      relatedArtists: [],
      items: [],
    } satisfies DiscoverApiPayload,
    200,
    { 'Cache-Control': 'no-store' },
  );
}
