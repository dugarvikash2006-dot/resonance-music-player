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

interface LrclibSearchEntry {
  trackName?: string | null;
  artistName?: string | null;
  albumName?: string | null;
  duration?: number | null;
}

interface GenericCandidate {
  title: string;
  artist: string;
  album: string;
  durationSec?: number;
}

const NOISE_BRACKET_RE =
  /[\(\[\{][^\)\]\}]*(official|audio|video|lyric|lyrics|hd|hq|4k|\d{2,4}\s*k(?:bps)?|mp3|m4a|flac|slowed|reverb|bass\s*boosted|visualizer|explicit|clean|remaster(?:ed)?|live)[^\)\]\}]*[\)\]\}]/gi;
const NOISE_PHRASE_RE =
  /\b(official\s+(?:music\s+)?video|official\s+audio|lyric\s+video|music\s+video|full\s+(?:music\s+)?video|full\s+song|audio\s+only|\d{2,4}\s*k(?:bps)?)\b/gi;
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

export function stripNoiseText(value: string): string {
  return value
    .replace(EXTENSION_RE, '')
    .replace(URL_SITE_RE, ' ')
    .replace(/_/g, ' ')
    .replace(NOISE_BRACKET_RE, ' ')
    .replace(NOISE_PHRASE_RE, ' ')
    .replace(LEADING_TRACK_NUM_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Deduplicates meaningful search keywords across messy title & artist strings.
 */
export function buildDeduplicatedKeywordQuery(
  rawTitle: string,
  rawArtist: string,
  maxWords = 6,
): string {
  const cleanedTitle = stripNoiseText(rawTitle);
  const cleanedArtist =
    rawArtist && rawArtist !== 'Unknown Artist' ? stripNoiseText(rawArtist) : '';

  const seen = new Set<string>();
  const words: string[] = [];

  for (const chunk of [cleanedTitle, cleanedArtist]) {
    for (const rawWord of chunk.split(/[\s,]+/)) {
      const norm = normalizeLookupText(rawWord);
      if (!norm || norm === 'with' || norm === 'feat' || norm === 'ft') continue;
      if (seen.has(norm)) continue;
      seen.add(norm);
      words.push(rawWord.replace(/[,()[\]{}]/g, ''));
      if (words.length >= maxWords) break;
    }
    if (words.length >= maxWords) break;
  }

  return words.join(' ').trim();
}

export function looksLikeMessyTitle(title: string, artist: string, album: string): boolean {
  if (!artist || artist === 'Unknown Artist' || !album || album === 'Unknown Album') {
    return true;
  }
  NOISE_BRACKET_RE.lastIndex = 0;
  NOISE_PHRASE_RE.lastIndex = 0;
  if (NOISE_BRACKET_RE.test(title) || NOISE_PHRASE_RE.test(title)) return true;
  if (NOISE_BRACKET_RE.test(artist) || NOISE_PHRASE_RE.test(artist)) return true;
  if (SPLIT_DASH_RE.test(title)) return true;
  if (title.split(/\s+/).length > 7 || artist.split(/\s+/).length > 7) return true;
  return false;
}

/**
 * Strips common ripper/download noise from a track title or filename
 * and extracts `artist - title` when separated cleanly.
 */
export function cleanTrackFilename(rawTitle: string): ParsedFilename {
  const cleaned = stripNoiseText(rawTitle);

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

function pickBestGenericMatch(
  candidates: readonly GenericCandidate[],
  queryTitle: string,
  queryArtist: string | undefined,
  targetDurationSec: number,
  rawCombinedContext?: string,
): LookupTrackMetadata | null {
  let bestItem: GenericCandidate | null = null;
  let bestScore = 0;

  const combined =
    rawCombinedContext ??
    [queryArtist ?? '', queryTitle].filter(Boolean).join(' ');

  for (const item of candidates) {
    if (!item.title || !item.artist) continue;

    const directTitleScore = tokenOverlapScore(queryTitle, item.title);
    const directArtistScore = queryArtist
      ? tokenOverlapScore(queryArtist, item.artist)
      : 0.4;
    const directCombined = directTitleScore * 0.65 + directArtistScore * 0.35;

    const trackCoverage = tokenCoverageScore(item.title, combined);
    const artistCoverage = tokenCoverageScore(item.artist, combined);
    const coverageCombined = trackCoverage * 0.55 + artistCoverage * 0.45;

    const textScore = Math.max(directCombined, coverageCombined);

    let durationScore = 0.5;
    if (targetDurationSec > 0 && typeof item.durationSec === 'number') {
      const diff = Math.abs(item.durationSec - targetDurationSec);
      if (diff <= 4) durationScore = 1;
      else if (diff <= 15) durationScore = 0.75;
      else if (diff <= 45) durationScore = 0.45; // Music video intro/outro padding
      else durationScore = 0;
    }

    const total = textScore * 0.8 + durationScore * 0.2;
    const hasReliableText =
      directTitleScore >= 0.4 || (trackCoverage >= 0.75 && artistCoverage >= 0.3);

    if (hasReliableText && total > bestScore) {
      bestScore = total;
      bestItem = item;
    }
  }

  if (!bestItem || bestScore < 0.52) {
    return null;
  }

  return {
    title: bestItem.title.trim(),
    artist: bestItem.artist.replace(/[,\s]+$/, '').trim(),
    album: bestItem.album.trim() || 'Unknown Album',
  };
}

export function pickBestItunesMatch(
  items: readonly ItunesSongItem[],
  queryTitle: string,
  queryArtist: string | undefined,
  targetDurationSec: number,
  rawCombinedContext?: string,
): LookupTrackMetadata | null {
  const candidates: GenericCandidate[] = items
    .filter((i): i is ItunesSongItem & { trackName: string; artistName: string } =>
      Boolean(i.trackName && i.artistName),
    )
    .map((i) => ({
      title: i.trackName,
      artist: i.artistName,
      album: i.collectionName?.trim() || 'Unknown Album',
      durationSec:
        typeof i.trackTimeMillis === 'number' ? i.trackTimeMillis / 1000 : undefined,
    }));

  return pickBestGenericMatch(
    candidates,
    queryTitle,
    queryArtist,
    targetDurationSec,
    rawCombinedContext,
  );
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
  const cleanedArtist =
    rawArtist && rawArtist !== 'Unknown Artist' ? stripNoiseText(rawArtist) : '';
  const effectiveArtist = cleanedArtist || parsed.artist;
  const combinedContext = [cleanedArtist, parsed.artist ?? '', parsed.title]
    .filter(Boolean)
    .join(' ');

  if (!combinedContext.trim()) return null;

  let transientFailure = false;

  // 1. Progressive iTunes Search queries
  const searchTerms: string[] = [];
  const keywordTerm = buildDeduplicatedKeywordQuery(rawTitle, rawArtist, 5);
  if (keywordTerm) searchTerms.push(keywordTerm);

  const fullTerm = [effectiveArtist ?? '', parsed.title].filter(Boolean).join(' ').trim();
  if (fullTerm && !searchTerms.includes(fullTerm)) searchTerms.push(fullTerm);

  const segments = stripNoiseText(rawTitle)
    .split(SPLIT_DASH_RE)
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length >= 2) {
    const leadTerm = [segments[0], cleanedArtist || segments[1]]
      .filter(Boolean)
      .join(' ');
    if (leadTerm && !searchTerms.includes(leadTerm)) {
      searchTerms.push(leadTerm);
    }
  }
  if (cleanedArtist && !searchTerms.includes(cleanedArtist)) {
    searchTerms.push(cleanedArtist);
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

  // 2. Fallback to LRCLIB search as metadata source (covers regional/YouTube tracks absent from iTunes)
  if (keywordTerm) {
    const lrcRes = await fetch(
      `https://lrclib.net/api/search?${new URLSearchParams({ q: keywordTerm }).toString()}`,
      { signal },
    );
    if (lrcRes.ok) {
      const entries = (await lrcRes.json()) as LrclibSearchEntry[];
      const candidates: GenericCandidate[] = entries
        .filter((e): e is LrclibSearchEntry & { trackName: string; artistName: string } =>
          Boolean(e.trackName && e.artistName),
        )
        .map((e) => ({
          title: e.trackName,
          artist: e.artistName,
          album: e.albumName?.trim() || 'Unknown Album',
          durationSec: typeof e.duration === 'number' ? e.duration : undefined,
        }));
      const lrcMatch = pickBestGenericMatch(
        candidates,
        parsed.title,
        effectiveArtist,
        durationSeconds,
        combinedContext,
      );
      if (lrcMatch) return lrcMatch;
    } else if (lrcRes.status >= 500 || lrcRes.status === 429) {
      transientFailure = true;
    }
  }

  // 3. Fallback to MusicBrainz recording search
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
        Math.abs(rec.length / 1000 - durationSeconds) > 45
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
