import { RotateCcw, Sliders, Sparkles, Timer } from 'lucide-react';
import { EQ_BANDS, type EqGains } from '../audio/dspMath';
import type { AudioMode } from '../db/db';
import { formatDuration } from '../utils/format';

interface DspControlsProps {
  audioMode: AudioMode;
  crossfadeSeconds: number;
  eqGains: EqGains;
  reverbWet: number;
  sleepRemainingSeconds: number | null;
  onSetAudioMode: (mode: AudioMode) => void;
  onSetCrossfade: (seconds: number) => void;
  onSetEqBand: (index: number, gainDb: number) => void;
  onResetEq: () => void;
  onSetReverbWet: (wet: number) => void;
  onSetSleepTimer: (minutes: number | null) => void;
}

const SLEEP_PRESETS = [
  { label: 'Off', minutes: null },
  { label: '15m', minutes: 15 },
  { label: '30m', minutes: 30 },
  { label: '45m', minutes: 45 },
  { label: '60m', minutes: 60 },
] as const;

export function DspControls({
  audioMode,
  crossfadeSeconds,
  eqGains,
  reverbWet,
  sleepRemainingSeconds,
  onSetAudioMode,
  onSetCrossfade,
  onSetEqBand,
  onResetEq,
  onSetReverbWet,
  onSetSleepTimer,
}: DspControlsProps) {
  return (
    <section className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/70 pb-4">
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 text-zinc-400" />
          <h2 className="text-sm font-medium tracking-wide text-zinc-100">
            DSP Engine
          </h2>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950/60 p-1 text-xs">
          <button
            type="button"
            onClick={() => onSetAudioMode('normal')}
            className={`rounded-md px-3 py-1 transition-colors ${
              audioMode === 'normal'
                ? 'bg-zinc-800 text-zinc-100'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Normal
          </button>
          <button
            type="button"
            onClick={() => onSetAudioMode('slowed_reverb')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 transition-colors ${
              audioMode === 'slowed_reverb'
                ? 'bg-zinc-100 text-zinc-950 font-medium'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Sparkles className="h-3 w-3" />
            Slowed + Reverb
          </button>
        </div>
      </div>

      <div className="mt-5 grid gap-6 sm:grid-cols-2">
        <div className="space-y-4">
          <div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-400">Crossfade (Gapless at 0s)</span>
              <span className="font-mono tabular-nums text-zinc-200">
                {crossfadeSeconds === 0 ? 'Gapless' : `${crossfadeSeconds}s`}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={12}
              step={1}
              value={crossfadeSeconds}
              onChange={(e) => onSetCrossfade(Number(e.target.value))}
              className="mt-2 h-1.5 w-full cursor-pointer accent-zinc-200"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-400">Reverb Wet Mix</span>
              <span className="font-mono tabular-nums text-zinc-200">
                {Math.round((audioMode === 'slowed_reverb' ? Math.max(reverbWet, 0.45) : reverbWet) * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={reverbWet}
              onChange={(e) => onSetReverbWet(Number(e.target.value))}
              className="mt-2 h-1.5 w-full cursor-pointer accent-zinc-200"
            />
          </div>

          <div className="pt-1">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 text-zinc-400">
                <Timer className="h-3.5 w-3.5" />
                Sleep Timer
              </span>
              {sleepRemainingSeconds !== null && (
                <span className="font-mono tabular-nums text-zinc-200">
                  {formatDuration(sleepRemainingSeconds)}
                </span>
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {SLEEP_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => onSetSleepTimer(preset.minutes)}
                  className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                    preset.minutes === null && sleepRemainingSeconds === null
                      ? 'border-zinc-700 bg-zinc-800 text-zinc-100'
                      : 'border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-zinc-800/80 bg-zinc-950/50 p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-300">5-Band EQ</span>
            <button
              type="button"
              onClick={onResetEq}
              className="inline-flex items-center gap-1 text-[11px] text-zinc-500 transition-colors hover:text-zinc-200"
            >
              <RotateCcw className="h-3 w-3" />
              Flat
            </button>
          </div>

          <div className="space-y-2.5">
            {EQ_BANDS.map((band, index) => (
              <div key={band.frequency} className="flex items-center gap-3 text-xs">
                <span className="w-14 shrink-0 font-mono text-[11px] text-zinc-500">
                  {band.label}
                </span>
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={0.5}
                  value={eqGains[index]}
                  onChange={(e) => onSetEqBand(index, Number(e.target.value))}
                  aria-label={`${band.label} EQ gain`}
                  className="h-1 flex-1 cursor-pointer accent-zinc-200"
                />
                <span className="w-12 text-right font-mono text-[11px] tabular-nums text-zinc-300">
                  {eqGains[index] > 0 ? `+${eqGains[index]}` : eqGains[index]} dB
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
