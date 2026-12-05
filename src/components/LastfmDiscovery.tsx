import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Compass, ExternalLink, KeyRound, Play, RefreshCw } from 'lucide-react';
import type { TrackRecord } from '../db/db';
import {
  discoverSimilarTracks,
  findMatchingLocalTrack,
  getSavedLastfmApiKey,
  saveLastfmApiKey,
  type LastfmDiscoveryResult,
} from '../utils/lastfm';

interface LastfmDiscoveryProps {
  seedTrack: TrackRecord | null;
  allTracks: TrackRecord[];
  onPlayTrack: (track: TrackRecord) => void;
}

function isSafeHttpUrl(url: string | undefined): url is string {
  return Boolean(url && (url.startsWith('https://') || url.startsWith('http://')));
}

export function LastfmDiscovery({
  seedTrack,
  allTracks,
  onPlayTrack,
}: LastfmDiscoveryProps) {
  const [result, setResult] = useState<LastfmDiscoveryResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [showKeyForm, setShowKeyForm] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState(() => getSavedLastfmApiKey());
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
        setResult({ items: [], source: 'offline' });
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

  function handleSaveKey(e: FormEvent) {
    e.preventDefault();
    saveLastfmApiKey(apiKeyInput);
    setShowKeyForm(false);
    if (seedTrack) {
      loadSimilar(seedTrack, true);
    }
  }

  return (
    <section className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/70 pb-4">
        <div className="flex min-w-0 items-center gap-2">
          <Compass className="h-4 w-4 shrink-0 text-zinc-400" />
          <div className="min-w-0">
            <h2 className="text-sm font-medium tracking-wide text-zinc-100">
              Last.fm Similar Discovery
            </h2>
            <p className="truncate text-xs text-zinc-500">
              {seedTrack
                ? `Similar tracks to "${seedTrack.title}"${
                    result?.source === 'cache' ? ' · Cached offline' : ''
                  }`
                : 'Select or play a track to discover similar music'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowKeyForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200"
          >
            <KeyRound className="h-3 w-3" />
            API Key
          </button>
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
      </div>

      {showKeyForm && (
        <form
          onSubmit={handleSaveKey}
          className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950/70 p-3"
        >
          <input
            type="password"
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            placeholder="Optional local Last.fm API key (Vercel uses LASTFM_API_KEY env)…"
            className="min-w-0 flex-1 rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-600 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-md bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-950 hover:bg-white"
          >
            Save
          </button>
        </form>
      )}

      {!seedTrack ? (
        <p className="py-8 text-center text-xs text-zinc-500">
          Import or select a track above to explore Last.fm recommendations.
        </p>
      ) : loading ? (
        <p className="py-8 text-center text-xs text-zinc-500">
          Querying Last.fm similar tracks…
        </p>
      ) : result?.error ? (
        <p className="py-8 text-center text-xs text-zinc-400">{result.error}</p>
      ) : result?.source === 'offline' ? (
        <p className="py-8 text-center text-xs text-zinc-500">
          Offline — previously fetched Last.fm recommendations are cached automatically.
        </p>
      ) : !result || result.items.length === 0 ? (
        <p className="py-8 text-center text-xs text-zinc-500">
          No similar tracks returned on Last.fm for this recording.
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
                    {item.artist} · {item.matchPercent}% match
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
                      aria-label={`Open ${item.title} on Last.fm`}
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
