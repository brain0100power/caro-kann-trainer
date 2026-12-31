import type { VariationId } from '../repertoire/types';
import type { HintLevel, Retries } from '../training/exercise';

export interface Settings {
  /** Exercises per session, not counting repeats. */
  exercises: number;
  /** Upper limit of new positions per session. */
  newPositions: number;
  variations: VariationId[];
  retries: Retries;
  repeatMissed: boolean;
  maxHint: HintLevel;
  orientation: 'black' | 'white';
  theme: 'system' | 'light' | 'dark';
}

export const ALL_VARIATIONS: readonly VariationId[] = ['sidelines', 'advance', 'classical', 'exchange', 'panov', 'fantasy', 'two-knights'];
export const LIMITS = { exercises: [5, 50], newPositions: [0, 30] } as const;

export const DEFAULT_SETTINGS: Settings = {
  exercises: 15,
  newPositions: 8,
  variations: [...ALL_VARIATIONS],
  retries: 'once',
  repeatMissed: true,
  maxHint: 3,
  orientation: 'black',
  theme: 'system',
};

/** Turns any stored or imported value into valid settings, field by field. */
export function normalizeSettings(value: unknown): Settings {
  const raw = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  const int = (v: unknown, [min, max]: readonly [number, number], fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
  const oneOf = <T>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);

  const exercises = int(raw.exercises, LIMITS.exercises, d.exercises);
  const chosen = Array.isArray(raw.variations) ? ALL_VARIATIONS.filter((v) => (raw.variations as unknown[]).includes(v)) : [];
  return {
    exercises,
    newPositions: Math.min(exercises, int(raw.newPositions, LIMITS.newPositions, d.newPositions)),
    variations: chosen.length > 0 ? chosen : [...ALL_VARIATIONS],
    retries: oneOf(raw.retries, ['none', 'once', 'unlimited'], d.retries),
    repeatMissed: typeof raw.repeatMissed === 'boolean' ? raw.repeatMissed : d.repeatMissed,
    maxHint: oneOf(raw.maxHint, [0, 1, 2, 3], d.maxHint),
    orientation: oneOf(raw.orientation, ['black', 'white'], d.orientation),
    theme: oneOf(raw.theme, ['system', 'light', 'dark'], d.theme),
  };
}
