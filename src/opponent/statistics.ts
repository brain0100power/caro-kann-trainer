import type { GraphNode, RepertoireGraph } from '../repertoire/types';
import { sideToMove } from '../chess/position';

export const SPEEDS = ['bullet', 'blitz', 'rapid', 'classical', 'correspondence'] as const;
export type Speed = (typeof SPEEDS)[number];
/** Rating groups of the Lichess explorer. Each reaches up to the next one. */
export const RATING_GROUPS = [0, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2500] as const;
export type RatingGroup = (typeof RATING_GROUPS)[number];

export interface Filters {
  database: 'lichess' | 'masters';
  /** Lowest and highest rating group, both included. */
  ratingFrom: RatingGroup;
  ratingTo: RatingGroup;
  speeds: Speed[];
}

/** Games that reached one position with White to move, and what White played. */
export interface PositionStatistics {
  total: number;
  /** Games per move, by SAN. */
  moves: Record<string, number>;
  fetchedAt: number;
}

export interface Statistics {
  /** See filterKey. */
  key: string;
  positions: Record<string, PositionStatistics>;
  /** Set while a download is unfinished: positions fetched earlier than this are still to be replaced. */
  refreshBefore?: number;
}

/** Where the move frequencies come from, if at least some come from games. */
export interface Source {
  games: string;
  /** Positions with enough games, out of all in which White moves. */
  used: number;
  total: number;
}

export const ratingGroups = (f: Filters): RatingGroup[] => RATING_GROUPS.filter((r) => r >= f.ratingFrom && r <= f.ratingTo);

/** Identifies the data that a selection asks for. Rating and speed do not apply to master games. */
export const filterKey = (f: Filters): string =>
  f.database === 'masters' ? 'masters' : `lichess ${ratingGroups(f).join(',')} ${SPEEDS.filter((s) => f.speeds.includes(s)).join(',')}`;

/** First rating that is no longer included, or null without an upper limit. */
export const ratingLimit = (to: RatingGroup): number | null => RATING_GROUPS[RATING_GROUPS.indexOf(to) + 1] ?? null;

/** One rating that stands for the chosen group of players, to pick exercises and the strength of the computer. */
export function typicalRating(f: Filters): number {
  if (f.database === 'masters') return 2400;
  const from = f.ratingFrom === 0 ? 800 : f.ratingFrom;
  const to = ratingLimit(f.ratingTo) ?? 2600;
  return Math.round((from + Math.max(from, to)) / 2);
}

/** Completes "White's moves in ...". */
export function describeFilters(f: Filters): string {
  if (f.database === 'masters') return 'master games';
  const limit = ratingLimit(f.ratingTo);
  const rating = f.ratingFrom === 0 ? (limit ? `below ${limit}` : 'of all ratings') : limit ? `rated ${f.ratingFrom} to ${limit}` : `rated ${f.ratingFrom} or more`;
  return `games of Lichess players ${rating} (${SPEEDS.filter((s) => f.speeds.includes(s)).join(', ')})`;
}

/** Positions in which White chooses. The first move is left out: training always starts after 1.e4. */
export const whiteNodes = (graph: RepertoireGraph): GraphNode[] =>
  [...graph.nodes.values()].filter((n) => n.key !== graph.rootKey && n.edges.length > 0 && sideToMove(n.fen) === 'w');

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

export function isStatistics(value: unknown): value is Statistics {
  const s = value as Statistics | null;
  if (typeof s !== 'object' || s === null || typeof s.key !== 'string' || typeof s.positions !== 'object' || s.positions === null || (s.refreshBefore !== undefined && !isCount(s.refreshBefore))) return false;
  return Object.values(s.positions).every(
    (p: PositionStatistics | null) =>
      typeof p === 'object' && p !== null && isCount(p.total) && isCount(p.fetchedAt) && typeof p.moves === 'object' && p.moves !== null && Object.values(p.moves).every(isCount),
  );
}
