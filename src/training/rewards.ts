import { MASTERED_STABILITY, RESOLVED_AFTER, needsPractice, replayAttempts, trainingDay, type Memory } from '../learning/memory';
import type { PuzzleAttempt } from '../punish/session';
import type { Attempt } from './attempts';
import type { Outcome } from './exercise';
import type { Session } from './session';

/** Every this many correct answers in a row there is a bigger celebration. */
export const MILESTONE = 5;

/** Unaided first looks in a row, up to now. Repeats and skips neither add nor end it. */
export function currentCombo(session: Session): number {
  const outcomes = session.results.filter((r) => !r.item.repeat && r.outcome !== 'skipped').map((r) => r.outcome === 'unaided');
  return outcomes.length - (outcomes.lastIndexOf(false) + 1);
}

/** Longest such run within one session. */
export function bestCombo(attempts: readonly Attempt[]): number {
  let best = 0;
  const runs = new Map<string, number>();
  for (const a of [...attempts].sort((x, y) => x.at - y.at)) {
    if (a.repeat || a.outcome === 'skipped') continue;
    const run = a.outcome === 'unaided' ? (runs.get(a.sessionId) ?? 0) + 1 : 0;
    runs.set(a.sessionId, run);
    best = Math.max(best, run);
  }
  return best;
}

/** How hot a run is: 0 (cold) to 3. */
export const heatOf = (run: number): 0 | 1 | 2 | 3 => (run >= 2 * MILESTONE ? 3 : run >= MILESTONE ? 2 : run >= 3 ? 1 : 0);

/** Training days in a row, up to today. Before today's first exercise, yesterday still counts. */
export function dayStreak(attempts: readonly { at: number }[], now: number): number {
  const days = new Set(attempts.map((a) => trainingDay(a.at)));
  const today = trainingDay(now);
  let day = days.has(today) ? today : today - 1;
  let count = 0;
  while (days.has(day--)) count++;
  return count;
}

export const POINTS = {
  /** Unaided, first look of the day. */
  move: 10,
  punish: 15,
  /** Found with help or after a wrong move, or solved again on the same day. */
  small: 3,
  /** Extra for each move of the run before this one, up to a limit. */
  runLimit: 10,
  fixed: 10,
  mastered: 25,
  /** A lucky answer counts this many times. */
  lucky: 3,
} as const;
/** One in this many full answers is lucky. */
const LUCKY_ONE_IN = 10;

/** Special moments, most important first. */
export const HIGHLIGHTS = ['level', 'mastered', 'fixed', 'record', 'run', 'lucky'] as const;
export type Highlight = (typeof HIGHLIGHTS)[number];

/** What one answer earned. */
export interface Reward {
  sessionId: string;
  points: number;
  /** Unaided answers in a row in this session, including this one. */
  run: number;
  highlights: Highlight[];
  /** All points up to and including this answer. */
  total: number;
}

export interface Score {
  total: number;
  /** By id of the attempt. */
  rewards: Map<string, Reward>;
  /** Points per training day. */
  days: Map<number, number>;
}

/** Points needed to reach a level: 0, 100, 300, 600, 1000, ... */
const threshold = (level: number): number => 50 * level * (level - 1);
const RANKS = [[30, 'King'], [20, 'Queen'], [15, 'Rook'], [10, 'Bishop'], [5, 'Knight'], [1, 'Pawn']] as const;

export interface Level {
  level: number;
  rank: string;
  /** Points since this level began, and how many it takes to the next one. */
  into: number;
  size: number;
}
export function levelOf(total: number): Level {
  const level = Math.floor((1 + Math.sqrt(1 + total / 12.5)) / 2);
  return { level, rank: RANKS.find(([from]) => level >= from)![1], into: total - threshold(level), size: 100 * level };
}

/** Decided by the random id of the attempt, so that it is a surprise, but stays the same when points are counted again. */
export function isLucky(id: string): boolean {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return (hash >>> 0) % LUCKY_ONE_IN === 0;
}

const isSolid = (m: Memory | undefined): boolean => m !== undefined && m.streak >= RESOLVED_AFTER && m.stability >= MASTERED_STABILITY;

interface Answer {
  id: string;
  sessionId: string;
  at: number;
  outcome: Outcome;
  subject: string;
  kind: 'move' | 'punish';
  repeat: boolean;
}

/**
 * Counts all points from the beginning, like the memory. Nothing is stored, so
 * earlier training counts too and a backup needs no extra data.
 *
 * Full points only for the first look at a position on a day. More would reward
 * answering the same easy position over and over.
 */
export function countPoints(attempts: readonly Attempt[], puzzleAttempts: readonly PuzzleAttempt[]): Score {
  const progress = new Map<string, Highlight>();
  replayAttempts(attempts, (a, before, after) => {
    if (a.outcome !== 'unaided') return;
    if (isSolid(after) && !isSolid(before)) progress.set(a.id, 'mastered');
    else if (before && needsPractice(before)) progress.set(a.id, 'fixed');
  });

  const answers: Answer[] = [
    ...attempts.map(({ id, sessionId, at, outcome, positionId, repeat }) => ({ id, sessionId, at, outcome, repeat, subject: positionId, kind: 'move' as const })),
    ...puzzleAttempts.map(({ id, sessionId, at, outcome, puzzleId }) => ({ id, sessionId, at, outcome, repeat: false, subject: puzzleId, kind: 'punish' as const })),
  ].sort((a, b) => a.at - b.at);

  const rewards = new Map<string, Reward>();
  const days = new Map<number, number>();
  const seen = new Set<string>();
  /** Running and longest finished run, for repertoire moves and Punish separately. */
  const runs = { move: { session: '', run: 0, best: 0 }, punish: { session: '', run: 0, best: 0 } };
  let total = 0;

  for (const a of answers) {
    const day = trainingDay(a.at);
    const key = `${a.kind} ${day} ${a.subject}`;
    const again = seen.has(key);
    seen.add(key);

    const unaided = a.outcome === 'unaided';
    const counts = !a.repeat && a.outcome !== 'skipped';
    const r = runs[a.kind];
    if (r.session !== a.sessionId || (counts && !unaided)) {
      r.best = Math.max(r.best, r.run);
      r.run = 0;
      r.session = a.sessionId;
    }
    if (counts && unaided) r.run++;

    const found = new Set<Highlight>();
    let points = 0;
    if (unaided && counts) {
      const special = progress.get(a.id);
      if (special) found.add(special);
      if (r.run === Math.max(r.best + 1, MILESTONE)) found.add('record');
      else if (r.run % MILESTONE === 0) found.add('run');
      if (again) points = POINTS.small;
      else {
        points = POINTS[a.kind] + Math.min(r.run - 1, POINTS.runLimit);
        if (special === 'mastered' || special === 'fixed') points += POINTS[special];
        if (isLucky(a.id)) {
          found.add('lucky');
          points *= POINTS.lucky;
        }
      }
    } else if (unaided || (!again && (a.outcome === 'hinted' || a.outcome === 'retried'))) points = POINTS.small;

    if (levelOf(total + points).level > levelOf(total).level) found.add('level');
    total += points;
    days.set(day, (days.get(day) ?? 0) + points);
    rewards.set(a.id, { sessionId: a.sessionId, points, run: r.run, highlights: HIGHLIGHTS.filter((h) => found.has(h)), total });
  }
  return { total, rewards, days };
}

/** Points of today, and whether no earlier day had as many. The very first day is no record. */
export function pointsToday({ days }: Score, now: number): { points: number; best: boolean } {
  const today = trainingDay(now);
  const points = days.get(today) ?? 0;
  const earlier = [...days].filter(([day]) => day < today).map(([, n]) => n);
  return { points, best: points > 0 && earlier.length > 0 && points > Math.max(...earlier) };
}
