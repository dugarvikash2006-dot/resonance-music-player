import { Pause, Play, Shuffle, SkipBack, SkipForward, Sparkles, Volume2 } from 'lucide-react';
import type { PlayerSnapshot } from '../audio/audioEngine';
import { formatDuration } from '../utils/format';
import { CoverArt } from './CoverArt';
import { Visualizer } from './Visualizer';

export type ShuffleMode = 'off' | 'shuffle' | 'smart';

interface PlayerBarProps {
  snapshot: PlayerSnapshot;
  analyser: AnalyserNode | null;
  accentRgb: string;
  shuffleMode: ShuffleMode;
  onCycleShuffle: () => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (seconds: number) => void;
  onVolumeChange: (volume: number) => void;
}

export function PlayerBar({
  snapshot,
  analyser,
  accentRgb,
  shuffleMode,
  onCycleShuffle,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
}: PlayerBarProps) {
  const { currentTrack, isPlaying, currentTime, duration, volume, audioMode } = snapshot;

  return (
    <footer
      className="sticky bottom-0 z-20 border-t bg-zinc-950/90 backdrop-blur-md transition-colors duration-500"
      style={{ borderColor: `rgb(${accentRgb} / 0.22)` }}
    >
      <div className="mx-auto flex max-w-4xl flex-col gap-2.5 px-6 py-3.5">
        <Visualizer analyser={analyser} isPlaying={isPlaying} accentRgb={accentRgb} />

        <div className="flex items-center gap-3">
          <span className="w-10 font-mono text-[11px] tabular-nums text-zinc-500">
            {formatDuration(currentTime)}
          </span>
          <input
            type="range"
            min={0}
            max={duration > 0 ? duration : 1}
            step={0.1}
            value={Math.min(currentTime, duration > 0 ? duration : 1)}
            disabled={!currentTrack || duration <= 0}
            onChange={(e) => onSeek(Number(e.target.value))}
            aria-label="Seek playback position"
            style={{ accentColor: `rgb(${accentRgb})` }}
            className="h-1 flex-1 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
          />
          <span className="w-10 text-right font-mono text-[11px] tabular-nums text-zinc-500">
            {formatDuration(duration)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <CoverArt
              blob={currentTrack?.coverBlob}
              alt={currentTrack?.title ?? 'No track selected'}
              className="h-11 w-11"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="truncate text-sm font-medium text-zinc-100">
                  {currentTrack ? currentTrack.title : 'Nothing playing'}
                </p>
                {audioMode === 'slowed_reverb' && (
                  <span className="shrink-0 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
                    0.85×
                  </span>
                )}
              </div>
              <p className="truncate text-xs text-zinc-500">
                {currentTrack
                  ? `${currentTrack.artist} · ${currentTrack.album}`
                  : 'Select a track from your library'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onCycleShuffle}
              title={
                shuffleMode === 'smart'
                  ? 'Smart Shuffle (85/15)'
                  : shuffleMode === 'shuffle'
                    ? 'Fisher-Yates Shuffle'
                    : 'Shuffle Off'
              }
              aria-label={`Shuffle mode: ${shuffleMode}`}
              aria-pressed={shuffleMode !== 'off'}
              style={
                shuffleMode !== 'off'
                  ? { color: `rgb(${accentRgb})`, borderColor: `rgb(${accentRgb} / 0.45)` }
                  : undefined
              }
              className={`inline-flex items-center gap-1 rounded-lg border p-2 transition-colors ${
                shuffleMode !== 'off'
                  ? 'bg-zinc-900'
                  : 'border-transparent text-zinc-500 hover:bg-zinc-900 hover:text-zinc-200'
              }`}
            >
              {shuffleMode === 'smart' ? (
                <Sparkles className="h-3.5 w-3.5" />
              ) : (
                <Shuffle className="h-3.5 w-3.5" />
              )}
              {shuffleMode === 'smart' && (
                <span className="text-[10px] font-medium leading-none">85/15</span>
              )}
            </button>

            <button
              type="button"
              onClick={onPrev}
              disabled={!currentTrack}
              aria-label="Previous track"
              className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100 disabled:opacity-40"
            >
              <SkipBack className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              disabled={!currentTrack}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              style={
                currentTrack
                  ? { backgroundColor: `rgb(${accentRgb})` }
                  : undefined
              }
              className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-100 text-zinc-950 transition-opacity hover:opacity-90 disabled:opacity-40"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 translate-x-0.5 fill-current" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              disabled={!currentTrack}
              aria-label="Next track"
              className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100 disabled:opacity-40"
            >
              <SkipForward className="h-4 w-4" />
            </button>
          </div>

          <div className="hidden w-32 items-center gap-2 sm:flex">
            <Volume2 className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              aria-label="Master volume"
              style={{ accentColor: `rgb(${accentRgb})` }}
              className="h-1 w-full cursor-pointer"
            />
          </div>
        </div>
      </div>
    </footer>
  );
}
