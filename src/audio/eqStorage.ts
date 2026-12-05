import {
  clampEqGain,
  DEFAULT_EQ_GAINS,
  EQ_BANDS,
  findEqPreset,
  type EqGains,
} from './dspMath';

export interface PersistedEqState {
  presetId: string;
  preampDb: number;
  gains: EqGains;
  bypassed: boolean;
}

const EQ_STORAGE_KEY = 'resonance.eq.v1';

export const DEFAULT_EQ_STATE: PersistedEqState = {
  presetId: 'flat',
  preampDb: 0,
  gains: [...DEFAULT_EQ_GAINS] as EqGains,
  bypassed: false,
};

export function loadEqState(): PersistedEqState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_EQ_STATE, gains: [...DEFAULT_EQ_GAINS] as EqGains };
  }

  try {
    const raw = window.localStorage.getItem(EQ_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_EQ_STATE, gains: [...DEFAULT_EQ_GAINS] as EqGains };
    }

    const parsed = JSON.parse(raw) as Partial<PersistedEqState>;
    const gainsArray = Array.isArray(parsed.gains) ? parsed.gains : [];
    if (gainsArray.length !== EQ_BANDS.length) {
      return { ...DEFAULT_EQ_STATE, gains: [...DEFAULT_EQ_GAINS] as EqGains };
    }

    const gains = gainsArray.map((val) =>
      typeof val === 'number' && Number.isFinite(val) ? clampEqGain(val) : 0,
    ) as EqGains;

    const preampDb =
      typeof parsed.preampDb === 'number' && Number.isFinite(parsed.preampDb)
        ? clampEqGain(parsed.preampDb)
        : 0;

    const presetId =
      typeof parsed.presetId === 'string' &&
      (parsed.presetId === 'custom' || findEqPreset(parsed.presetId) !== undefined)
        ? parsed.presetId
        : 'custom';

    return {
      presetId,
      preampDb,
      gains,
      bypassed: typeof parsed.bypassed === 'boolean' ? parsed.bypassed : false,
    };
  } catch {
    return { ...DEFAULT_EQ_STATE, gains: [...DEFAULT_EQ_GAINS] as EqGains };
  }
}

export function saveEqState(state: PersistedEqState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(EQ_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private-browsing errors
  }
}
