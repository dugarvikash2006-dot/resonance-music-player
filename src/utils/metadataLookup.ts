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
  /[\(\[\{][^\)\]\}]*(official|audio|video|lyric|lyrics|hd|hq|4k|320\s*kbps|128\s*kbps|slowed|reverb|bass\s*boosted|visualizer|explicit|clean|remaster(?:ed)?|live)[^\)\]\}]*[\)\]\}]/gi;
const LEADING_TRACK_NUM_RE = /^\d{1,3}\s*[._-]\s*/;
const EXTENSION_RE = /\.(m4a|mp3|mp4|aac|wav|flac|ogg|webm)$/i;
const URL_SITE_RE = /\b(?:www\.)?[a-z0-9-]+\.(?:com|net|org|io|to|cc|co)\b/gi;
const SPLIT_DASH_RE = /\s+[-–—]\s+/;

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenOverlapScore(a: string, b: string): number {
  const tokensA = new Set(normalizeText(a).split(' ').filter(Boolean));
  const tokensB = new Set(normalizeText(b).split(' ').filter(Boolean));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let matches = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) matches += 1;
  }
  return matches / Math.max(tokensA.size, tokensB.size);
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
): LookupTrackMetadata | null {
  let bestItem: ItunesSongItem | null = null;
  let bestScore = 0;

  for (const item of items) {
    if (!item.trackName || !item.artistName) continue;

    const titleScore = tokenOverlapScore(queryTitle, item.trackName);
    const artistScore = queryArtist ? tokenOverlapScore(queryArtist, item.artistName) : 0.4;

    let durationScore = 0.5;
    if (targetDurationSec > 0 && typeof item.trackTimeMillis === 'number') {
      const diff = Math.abs(item.trackTimeMillis / 1000 - targetDurationSec);
      if (diff <= 4) durationScore = 1;
      else if (diff <= 10) durationScore = 0.7;
      else if (diff > 30) durationScore = 0;
    }

    const total = titleScore * 0.55 + artistScore * 0.25 + durationScore * 0.2;
    if (titleScore >= 0.4 && total > bestScore) {
      bestScore = total;
      bestItem = item;
    }
  }

  if (!bestItem || bestScore < 0.48 || !bestItem.trackName || !bestItem.artistName) {
    return null;
  }

  return {
    title: bestItem.trackName.trim(),
    artist: bestItem.artistName.trim(),
    album: bestItem.collectionName?.trim() || 'Unknown Album',
  };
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
  const queryText = effectiveArtist
    ? `${effectiveArtist} ${parsed.title}`
    : parsed.title;

  if (!queryText.trim()) return null;

  let transientFailure = false;

  // 1. Try iTunes Search API (zero-key, CORS-friendly, fast)
  const itunesParams = new URLSearchParams({
    term: queryText,
    entity: 'song',
    limit: '5',
  });
  const itunesRes = await fetch(
    `https://itunes.apple.com/search?${itunesParams.toString()}`,
    { signal },
  );
  if (itunesRes.ok) {
    const json = (await itunesRes.json()) as { results?: ItunesSongItem[] };
    const match = pickBestItunesMatch(
      json.results ?? [],
      parsed.title,
      effectiveArtist,
      durationSeconds,
    );
    if (match) return match;
  } else if (itunesRes.status >= 500 || itunesRes.status === 429) {
    transientFailure = true;
  }

  // 2. Fallback to MusicBrainz recording search (zero-key)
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
      if (tokenOverlapScore(parsed.title, titleName) < 0.4) continue;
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

  // 3. If online APIs had no match but filename clearly contained "Artist - Title"
  if (parsed.artist && rawArtist === 'Unknown Artist') {
    return {
      title: parsed.title,
      artist: parsed.artist,
      album: 'Unknown Album',
    };
  }

  return null;
}
