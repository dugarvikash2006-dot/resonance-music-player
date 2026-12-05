import { useMemo, useState } from 'react';
import { Brain, Play, Radio, Sparkles, X } from 'lucide-react';
import type {
  AudioMode,
  ListeningLogRecord,
  TasteWeightRecord,
  TrackRecord,
} from '../db/db';
import { buildCuratedMixes, type CuratedMix } from '../engine/tasteMath';
import { getTimeBucket } from '../utils/analytics';
import { formatDuration } from '../utils/format';
import { SimilarDiscovery } from './SimilarDiscovery';

interface MixesPanelProps {
  tracks: TrackRecord[];
  logs: ListeningLogRecord[];
  weights: TasteWeightRecord[];
  currentTrack: TrackRecord | null;
  audioMode: AudioMode;
  activeMixId: string | null;
  activeRadioSeedId: string | null;
  onPlayMix: (mix: CuratedMix, startTrackId?: string) => void;
  onPlayTrack: (track: TrackRecord) => void;
  onStartVibeRadio: (seedTrack: TrackRecord) => void;
  onClearSpecialQueue: () => void;
}

const BUCKET_LABELS: Record<string, string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  late_night: 'Late Night',
};

export function MixesPanel({
  tracks,
  logs,
  weights,
  currentTrack,
  audioMode,
  activeMixId,
  activeRadioSeedId,
  onPlayMix,
  onPlayTrack,
  onStartVibeRadio,
  onClearSpecialQueue,
}: MixesPanelProps) {
  const [selectedSeedId, setSelectedSeedId] = useState<string>('');
  const currentBucket = getTimeBucket();

  const mixes = useMemo(
    () => buildCuratedMixes(tracks, logs, weights),
    [tracks, logs, weights],
  );

  const resolvedSeedId = tracks.some((t) => t.id === selectedSeedId)
    ? selectedSeedId
    : (currentTrack?.id ?? tracks[0]?.id ?? '');

  const seedTrack = tracks.find((t) => t.id === resolvedSeedId) ?? null;
  const activeRadioSeed = activeRadioSeedId
    ? tracks.find((t) => t.id === activeRadioSeedId) ?? null
    : null;

  const topAffinities = useMemo(() => {
    const contextWeights = weights.filter(
      (w) =>
        w.timeBucket === currentBucket &&
        w.audioMode === audioMode &&
        (w.featureKey.startsWith('artist:') || w.featureKey.startsWith('bpm:')),
    );
    return [...contextWeights]
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 6);
  }, [weights, currentBucket, audioMode]);

  return (
    <div className="space-y-6">
      {/* 1-Song Vibe Radio */}
      <section className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/70 pb-4">
          <div className="flex items-center gap-2">
            <Radio className="h-4 w-4 text-zinc-400" />
            <div>
              <h2 className="text-sm font-medium tracking-wide text-zinc-100">
                1-Song Vibe Radio
              </h2>
              <p className="text-xs text-zinc-500">
                Builds an offline similarity queue from your library anchored to one seed song.
              </p>
            </div>
          </div>

          {activeRadioSeed && (
            <button
              type="button"
              onClick={onClearSpecialQueue}
              className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1 text-[11px] text-zinc-200 hover:border-zinc-600"
            >
              <span>Radio: {activeRadioSeed.title}</span>
              <X className="h-3 w-3 text-zinc-400" />
            </button>
          )}
        </div>

        {tracks.length === 0 ? (
          <p className="py-8 text-center text-xs text-zinc-500">
            Import local tracks to launch Vibe Radio.
          </p>
        ) : (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <select
              aria-label="Select seed song for Vibe Radio"
              value={resolvedSeedId}
              onChange={(e) => setSelectedSeedId(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-xs text-zinc-200 focus:border-zinc-600 focus:outline-none"
            >
              {tracks.map((track) => (
                <option key={track.id} value={track.id}>
                  {track.title} — {track.artist}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={!seedTrack}
              onClick={() => seedTrack && onStartVibeRadio(seedTrack)}
              className="inline-flex items-center gap-2 rounded-lg bg-zinc-100 px-3.5 py-2 text-xs font-medium text-zinc-950 transition-colors hover:bg-white disabled:opacity-40"
            >
              <Radio className="h-3.5 w-3.5" />
              Start Radio
            </button>
          </div>
        )}
      </section>

      {/* Curated Mixes */}
      <section className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-6">
        <div className="flex items-center gap-2 border-b border-zinc-800/70 pb-4">
          <Sparkles className="h-4 w-4 text-zinc-400" />
          <h2 className="text-sm font-medium tracking-wide text-zinc-100">
            Curated Mixes
          </h2>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {mixes.map((mix) => {
            const isActive = activeMixId === mix.id;
            return (
              <div
                key={mix.id}
                className={`flex flex-col justify-between rounded-xl border p-4 transition-colors ${
                  isActive
                    ? 'border-zinc-600 bg-zinc-900/90'
                    : 'border-zinc-800/80 bg-zinc-950/60'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-medium text-zinc-100">{mix.name}</h3>
                    <span className="font-mono text-[11px] text-zinc-500">
                      {mix.tracks.length}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                    {mix.description}
                  </p>

                  {mix.tracks.length > 0 && (
                    <ul className="mt-3 space-y-1 border-t border-zinc-800/60 pt-2.5">
                      {mix.tracks.slice(0, 4).map((t) => (
                        <li key={t.id}>
                          <button
                            type="button"
                            onClick={() => onPlayMix(mix, t.id)}
                            className="flex w-full items-center justify-between gap-2 rounded px-1.5 py-1 text-left text-xs text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
                          >
                            <span className="truncate">{t.title}</span>
                            <span className="shrink-0 font-mono text-[10px] text-zinc-600">
                              {formatDuration(t.duration)}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <button
                  type="button"
                  disabled={mix.tracks.length === 0}
                  onClick={() => onPlayMix(mix)}
                  className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-800 disabled:opacity-40"
                >
                  <Play className="h-3 w-3 fill-current" />
                  {isActive ? 'Playing Mix' : 'Play Mix'}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Self-Training Taste Profile */}
      <section className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/70 pb-4">
          <div className="flex items-center gap-2">
            <Brain className="h-4 w-4 text-zinc-400" />
            <h2 className="text-sm font-medium tracking-wide text-zinc-100">
              Adaptive Taste Model
            </h2>
          </div>
          <span className="font-mono text-[11px] text-zinc-500">
            {BUCKET_LABELS[currentBucket]} · {audioMode === 'slowed_reverb' ? 'Slowed + Reverb' : 'Normal'} · {weights.length} learned weights
          </span>
        </div>

        {topAffinities.length === 0 ? (
          <p className="py-6 text-center text-xs text-zinc-500">
            No learned weights for this time &amp; mode yet. Listen, rewind, or skip tracks to train your model.
          </p>
        ) : (
          <div className="mt-4 flex flex-wrap gap-2">
            {topAffinities.map((item) => (
              <span
                key={item.id}
                className="inline-flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950/70 px-3 py-1.5 text-xs text-zinc-300"
              >
                <span className="truncate">{item.featureKey.replace(/^(artist|bpm):/, '')}</span>
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    item.weight >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {item.weight >= 0 ? '+' : ''}
                  {item.weight.toFixed(2)}
                </span>
              </span>
            ))}
          </div>
        )}
      </section>

      <SimilarDiscovery
        seedTrack={seedTrack}
        allTracks={tracks}
        onPlayTrack={onPlayTrack}
      />
    </div>
  );
}
