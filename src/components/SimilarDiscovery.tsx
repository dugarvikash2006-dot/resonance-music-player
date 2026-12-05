import { useEffect, useRef, useState } from 'react';
import { Compass, ExternalLink, Play, RefreshCw } from 'lucide-react';
import type { TrackRecord } from '../db/db';
import {
  discoverSimilarTracks,
  findMatchingLocalTrack,
  type DiscoveryResult,
} from '../utils/discover';

interface SimilarDiscoveryProps {
  seedTrack: TrackRecord | null;
  allTracks: TrackRecord[];
  onPlayTrack: (track: TrackRecord) => void;
}

function isSafeHttpUrl(url: string | undefined): url is string {
  return Boolean(url && (url.startsWith('https://') || url.startsWith('http://')));
}

export function SimilarDiscovery({
  seedTrack,
  allTracks,
  onPlayTrack,
}: SimilarDiscoveryProps) {
  const [result, setResult] = useState<DiscoveryResult | null>(null);
  const [loading, setLoading] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const loadSimilar = (target: TrackRecord, forceRefresh: boolean) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);

    discoverSimilarTracks(target, { forceRefresh, signal: controller.signal })
      .then((res) => {
        setResult(res);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setResult({ items: [], relatedArtists: [], source: 'offline' });
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });
  };

  useEffect(() => {
    if (!seedTrack) {
      abortRef.current?.abort();
      setResult(null);
      setLoading(false);
      return;
    }

    loadSimilar(seedTrack, false);

    return () => {
      abortRef.current?.abort();
    };
  }, [seedTrack?.id, seedTrack?.artist, seedTrack?.title]);

  const providerLabel =
    result?.provider === 'itunes'
      ? 'iTunes Catalog'
      : result?.provider === 'deezer'
        ? 'Deezer Radio & Related'
        : 'Deezer + iTunes';

  return (
    <section className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/70 pb-4">
        <div className="flex min-w-0 items-center gap-2">
          <Compass className="h-4 w-4 shrink-0 text-zinc-400" />
          <div className="min-w-0">
            <h2 className="text-sm font-medium tracking-wide text-zinc-100">
              Similar Music Discovery
            </h2>
            <p className="truncate text-xs text-zinc-500">
              {seedTrack
                ? `Similar to "${seedTrack.title}" · ${providerLabel}${
                    result?.source === 'cache' ? ' · Cached offline' : ''
                  }`
                : 'Select or play a track to discover similar music'}
            </p>
          </div>
        </div>

        {seedTrack && (
          <button
            type="button"
            disabled={loading}
            onClick={() => loadSimilar(seedTrack, true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 transition-colors hover:border-zinc-700 hover:text-zinc-100 disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        )}
      </div>

      {result && result.relatedArtists.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-zinc-500">Related artists:</span>
          {result.relatedArtists.slice(0, 6).map((artist) => (
            <span
              key={artist}
              className="rounded-full border border-zinc-800 bg-zinc-950/70 px-2.5 py-0.5 text-[11px] text-zinc-300"
            >
              {artist}
            </span>
          ))}
        </div>
      )}

      {!seedTrack ? (
        <p className="py-8 text-center text-xs text-zinc-500">
          Import or select a track above to explore similar songs outside your library.
        </p>
      ) : loading ? (
        <p className="py-8 text-center text-xs text-zinc-500">
          Finding similar tracks and related artists…
        </p>
      ) : result?.error ? (
        <p className="py-8 text-center text-xs text-zinc-400">{result.error}</p>
      ) : result?.source === 'offline' ? (
        <p className="py-8 text-center text-xs text-zinc-500">
          Offline — previously fetched recommendations are cached automatically.
        </p>
      ) : !result || result.items.length === 0 ? (
        <p className="py-8 text-center text-xs text-zinc-500">
          No external matches found for this artist yet.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-zinc-800/60">
          {result.items.map((item, idx) => {
            const localMatch = findMatchingLocalTrack(item, allTracks);
            return (
              <li
                key={`${item.artist}-${item.title}-${idx}`}
                className="flex items-center justify-between gap-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-zinc-200">
                    {item.title}
                  </p>
                  <p className="truncate text-xs text-zinc-500">
                    {item.artist}
                    {item.album ? ` · ${item.album}` : ''}
                    {item.sourceLabel ? ` · ${item.sourceLabel}` : ''}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {localMatch && (
                    <button
                      type="button"
                      onClick={() => onPlayTrack(localMatch)}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-100 hover:bg-zinc-700"
                    >
                      <Play className="h-2.5 w-2.5 fill-current" />
                      In Library
                    </button>
                  )}
                  {isSafeHttpUrl(item.url) && (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open ${item.title}`}
                      className="rounded-md border border-zinc-800 p-1.5 text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-100"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
