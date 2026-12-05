export const EQ_BANDS = [
  { frequency: 31, type: 'lowshelf', label: '31Hz' },
  { frequency: 62, type: 'peaking', label: '62Hz' },
  { frequency: 125, type: 'peaking', label: '125Hz' },
  { frequency: 250, type: 'peaking', label: '250Hz' },
  { frequency: 500, type: 'peaking', label: '500Hz' },
  { frequency: 1000, type: 'peaking', label: '1kHz' },
  { frequency: 2000, type: 'peaking', label: '2kHz' },
  { frequency: 4000, type: 'peaking', label: '4kHz' },
  { frequency: 8000, type: 'peaking', label: '8kHz' },
  { frequency: 16000, type: 'highshelf', label: '16kHz' },
] as const;

export const PEAKING_Q_FACTOR = 1.41;

export type EqGains = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export const DEFAULT_EQ_GAINS: EqGains = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

export type EqPresetCategory = 'Moods & Everyday' | 'Audiophile Profiles';

export interface EqPreset {
  id: string;
  name: string;
  category: EqPresetCategory;
  preampDb: number;
  gains: EqGains;
}

export const EQ_PRESETS: readonly EqPreset[] = [
  {
    id: 'flat',
    name: 'Default (Flat)',
    category: 'Moods & Everyday',
    preampDb: 0,
    gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  {
    id: 'bass-boosted',
    name: 'Bass Boosted',
    category: 'Moods & Everyday',
    preampDb: -6,
    gains: [6, 5, 3, 1, -1, 0, 0, 0, 1, 1],
  },
  {
    id: 'calm-relaxing',
    name: 'Calm & Relaxing',
    category: 'Moods & Everyday',
    preampDb: -2,
    gains: [1, 2, 1, 0, 0, -1, -2, -3, -4, -4],
  },
  {
    id: 'vocal-boost',
    name: 'Vocal Boost (Clear Lyrics)',
    category: 'Moods & Everyday',
    preampDb: -3,
    gains: [-2, -1, -1, 0, 2, 3, 3, 2, 1, 0],
  },
  {
    id: 'party-electronic',
    name: 'Party & Electronic',
    category: 'Moods & Everyday',
    preampDb: -5,
    gains: [5, 4, 1, -1, -2, 0, 1, 3, 4, 4],
  },
  {
    id: 'late-night',
    name: 'Late Night (Low Volume)',
    category: 'Moods & Everyday',
    preampDb: -4,
    gains: [4, 3, 1, 0, -1, -1, 0, 1, 3, 4],
  },
  {
    id: 'bright-crisp',
    name: 'Bright & Crisp',
    category: 'Moods & Everyday',
    preampDb: -4,
    gains: [-1, -1, 0, 0, 0, 1, 2, 3, 4, 4],
  },
  {
    id: 'harman-target',
    name: 'Harman Target (Balanced & Fun)',
    category: 'Audiophile Profiles',
    preampDb: -4,
    gains: [4, 3, 1, -1, 0, 0, 1, 2, 1, 0],
  },
  {
    id: 'studio-reference',
    name: 'Studio Reference (Diffuse Field)',
    category: 'Audiophile Profiles',
    preampDb: -3,
    gains: [-2, -1, 0, 0, 0, 1, 2, 3, 1, -1],
  },
  {
    id: 'warm-tube',
    name: 'Warm Tube (Smooth Highs)',
    category: 'Audiophile Profiles',
    preampDb: -2,
    gains: [2, 2, 1, 1, 0, 0, -1, -2, -3, -3],
  },
  {
    id: 'soundstage-air',
    name: 'Soundstage & Air (High Detail)',
    category: 'Audiophile Profiles',
    preampDb: -4,
    gains: [0, 0, 0, -1, -1, 0, 1, 2, 3, 4],
  },
] as const;

export function findEqPreset(id: string): EqPreset | undefined {
  return EQ_PRESETS.find((preset) => preset.id === id);
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function clampEqGain(db: number): number {
  return clamp(db, -12, 12);
}

export function dbToLinearGain(db: number): number {
  return Math.pow(10, clampEqGain(db) / 20);
}

export function clampCrossfadeSeconds(seconds: number): number {
  return clamp(seconds, 0, 12);
}

/**
 * Computes equal-power crossfade gains where outgoing^2 + incoming^2 = 1.
 */
export function equalPowerGains(progress: number): { outgoing: number; incoming: number } {
  const t = clamp(progress, 0, 1);
  const angle = t * (Math.PI / 2);
  return {
    outgoing: Math.cos(angle),
    incoming: Math.sin(angle),
  };
}

/**
 * Computes smoothed Master Gain during the final sleep-timer fade window.
 */
export function computeSleepFadeGain(
  remainingSeconds: number,
  fadeWindowSeconds: number,
  baseVolume: number,
): number {
  const vol = clamp(baseVolume, 0, 1);
  if (remainingSeconds <= 0) return 0;
  if (fadeWindowSeconds <= 0 || remainingSeconds >= fadeWindowSeconds) return vol;
  const ratio = remainingSeconds / fadeWindowSeconds;
  return vol * ratio;
}
