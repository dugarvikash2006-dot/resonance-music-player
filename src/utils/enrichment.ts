import { db, type EnrichmentStatus, type TrackRecord } from '../db/db';
import { getLyricsForTrack } from './lyrics';
import { looksLikeMessyTitle, lookupTrackMetadata } from './metadataLookup';

export const ENRICHMENT_VERSION = 4;

export interface EnrichTrackResult {
  status: EnrichmentStatus | 'offline';
  updatedTrack: TrackRecord;
  metadataChanged: boolean;
  lyricsUpdated: boolean;
}

export function trackNeedsEnrichment(
  track: TrackRecord,
  cachedLyricsIds: ReadonlySet<string>,
): boolean {
  const isCurrentVersion = track.enrichmentVersion === ENRICHMENT_VERSION;
  if (
    isCurrentVersion &&
    (track.enrichmentStatus === 'complete' || track.enrichmentStatus === 'unmatched')
  ) {
    return false;
  }
  return (
    track.enrichmentStatus === 'pending' ||
    looksLikeMessyTitle(track.title, track.artist, track.album) ||
    !cachedLyricsIds.has(track.id)
  );
}

export async function enrichTrack(
  track: TrackRecord,
  options: { forceRetry?: boolean; signal?: AbortSignal } = {},
): Promise<EnrichTrackResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (track.enrichmentStatus !== 'pending') {
      await db.tracks.update(track.id, { enrichmentStatus: 'pending' });
    }
    return {
      status: 'offline',
      updatedTrack: { ...track, enrichmentStatus: 'pending' },
      metadataChanged: false,
      lyricsUpdated: false,
    };
  }

  let current = track;
  let metadataChanged = false;
  let metadataTransientError = false;

  if (
    looksLikeMessyTitle(current.title, current.artist, current.album) ||
    options.forceRetry
  ) {
    try {
      const match = await lookupTrackMetadata(
        current.title,
        current.artist,
        current.duration,
        options.signal,
      );
      if (match) {
        const nextAlbum =
          match.album !== 'Unknown Album' ? match.album : current.album;
        const changed =
          match.title !== current.title ||
          match.artist !== current.artist ||
          nextAlbum !== current.album;

        if (changed) {
          const previousArtist = current.artist;
          await db.transaction('rw', db.tracks, db.listeningLogs, async () => {
            await db.tracks.update(current.id, {
              title: match.title,
              artist: match.artist,
              album: nextAlbum,
            });
            await db.listeningLogs
              .where('trackId')
              .equals(current.id)
              .modify((log) => {
                if (log.artist === previousArtist || log.artist === 'Unknown Artist') {
                  log.artist = match.artist;
                }
              });
          });
          current = {
            ...current,
            title: match.title,
            artist: match.artist,
            album: nextAlbum,
          };
          metadataChanged = true;
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      // Do not block LRCLIB lyrics lookup if iTunes/MusicBrainz had a transient 503/network error
      metadataTransientError = true;
    }
  }

  let lyricsUpdated = false;
  let hasLyrics = false;
  const existingLyrics = await db.lyricsCache.get(current.id);
  const existingHasText = Boolean(
    existingLyrics?.syncedLyrics || existingLyrics?.plainLyrics,
  );

  // Re-query lyrics if none exist yet, metadata just improved, forceRetry requested, or upgrading enrichment version
  const needsUpgrade = current.enrichmentVersion !== ENRICHMENT_VERSION;
  if (existingHasText && !options.forceRetry && !metadataChanged && !needsUpgrade) {
    hasLyrics = true;
  } else {
    const lyricsRes = await getLyricsForTrack(current, {
      forceRefresh:
        options.forceRetry || metadataChanged || !existingHasText || needsUpgrade,
      signal: options.signal,
    });
    if (lyricsRes.source === 'offline') {
      await db.tracks.update(current.id, { enrichmentStatus: 'pending' });
      return {
        status: 'offline',
        updatedTrack: { ...current, enrichmentStatus: 'pending' },
        metadataChanged,
        lyricsUpdated: false,
      };
    }
    if (lyricsRes.source === 'network') {
      lyricsUpdated = true;
    }
    hasLyrics = Boolean(lyricsRes.record?.syncedLyrics || lyricsRes.record?.plainLyrics);
  }

  const finalStatus: EnrichmentStatus = metadataTransientError
    ? 'pending'
    : current.artist !== 'Unknown Artist' || hasLyrics
      ? 'complete'
      : 'unmatched';

  await db.tracks.update(current.id, {
    enrichmentStatus: finalStatus,
    enrichmentVersion: ENRICHMENT_VERSION,
  });
  current = {
    ...current,
    enrichmentStatus: finalStatus,
    enrichmentVersion: ENRICHMENT_VERSION,
  };

  return {
    status: finalStatus,
    updatedTrack: current,
    metadataChanged,
    lyricsUpdated,
  };
}
