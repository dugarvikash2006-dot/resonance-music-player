import { Power, RotateCcw, Sliders, Sparkles, Timer } from 'lucide-react';
import {
  EQ_BANDS,
  EQ_PRESETS,
  type EqGains,
  type EqPresetCategory,
} from '../audio/dspMath';
import type { AudioMode } from '../db/db';
import { formatDuration } from '../utils/format';

interface DspControlsProps {
  audioMode: AudioMode;
  crossfadeSeconds: number;
  eqPreset: string;
  eqPreampDb: number;
  eqGains: EqGains;
  eqBypassed: boolean;
  reverbWet: number;
  sleepRemainingSeconds: number | null;
  onSetAudioMode: (mode: AudioMode) => void;
  onSetCrossfade: (seconds: number) => void;
  onSelectEqPreset: (presetId: string) => void;
  onSetEqPreamp: (db: number) => void;
  onSetEqBand: (index: number, gainDb: number) => void;
  onToggleEqBypass: () => void;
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

const PRESET_GROUPS: readonly EqPresetCategory[] = [
  'Moods & Everyday',
  'Audiophile Profiles',
];

function formatDb(db: number): string {
  const rounded = Number.isInteger(db) ? db.toFixed(0) : db.toFixed(1);
  return db > 0 ? `+${rounded}` : rounded;
}

export function DspControls({
  audioMode,
  crossfadeSeconds,
  eqPreset,
  eqPreampDb,
  eqGains,
  eqBypassed,
  reverbWet,
  sleepRemainingSeconds,
  onSetAudioMode,
  onSetCrossfade,
  onSelectEqPreset,
  onSetEqPreamp,
  onSetEqBand,
  onToggleEqBypass,
  onResetEq,
  onSetReverbWet,
  onSetSleepTimer,
}: DspControlsProps) {
  return (
    <section className="space-y-6 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-6">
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
                ? 'bg-zinc-100 font-medium text-zinc-950'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Sparkles className="h-3 w-3" />
            Slowed + Reverb
          </button>
        </div>
      </div>

      <div className="grid gap-6 sm:grid-cols-3">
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
            className="mt-2.5 h-1.5 w-full cursor-pointer accent-zinc-200"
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
            className="mt-2.5 h-1.5 w-full cursor-pointer accent-zinc-200"
          />
        </div>

        <div>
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
                className={`rounded-md border px-2 py-1 text-xs transition-colors ${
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

      <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/70 pb-4">
          <div className="flex items-center gap-3">
            <span className="text-xs font-medium tracking-wide text-zinc-200">
              10-Band Graphic Equalizer
            </span>
            <button
              type="button"
              onClick={onToggleEqBypass}
              aria-pressed={!eqBypassed}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                eqBypassed
                  ? 'border-zinc-800 bg-zinc-900 text-zinc-500 hover:text-zinc-300'
                  : 'border-zinc-700 bg-zinc-800 text-zinc-100'
              }`}
            >
              <Power className="h-3 w-3" />
              {eqBypassed ? 'Bypassed' : 'EQ On'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="EQ preset"
              value={eqPreset}
              onChange={(e) => {
                if (e.target.value !== 'custom') {
                  onSelectEqPreset(e.target.value);
                }
              }}
              className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 focus:border-zinc-600 focus:outline-none"
            >
              {eqPreset === 'custom' && (
                <option value="custom">Custom</option>
              )}
              {PRESET_GROUPS.map((category) => (
                <optgroup key={category} label={category}>
                  {EQ_PRESETS.filter((p) => p.category === category).map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>

            <button
              type="button"
              onClick={onResetEq}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-100"
            >
              <RotateCcw className="h-3 w-3" />
              Reset to Flat
            </button>
          </div>
        </div>

        <div
          className={`mt-5 overflow-x-auto pb-1 transition-opacity ${
            eqBypassed ? 'opacity-50' : 'opacity-100'
          }`}
        >
          <div className="flex min-w-[600px] items-stretch justify-between gap-2">
            {/* Master Preamp Column */}
            <div className="flex flex-col items-center gap-2 pr-4 border-r border-zinc-800/80">
              <span className="font-mono text-[11px] tabular-nums text-zinc-300">
                {formatDb(eqPreampDb)}
              </span>
              <input
                type="range"
                min={-12}
                max={12}
                step={0.5}
                value={eqPreampDb}
                onChange={(e) => onSetEqPreamp(Number(e.target.value))}
                aria-label="Preamp gain"
                className="eq-vertical-slider"
              />
              <span className="font-mono text-[11px] font-medium text-zinc-400">
                Preamp
              </span>
            </div>

            {/* 10 ISO Octave Frequency Bands */}
            <div className="grid flex-1 grid-cols-10 gap-1.5 pl-2">
              {EQ_BANDS.map((band, index) => (
                <div key={band.frequency} className="flex flex-col items-center gap-2">
                  <span className="font-mono text-[11px] tabular-nums text-zinc-300">
                    {formatDb(eqGains[index])}
                  </span>
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={0.5}
                    value={eqGains[index]}
                    onChange={(e) => onSetEqBand(index, Number(e.target.value))}
                    aria-label={`${band.label} EQ gain`}
                    className="eq-vertical-slider"
                  />
                  <span className="font-mono text-[11px] text-zinc-500">
                    {band.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
