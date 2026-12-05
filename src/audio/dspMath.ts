export const EQ_BANDS = [
  { frequency: 60, type: 'lowshelf', label: '60 Hz' },
  { frequency: 230, type: 'peaking', label: '230 Hz' },
  { frequency: 910, type: 'peaking', label: '910 Hz' },
  { frequency: 3600, type: 'peaking', label: '3.6 kHz' },
  { frequency: 14000, type: 'highshelf', label: '14 kHz' },
] as const;

export type EqGains = [number, number, number, number, number];

export const DEFAULT_EQ_GAINS: EqGains = [0, 0, 0, 0, 0];

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function clampEqGain(db: number): number {
  return clamp(db, -12, 12);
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
