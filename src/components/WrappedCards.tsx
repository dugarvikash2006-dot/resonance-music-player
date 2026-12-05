import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';
import type { ListeningLogRecord, TimeBucket, TrackRecord } from '../db/db';
import { buildWrappedSummary } from '../utils/analytics';
import { CoverArt } from './CoverArt';

interface WrappedCardsProps {
  logs: ListeningLogRecord[];
  tracks: TrackRecord[];
  accentRgb: string;
}

const BUCKET_LABELS: Record<TimeBucket, string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  late_night: 'Late Night',
};

export function WrappedCards({ logs, tracks, accentRgb }: WrappedCardsProps) {
  const availableYears = useMemo(() => {
    const years = new Set<number>([new Date().getFullYear()]);
    for (const log of logs) {
      years.add(new Date(log.timestamp).getFullYear());
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [logs]);

  const latestLoggedYear = useMemo(() => {
    if (logs.length === 0) return new Date().getFullYear();
    let maxYear = -Infinity;
    for (const log of logs) {
      const y = new Date(log.timestamp).getFullYear();
      if (y > maxYear) maxYear = y;
    }
    return maxYear;
  }, [logs]);

  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [cardIndex, setCardIndex] = useState(0);
  const pointerStartX = useRef<number | null>(null);

  const activeYear = selectedYear ?? latestLoggedYear;

  const summary = useMemo(
    () => buildWrappedSummary(logs, tracks, activeYear),
    [logs, tracks, activeYear],
  );

  const totalCards = 5;

  function goPrev() {
    setCardIndex((idx) => (idx - 1 + totalCards) % totalCards);
  }

  function goNext() {
    setCardIndex((idx) => (idx + 1) % totalCards);
  }

  function handlePointerDown(e: PointerEvent<HTMLDivElement>) {
    pointerStartX.current = e.clientX;
  }

  function handlePointerUp(e: PointerEvent<HTMLDivElement>) {
    if (pointerStartX.current === null) return;
    const dx = e.clientX - pointerStartX.current;
    pointerStartX.current = null;
    if (dx <= -40) goNext();
    else if (dx >= 40) goPrev();
  }

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      goNext();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goPrev();
    }
  }

  return (
    <section className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/70 pb-4">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-zinc-400" />
          <h2 className="text-sm font-medium tracking-wide text-zinc-100">
            Year-End Wrapped
          </h2>
        </div>

        <select
          aria-label="Select wrapped year"
          value={activeYear}
          onChange={(e) => {
            setSelectedYear(Number(e.target.value));
            setCardIndex(0);
          }}
          className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-200 focus:border-zinc-600 focus:outline-none"
        >
          {availableYears.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </div>

      {summary.totalPlays === 0 ? (
        <p className="py-12 text-center text-xs text-zinc-500">
          Play tracks in {activeYear} to generate your swipeable Wrapped story cards.
        </p>
      ) : (
        <div
          tabIndex={0}
          onKeyDown={handleKeyDown}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          style={{
            backgroundImage: `radial-gradient(circle at 80% 10%, rgb(${accentRgb} / 0.14), transparent 65%)`,
          }}
          className="mt-5 select-none rounded-xl border border-zinc-800/90 bg-zinc-950/90 p-6 focus:border-zinc-700 focus:outline-none"
        >
          {/* Story Progress Bars */}
          <div className="mb-6 grid grid-cols-5 gap-1.5">
            {Array.from({ length: totalCards }, (_, i) => (
              <button
                key={i}
                type="button"
                aria-label={`View wrapped card ${i + 1}`}
                onClick={() => setCardIndex(i)}
                className="h-1 rounded-full bg-zinc-800 overflow-hidden"
              >
                <span
                  style={
                    i <= cardIndex
                      ? { backgroundColor: `rgb(${accentRgb})` }
                      : undefined
                  }
                  className={`block h-full transition-all ${
                    i <= cardIndex ? 'w-full' : 'w-0'
                  }`}
                />
              </button>
            ))}
          </div>

          <div className="min-h-44 flex flex-col justify-between">
            {cardIndex === 0 && (
              <div>
                <p className="font-mono text-[11px] uppercase tracking-widest text-zinc-500">
                  {summary.year} Overview
                </p>
                <h3 className="mt-2 text-2xl font-semibold tracking-tight text-white">
                  {summary.totalMinutes} minutes listened
                </h3>
                <p className="mt-1 text-sm text-zinc-400">
                  Across {summary.totalPlays} sessions and {summary.activeDays} active days.
                </p>
                <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/80 px-3 py-1 text-xs text-zinc-200">
                  <span>Persona:</span>
                  <strong style={{ color: `rgb(${accentRgb})` }}>
                    {summary.personaLabel}
                  </strong>
                </div>
              </div>
            )}

            {cardIndex === 1 && (
              <div>
                <p className="font-mono text-[11px] uppercase tracking-widest text-zinc-500">
                  #1 Most Played Track
                </p>
                {summary.topTrack ? (
                  <div className="mt-4 flex items-center gap-4">
                    <CoverArt
                      blob={summary.topTrack.coverBlob}
                      alt={summary.topTrack.title}
                      className="h-20 w-20"
                    />
                    <div className="min-w-0">
                      <h3 className="truncate text-xl font-semibold text-white">
                        {summary.topTrack.title}
                      </h3>
                      <p className="truncate text-sm text-zinc-400">
                        {summary.topTrack.artist}
                      </p>
                      <p className="mt-2 font-mono text-xs text-zinc-300">
                        {summary.topTrack.plays} {summary.topTrack.plays === 1 ? 'play' : 'plays'} · {summary.topTrack.minutes} min
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-zinc-500">No track data yet.</p>
                )}
              </div>
            )}

            {cardIndex === 2 && (
              <div>
                <p className="font-mono text-[11px] uppercase tracking-widest text-zinc-500">
                  Top Artists
                </p>
                <ul className="mt-4 space-y-2.5">
                  {summary.topArtists.map((artist, idx) => (
                    <li
                      key={artist.artist}
                      className="flex items-center justify-between rounded-lg border border-zinc-800/70 bg-zinc-900/50 px-3.5 py-2"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="font-mono text-xs font-semibold"
                          style={{ color: idx === 0 ? `rgb(${accentRgb})` : undefined }}
                        >
                          0{idx + 1}
                        </span>
                        <span className="truncate text-sm font-medium text-zinc-100">
                          {artist.artist}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono text-xs text-zinc-400">
                        {artist.minutes} min · {artist.plays} {artist.plays === 1 ? 'play' : 'plays'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {cardIndex === 3 && (
              <div>
                <p className="font-mono text-[11px] uppercase tracking-widest text-zinc-500">
                  Time &amp; Audio Mode
                </p>
                <h3 className="mt-2 text-xl font-semibold text-white">
                  Peak vibe: {BUCKET_LABELS[summary.topTimeBucket]}
                </h3>
                <p className="mt-1 text-xs text-zinc-400">
                  {summary.slowedPercent}% Slowed + Reverb · {100 - summary.slowedPercent}% Normal
                </p>
                <div className="mt-4 grid grid-cols-4 gap-2">
                  {(['morning', 'afternoon', 'evening', 'late_night'] as const).map((bucket) => (
                    <div
                      key={bucket}
                      className="rounded-lg border border-zinc-800/70 bg-zinc-900/50 px-2.5 py-2"
                    >
                      <p className="text-[11px] text-zinc-500">{BUCKET_LABELS[bucket]}</p>
                      <p className="mt-1 font-mono text-sm font-medium text-zinc-100">
                        {summary.bucketMinutes[bucket]}m
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {cardIndex === 4 && (
              <div>
                <p className="font-mono text-[11px] uppercase tracking-widest text-zinc-500">
                  Listening Habits
                </p>
                <div className="mt-4 grid grid-cols-3 gap-3">
                  <div className="rounded-lg border border-zinc-800/70 bg-zinc-900/50 p-3">
                    <p className="text-[11px] text-zinc-500">Peak Day</p>
                    <p className="mt-1 font-mono text-sm font-medium text-zinc-100">
                      {summary.peakDay ? `${summary.peakDay.minutes}m` : '—'}
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] text-zinc-500">
                      {summary.peakDay?.dateKey ?? ''}
                    </p>
                  </div>
                  <div className="rounded-lg border border-zinc-800/70 bg-zinc-900/50 p-3">
                    <p className="text-[11px] text-zinc-500">Rewinds</p>
                    <p className="mt-1 font-mono text-sm font-medium text-zinc-100">
                      {summary.totalRewinds}
                    </p>
                    <p className="mt-0.5 text-[10px] text-zinc-500">scrub backs</p>
                  </div>
                  <div className="rounded-lg border border-zinc-800/70 bg-zinc-900/50 p-3">
                    <p className="text-[11px] text-zinc-500">Avg Finish</p>
                    <p className="mt-1 font-mono text-sm font-medium text-zinc-100">
                      {summary.completionRatePercent}%
                    </p>
                    <p className="mt-0.5 text-[10px] text-zinc-500">
                      {summary.longestStreak}d best streak
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="mt-6 flex items-center justify-between border-t border-zinc-800/70 pt-3">
            <span className="text-[11px] text-zinc-500">
              Swipe, use ← / →, or click to navigate ({cardIndex + 1}/{totalCards})
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Previous wrapped card"
                onClick={goPrev}
                className="rounded-md border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 hover:border-zinc-700"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Next wrapped card"
                onClick={goNext}
                className="rounded-md border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-300 hover:border-zinc-700"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
