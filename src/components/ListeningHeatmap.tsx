import { useMemo, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import type { ListeningLogRecord } from '../db/db';
import { buildListeningHeatmap, type HeatmapDay } from '../utils/analytics';

interface ListeningHeatmapProps {
  logs: ListeningLogRecord[];
  accentRgb: string;
}

const LEVEL_OPACITY: Record<HeatmapDay['level'], number> = {
  0: 0,
  1: 0.25,
  2: 0.48,
  3: 0.72,
  4: 0.96,
};

export function ListeningHeatmap({ logs, accentRgb }: ListeningHeatmapProps) {
  const [hovered, setHovered] = useState<HeatmapDay | null>(null);
  const heatmap = useMemo(() => buildListeningHeatmap(logs), [logs]);
  const totalMinutes = Math.round(heatmap.totalSeconds / 60);

  return (
    <section className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/70 pb-4">
        <div className="flex items-center gap-2">
          <CalendarDays className="h-4 w-4 text-zinc-400" />
          <h2 className="text-sm font-medium tracking-wide text-zinc-100">
            Listening Heatmap
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-400">
          <span>
            <strong className="font-mono tabular-nums text-zinc-200">{totalMinutes}</strong> min
          </span>
          <span>
            <strong className="font-mono tabular-nums text-zinc-200">{heatmap.activeDays}</strong> active days
          </span>
          <span>
            <strong className="font-mono tabular-nums text-zinc-200">{heatmap.currentStreak}</strong>d streak
          </span>
          <span>
            Best <strong className="font-mono tabular-nums text-zinc-200">{heatmap.longestStreak}</strong>d
          </span>
        </div>
      </div>

      <div className="mt-4 overflow-x-auto pb-2">
        <div className="inline-flex gap-1">
          {heatmap.weeks.map((week, wIdx) => (
            <div key={wIdx} className="flex flex-col gap-1">
              {week.map((day) => {
                const opacity = LEVEL_OPACITY[day.level];
                const bg =
                  day.level === 0
                    ? undefined
                    : `rgb(${accentRgb} / ${opacity})`;
                return (
                  <button
                    key={day.dateKey}
                    type="button"
                    onMouseEnter={() => setHovered(day)}
                    onFocus={() => setHovered(day)}
                    aria-label={`${day.dateKey}: ${Math.round(day.secondsPlayed / 60)} minutes, ${day.playCount} plays`}
                    style={bg ? { backgroundColor: bg } : undefined}
                    className={`h-2.5 w-2.5 rounded-[2px] transition-transform hover:scale-125 focus:outline-none ${
                      day.level === 0 ? 'bg-zinc-900 ring-1 ring-inset ring-zinc-800/80' : ''
                    }`}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
        <span>
          {hovered
            ? `${hovered.dateKey} · ${Math.round(hovered.secondsPlayed / 60)} min (${hovered.playCount} ${hovered.playCount === 1 ? 'play' : 'plays'})`
            : 'Hover or focus any day for listening breakdown'}
        </span>
        <div className="flex items-center gap-1">
          <span>Less</span>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <span
              key={lvl}
              style={
                lvl === 0
                  ? undefined
                  : { backgroundColor: `rgb(${accentRgb} / ${LEVEL_OPACITY[lvl]})` }
              }
              className={`inline-block h-2.5 w-2.5 rounded-[2px] ${
                lvl === 0 ? 'bg-zinc-900 ring-1 ring-inset ring-zinc-800/80' : ''
              }`}
            />
          ))}
          <span>More</span>
        </div>
      </div>
    </section>
  );
}
