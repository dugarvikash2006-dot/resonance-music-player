import { useEffect, useMemo, useRef, useState } from 'react';
import { AlignLeft, RefreshCw, WifiOff } from 'lucide-react';
import type { LyricsCacheRecord, TrackRecord } from '../db/db';
import { findActiveLrcIndex, parseLrc } from '../utils/lrc';
import { getLyricsForTrack } from '../utils/lyrics';

interface LyricsPanelProps {
  track: TrackRecord | null;
  currentTime: number;
  lyricsRevision?: number;
  onSeek: (seconds: number) => void;
  onRefreshMetadataAndLyrics?: (track: TrackRecord) => Promise<TrackRecord | void>;
}

export function LyricsPanel({
  track,
  currentTime,
  lyricsRevision = 0,
  onSeek,
  onRefreshMetadataAndLyrics,
}: LyricsPanelProps) {
  const [record, setRecord] = useState<LyricsCacheRecord | null>(null);
  const [source, setSource] = useState<'cache' | 'network' | 'offline' | null>(null);
  const [loading, setLoading] = useState(false);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const requestAbortRef = useRef<AbortController | null>(null);

  const loadLyrics = (targetTrack: TrackRecord, forceRefresh: boolean) => {
    requestAbortRef.current?.abort();
    const controller = new AbortController();
    requestAbortRef.current = controller;
    setLoading(true);

    getLyricsForTrack(targetTrack, { forceRefresh, signal: controller.signal })
      .then((res) => {
        setRecord(res.record);
        setSource(res.source);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setRecord(null);
        setSource('offline');
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });
  };

  useEffect(() => {
    if (!track) {
      requestAbortRef.current?.abort();
      setRecord(null);
      setSource(null);
      setLoading(false);
      return;
    }

    loadLyrics(track, false);

    return () => {
      requestAbortRef.current?.abort();
    };
  }, [track?.id, track?.artist, track?.title, lyricsRevision]);

  const syncedLines = useMemo(
    () => (record?.syncedLyrics ? parseLrc(record.syncedLyrics) : []),
    [record?.syncedLyrics],
  );

  const activeIndex = useMemo(
    () => findActiveLrcIndex(syncedLines, currentTime),
    [syncedLines, currentTime],
  );

  useEffect(() => {
    if (activeIndex >= 0) {
      activeLineRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [activeIndex]);

  if (!track) {
    return (
      <section className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-6 text-center">
        <p className="py-12 text-sm text-zinc-400">Play a track to load synced lyrics.</p>
      </section>
    );
  }

  return (
    <section className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/70 pb-4">
        <div className="flex items-center gap-2 min-w-0">
          <AlignLeft className="h-4 w-4 shrink-0 text-zinc-400" />
          <div className="min-w-0">
            <h2 className="truncate text-sm font-medium tracking-wide text-zinc-100">
              {track.title}
            </h2>
            <p className="truncate text-xs text-zinc-500">
              {track.artist}
              {source === 'cache' && ' · Cached offline'}
              {source === 'network' && ' · LRCLIB'}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => {
            if (onRefreshMetadataAndLyrics) {
              setLoading(true);
              void onRefreshMetadataAndLyrics(track)
                .then((updated) => {
                  loadLyrics(updated ?? track, false);
                })
                .catch(() => {
                  setLoading(false);
                });
            } else {
              loadLyrics(track, true);
            }
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:border-zinc-700 hover:text-zinc-100 disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {loading && (
        <p className="py-12 text-center text-xs text-zinc-500">Fetching lyrics…</p>
      )}

      {!loading && syncedLines.length > 0 && (
        <div className="mt-4 max-h-96 space-y-1.5 overflow-y-auto pr-2">
          {syncedLines.map((line, idx) => {
            const isActive = idx === activeIndex;
            return (
              <button
                key={`${line.timeSeconds}-${idx}`}
                ref={isActive ? activeLineRef : null}
                type="button"
                onClick={() => onSeek(line.timeSeconds)}
                className={`block w-full rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                  isActive
                    ? 'bg-zinc-800/70 font-medium text-white'
                    : 'text-zinc-500 hover:bg-zinc-900/80 hover:text-zinc-300'
                }`}
                style={
                  isActive
                    ? { borderLeft: '2px solid rgb(var(--accent-rgb))' }
                    : undefined
                }
              >
                {line.text || '♪'}
              </button>
            );
          })}
        </div>
      )}

      {!loading && syncedLines.length === 0 && record?.plainLyrics && (
        <pre className="mt-4 max-h-96 overflow-y-auto whitespace-pre-wrap font-sans text-sm leading-relaxed text-zinc-300">
          {record.plainLyrics}
        </pre>
      )}

      {!loading && syncedLines.length === 0 && !record?.plainLyrics && (
        <div className="flex flex-col items-center gap-2 py-12 text-center">
          {source === 'offline' && <WifiOff className="h-4 w-4 text-zinc-600" />}
          <p className="text-sm text-zinc-400">
            {source === 'offline'
              ? 'Offline — waiting for internet to fetch and cache lyrics automatically.'
              : 'No lyrics found on LRCLIB for this track.'}
          </p>
        </div>
      )}
    </section>
  );
}
