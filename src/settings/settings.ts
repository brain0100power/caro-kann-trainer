import type { VariationId } from '../repertoire/types';
import type { Style } from '../opponent/frequencies';
import { RATING_GROUPS, SPEEDS, type Filters } from '../opponent/statistics';
import type { HintLevel, Retries } from '../training/exercise';

export type Volume = 'off' | 'quiet' | 'normal';

export interface Settings {
  /** Length of the daily training. */
  sessionMinutes: number;
  /** The daily training is filled up to this many exercises, even if less is due. */
  dailyMinimum: number;
  /** Relative weights of the parts of the daily training. 0 switches a part off. */
  shares: { reviews: number; fresh: number; simulation: number; mistakes: number };
  /** Upper limit of new positions: per day in daily training, per session in drills. */
  newPositions: number;
  /** Estimated recall in percent at which a position is due again. */
  retention: number;
  /** Exercises per drill, mistake or simulation session, not counting repeats. */
  exercises: number;
  /** Games that the move statistics are taken from. */
  filters: Filters;
  style: Style;
  variations: VariationId[];
  retries: Retries;
  repeatMissed: boolean;
  /** Simulated games go on by themselves after a correct move. */
  autoContinue: boolean;
  maxHint: HintLevel;
  orientation: 'black' | 'white';
  theme: 'system' | 'light' | 'dark';
  sound: Volume;
  /** Animations and combo messages after correct moves. */
  celebrate: boolean;
  /** Balance bar next to the board. */
  showBalance: boolean;
  /** Strength of the computer in middlegames. Null: same as the ratings chosen for the opponent. */
  engineElo: number | null;
  /** Names on the sites that games are imported from. */
  names: { chesscom: string; lichess: string };
}

export const ALL_VARIATIONS: readonly VariationId[] = ['sidelines', 'advance', 'classical', 'exchange', 'panov', 'fantasy', 'two-knights'];
export const LIMITS = { sessionMinutes: [5, 60], dailyMinimum: [0, 50], shares: [0, 100], newPositions: [0, 30], retention: [80, 95], exercises: [5, 50], engineElo: [600, 3000] } as const;

export const DEFAULT_SETTINGS: Settings = {
  sessionMinutes: 20,
  dailyMinimum: 15,
  shares: { reviews: 40, fresh: 25, simulation: 25, mistakes: 10 },
  newPositions: 12,
  retention: 90,
  exercises: 15,
  filters: { database: 'lichess', ratingFrom: 1400, ratingTo: 1600, speeds: ['blitz', 'rapid'] },
  style: 'realistic',
  variations: [...ALL_VARIATIONS],
  retries: 'once',
  repeatMissed: true,
  autoContinue: true,
  maxHint: 3,
  orientation: 'black',
  theme: 'system',
  sound: 'normal',
  celebrate: true,
  showBalance: true,
  engineElo: null,
  names: { chesscom: '', lichess: '' },
};

export const MAX_NAME = 40;

/** Turns any stored or imported value into valid settings, field by field. */
export function normalizeSettings(value: unknown): Settings {
  const raw = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  const int = (v: unknown, [min, max]: readonly [number, number], fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
  const oneOf = <T>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);

  const rawShares = (typeof raw.shares === 'object' && raw.shares !== null ? raw.shares : {}) as Record<string, unknown>;
  const shares = {
    reviews: int(rawShares.reviews, LIMITS.shares, d.shares.reviews),
    fresh: int(rawShares.fresh, LIMITS.shares, d.shares.fresh),
    simulation: int(rawShares.simulation, LIMITS.shares, d.shares.simulation),
    mistakes: int(rawShares.mistakes, LIMITS.shares, d.shares.mistakes),
  };
  const rawNames = (typeof raw.names === 'object' && raw.names !== null ? raw.names : {}) as Record<string, unknown>;
  const name = (site: string): string => (typeof rawNames[site] === 'string' ? rawNames[site].trim().slice(0, MAX_NAME) : '');
  const rawFilters = (typeof raw.filters === 'object' && raw.filters !== null ? raw.filters : {}) as Record<string, unknown>;
  const ratingFrom = oneOf(rawFilters.ratingFrom, RATING_GROUPS, d.filters.ratingFrom);
  const ratingTo = oneOf(rawFilters.ratingTo, RATING_GROUPS, d.filters.ratingTo);
  const speeds = SPEEDS.filter((s) => Array.isArray(rawFilters.speeds) && (rawFilters.speeds as unknown[]).includes(s));
  const chosen = Array.isArray(raw.variations) ? ALL_VARIATIONS.filter((v) => (raw.variations as unknown[]).includes(v)) : [];
  return {
    sessionMinutes: int(raw.sessionMinutes, LIMITS.sessionMinutes, d.sessionMinutes),
    dailyMinimum: int(raw.dailyMinimum, LIMITS.dailyMinimum, d.dailyMinimum),
    // Without any part there would be nothing to train.
    shares: Object.values(shares).some((n) => n > 0) ? shares : { ...d.shares },
    newPositions: int(raw.newPositions, LIMITS.newPositions, d.newPositions),
    retention: int(raw.retention, LIMITS.retention, d.retention),
    exercises: int(raw.exercises, LIMITS.exercises, d.exercises),
    filters: {
      database: oneOf(rawFilters.database, ['lichess', 'masters'], d.filters.database),
      ratingFrom,
      ratingTo: ratingTo < ratingFrom ? ratingFrom : ratingTo,
      speeds: speeds.length > 0 ? speeds : [...d.filters.speeds],
    },
    style: oneOf(raw.style, ['main', 'realistic', 'varied', 'even'], d.style),
    variations: chosen.length > 0 ? chosen : [...ALL_VARIATIONS],
    retries: oneOf(raw.retries, ['none', 'once', 'unlimited'], d.retries),
    repeatMissed: typeof raw.repeatMissed === 'boolean' ? raw.repeatMissed : d.repeatMissed,
    autoContinue: typeof raw.autoContinue === 'boolean' ? raw.autoContinue : d.autoContinue,
    maxHint: oneOf(raw.maxHint, [0, 1, 2, 3], d.maxHint),
    orientation: oneOf(raw.orientation, ['black', 'white'], d.orientation),
    theme: oneOf(raw.theme, ['system', 'light', 'dark'], d.theme),
    sound: oneOf(raw.sound, ['off', 'quiet', 'normal'], d.sound),
    celebrate: typeof raw.celebrate === 'boolean' ? raw.celebrate : d.celebrate,
    showBalance: typeof raw.showBalance === 'boolean' ? raw.showBalance : d.showBalance,
    engineElo: typeof raw.engineElo === 'number' && Number.isFinite(raw.engineElo) ? int(raw.engineElo, LIMITS.engineElo, 1500) : null,
    names: { chesscom: name('chesscom'), lichess: name('lichess') },
  };
}
