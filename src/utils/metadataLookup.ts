export interface ParsedFilename {
  title: string;
  artist?: string;
}

export interface LookupTrackMetadata {
  title: string;
  artist: string;
  album: string;
}

export interface ItunesSongItem {
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  trackTimeMillis?: number;
}

interface MusicBrainzRecording {
  title?: string;
  length?: number;
  'artist-credit'?: Array<{ name?: string }>;
  releases?: Array<{ title?: string }>;
}

const NOISE_BRACKET_RE =
  /[\(\[\{][^\)\]\}]*(official|audio|video|lyric|lyrics|hd|hq|4k|\d{2,4}\s*k(?:bps)?|mp3|m4a|flac|slowed|reverb|bass\s*boosted|visualizer|explicit|clean|remaster(?:ed)?|live)[^\)\]\}]*[\)\]\}]/gi;
const LEADING_TRACK_NUM_RE = /^\d{1,3}\s*[._-]\s*/;
const EXTENSION_RE = /\.(m4a|mp3|mp4|aac|wav|flac|ogg|webm)$/i;
const URL_SITE_RE = /\b(?:www\.)?[a-z0-9-]+\.(?:com|net|org|io|to|cc|co)\b/gi;
const SPLIT_DASH_RE = /\s+[-–—]\s+/;

export function normalizeLookupText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getTokens(value: string): Set<string> {
  return new Set(normalizeLookupText(value).split(' ').filter(Boolean));
}

function tokenOverlapScore(a: string, b: string): number {
  const tokensA = getTokens(a);
  const tokensB = getTokens(b);
  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let matches = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) matches += 1;
  }
  return matches / Math.max(tokensA.size, tokensB.size);
}

/**
 * Fraction of `target` tokens that appear anywhere in `haystack`.
 * Handles YouTube-style titles packed with EP, multiple artists, and label names.
 */
function tokenCoverageScore(target: string, haystack: string): number {
  const targetTokens = getTokens(target);
  const hayTokens = getTokens(haystack);
  if (targetTokens.size === 0 || hayTokens.size === 0) return 0;

  let matches = 0;
  for (const t of targetTokens) {
    if (hayTokens.has(t)) matches += 1;
  }
  return matches / targetTokens.size;
}

export function looksLikeMessyTitle(title: string, artist: string, album: string): boolean {
  if (!artist || artist === 'Unknown Artist' || !album || album === 'Unknown Album') {
    return true;
  }
  NOISE_BRACKET_RE.lastIndex = 0;
  if (NOISE_BRACKET_RE.test(title)) return true;
  if (SPLIT_DASH_RE.test(title)) return true;
  if (title.split(/\s+/).length > 7) return true;
  return false;
}

/**
 * Strips common ripper/download noise from a track title or filename
 * and extracts `artist - title` when separated cleanly.
 */
export function cleanTrackFilename(rawTitle: string): ParsedFilename {
  let cleaned = rawTitle
    .replace(EXTENSION_RE, '')
    .replace(URL_SITE_RE, ' ')
    .replace(/_/g, ' ')
    .replace(NOISE_BRACKET_RE, ' ')
    .replace(LEADING_TRACK_NUM_RE, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return { title: rawTitle.trim() };
  }

  const dashParts = cleaned.split(SPLIT_DASH_RE);
  if (dashParts.length >= 2) {
    const artist = dashParts[0].trim();
    const title = dashParts.slice(1).join(' - ').trim();
    if (artist.length > 0 && title.length > 0) {
      return { artist, title };
    }
  }

  return { title: cleaned };
}

export function pickBestItunesMatch(
  items: readonly ItunesSongItem[],
  queryTitle: string,
  queryArtist: string | undefined,
  targetDurationSec: number,
  rawCombinedContext?: string,
): LookupTrackMetadata | null {
  let bestItem: ItunesSongItem | null = null;
  let bestScore = 0;

  const combined =
    rawCombinedContext ??
    [queryArtist ?? '', queryTitle].filter(Boolean).join(' ');

  for (const item of items) {
    if (!item.trackName || !item.artistName) continue;

    // Direct match score
    const directTitleScore = tokenOverlapScore(queryTitle, item.trackName);
    const directArtistScore = queryArtist
      ? tokenOverlapScore(queryArtist, item.artistName)
      : 0.4;
    const directCombined = directTitleScore * 0.65 + directArtistScore * 0.35;

    // Swapped / YouTube-packed tag coverage score:
    // Checks whether candidate trackName & artistName both appear inside the raw tags/filename
    const trackCoverage = tokenCoverageScore(item.trackName, combined);
    const artistCoverage = tokenCoverageScore(item.artistName, combined);
    const coverageCombined = trackCoverage * 0.55 + artistCoverage * 0.45;

    const textScore = Math.max(directCombined, coverageCombined);

    let durationScore = 0.5;
    if (targetDurationSec > 0 && typeof item.trackTimeMillis === 'number') {
      const diff = Math.abs(item.trackTimeMillis / 1000 - targetDurationSec);
      if (diff <= 4) durationScore = 1;
      else if (diff <= 12) durationScore = 0.75;
      else if (diff > 35) durationScore = 0;
    }

    const total = textScore * 0.8 + durationScore * 0.2;
    const hasReliableText =
      directTitleScore >= 0.4 || (trackCoverage >= 0.75 && artistCoverage >= 0.3);

    if (hasReliableText && total > bestScore) {
      bestScore = total;
      bestItem = item;
    }
  }

  if (!bestItem || bestScore < 0.52 || !bestItem.trackName || !bestItem.artistName) {
    return null;
  }

  return {
    title: bestItem.trackName.trim(),
    artist: bestItem.artistName.trim(),
    album: bestItem.collectionName?.trim() || 'Unknown Album',
  };
}

async function queryItunes(
  term: string,
  signal?: AbortSignal,
): Promise<{ items: ItunesSongItem[]; transientError: boolean }> {
  const params = new URLSearchParams({
    term,
    entity: 'song',
    limit: '8',
  });
  const res = await fetch(`https://itunes.apple.com/search?${params.toString()}`, {
    signal,
  });
  if (res.ok) {
    const json = (await res.json()) as { results?: ItunesSongItem[] };
    return { items: json.results ?? [], transientError: false };
  }
  return { items: [], transientError: res.status >= 500 || res.status === 429 };
}

export async function lookupTrackMetadata(
  rawTitle: string,
  rawArtist: string,
  durationSeconds: number,
  signal?: AbortSignal,
): Promise<LookupTrackMetadata | null> {
  const parsed = cleanTrackFilename(rawTitle);
  const effectiveArtist =
    rawArtist && rawArtist !== 'Unknown Artist' ? rawArtist : parsed.artist;
  const combinedContext = [
    rawArtist && rawArtist !== 'Unknown Artist' ? rawArtist : '',
    parsed.artist ?? '',
    parsed.title,
  ]
    .filter(Boolean)
    .join(' ');

  if (!combinedContext.trim()) return null;

  let transientFailure = false;

  // Build progressive search terms: full cleaned query, then first segment + artist (handles EP/channel packed titles)
  const searchTerms: string[] = [];
  const fullTerm = [effectiveArtist ?? '', parsed.title].filter(Boolean).join(' ').trim();
  if (fullTerm) searchTerms.push(fullTerm);

  const segments = rawTitle
    .replace(EXTENSION_RE, '')
    .replace(NOISE_BRACKET_RE, ' ')
    .split(SPLIT_DASH_RE)
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length >= 2) {
    const leadTerm = [
      segments[0],
      rawArtist && rawArtist !== 'Unknown Artist' ? rawArtist : segments[1],
    ]
      .filter(Boolean)
      .join(' ');
    if (leadTerm && !searchTerms.includes(leadTerm)) {
      searchTerms.push(leadTerm);
    }
  }
  if (rawArtist && rawArtist !== 'Unknown Artist' && !searchTerms.includes(rawArtist)) {
    searchTerms.push(rawArtist);
  }

  for (const term of searchTerms) {
    const { items, transientError } = await queryItunes(term, signal);
    if (transientError) transientFailure = true;
    const match = pickBestItunesMatch(
      items,
      parsed.title,
      effectiveArtist,
      durationSeconds,
      combinedContext,
    );
    if (match) return match;
  }

  // Fallback to MusicBrainz recording search (zero-key)
  const mbQueryParts = [`recording:"${parsed.title.replace(/"/g, '')}"`];
  if (effectiveArtist) {
    mbQueryParts.push(`artist:"${effectiveArtist.replace(/"/g, '')}"`);
  }
  const mbParams = new URLSearchParams({
    query: mbQueryParts.join(' AND '),
    fmt: 'json',
    limit: '5',
  });
  const mbRes = await fetch(
    `https://musicbrainz.org/ws/2/recording/?${mbParams.toString()}`,
    { signal },
  );
  if (mbRes.ok) {
    const json = (await mbRes.json()) as { recordings?: MusicBrainzRecording[] };
    for (const rec of json.recordings ?? []) {
      const artistName = rec['artist-credit']?.[0]?.name?.trim();
      const titleName = rec.title?.trim();
      if (!artistName || !titleName) continue;
      if (
        tokenOverlapScore(parsed.title, titleName) < 0.4 &&
        tokenCoverageScore(titleName, combinedContext) < 0.75
      ) {
        continue;
      }
      if (
        durationSeconds > 0 &&
        typeof rec.length === 'number' &&
        Math.abs(rec.length / 1000 - durationSeconds) > 25
      ) {
        continue;
      }
      return {
        title: titleName,
        artist: artistName,
        album: rec.releases?.[0]?.title?.trim() || 'Unknown Album',
      };
    }
  } else if (mbRes.status >= 500 || mbRes.status === 429) {
    transientFailure = true;
  }

  if (transientFailure) {
    throw new Error('Metadata service temporarily unavailable.');
  }

  if (parsed.artist && rawArtist === 'Unknown Artist') {
    return {
      title: parsed.title,
      artist: parsed.artist,
      album: 'Unknown Album',
    };
  }

  return null;
}
