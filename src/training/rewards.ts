import { MASTERED_STABILITY, RESOLVED_AFTER, isOpenMistake, needsPractice, replayAttempts, retrievability, trainingDay, type Memory } from '../learning/memory';
import type { Attempt } from './attempts';
import type { Outcome } from './exercise';
import type { Session } from './session';

/** Correct answers in a row that make up one phrase: five notes, five segments above the board. */
export const MILESTONE = 5;

/** Unaided first looks in a row, up to now. Repeats and skips neither add nor end it. */
export function currentCombo({ results }: Pick<Session, 'results'>): number {
  const outcomes = results.filter((r) => !r.item.repeat && r.outcome !== 'skipped').map((r) => r.outcome === 'unaided');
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

/** Days with training. Only ever grows, so a day off costs nothing. */
export const daysTrained = (attempts: readonly { at: number }[]): number => new Set(attempts.map((a) => trainingDay(a.at))).size;

/**
 * How much an answer proves, which decides how strongly it is rewarded:
 * - `mastered`: the memory has just become solid.
 * - `fixed`: a mistake solved without help for the first time.
 * - `hard`: recalled although it was probably fading, long ago, or trouble before.
 * - `clean`: any other move found without help.
 * - `echo`: right, but seen earlier today.
 * - `helped`: found with a hint or after a wrong move.
 */
export type Tier = 'mastered' | 'fixed' | 'hard' | 'clean' | 'echo' | 'helped' | 'none';

export interface Grade {
  tier: Tier;
  /** Why it was hard, from real data. */
  reason: { days: number } | 'trouble' | null;
}

/** Below this estimated recall, or after this many days, an answer counts as hard. */
const HARD = { recall: 0.85, days: 14 };

export const isSolid = (m: Memory): boolean => m.streak >= RESOLVED_AFTER && m.stability >= MASTERED_STABILITY;

/** Grades all answers by replaying them, like the memory. Nothing is stored. */
export function gradeAnswers(attempts: readonly Attempt[]): Map<string, Grade> {
  const memory = new Map<string, { before: Memory | undefined; after: Memory }>();
  replayAttempts(attempts, (a, before, after) => memory.set(a.id, { before, after }));

  const grades = new Map<string, Grade>();
  const seen = new Set<string>();
  for (const a of [...attempts].sort((x, y) => x.at - y.at)) {
    const day = trainingDay(a.at);
    const key = `${day} ${a.positionId}`;
    const again = a.repeat || seen.has(key);
    seen.add(key);
    grades.set(a.id, gradeOne(a, day, again, memory.get(a.id)));
  }
  return grades;
}

function gradeOne(a: Attempt, day: number, again: boolean, memory: { before: Memory | undefined; after: Memory } | undefined): Grade {
  const plain = (tier: Tier): Grade => ({ tier, reason: null });
  if (a.outcome === 'hinted' || a.outcome === 'retried') return plain('helped');
  if (a.outcome !== 'unaided') return plain('none');
  if (again || !memory) return plain('echo');
  const { before, after } = memory;
  if (!before) return plain('clean');
  if (isSolid(after) && !isSolid(before)) return plain('mastered');
  if (needsPractice(before)) return plain('fixed');
  const days = day - before.lastDay;
  if (isOpenMistake(before)) return { tier: 'hard', reason: 'trouble' };
  if (days >= HARD.days || retrievability(before, day) < HARD.recall) return { tier: 'hard', reason: { days } };
  return plain('clean');
}

/** The five segments above the board: how many are filled, and in which round of five. */
export const phraseOf = (run: number): { filled: number; round: number } => ({ filled: run % MILESTONE, round: Math.floor(run / MILESTONE) });

/** How well a position is known, as shown on the repertoire map. Days off never lower it. */
export type Strength = 'new' | 'seen' | 'holding' | 'mastered';
const ORDER: readonly Strength[] = ['new', 'seen', 'holding', 'mastered'];
const HOLDING_STABILITY = 7;
export function strengthOf(m: Memory | undefined): Strength {
  if (!m) return 'new';
  if (isSolid(m)) return 'mastered';
  return m.streak >= RESOLVED_AFTER && m.stability >= HOLDING_STABILITY ? 'holding' : 'seen';
}

/** Positions that are known better after the session than before it. Seeing one for the first time and missing it is no step up. */
export function movedUp(attempts: readonly Attempt[], sessionId: string): Set<string> {
  const before = replayAttempts(attempts.filter((a) => a.sessionId !== sessionId));
  const after = replayAttempts(attempts);
  const rank = (m: Memory | undefined) => ORDER.indexOf(strengthOf(m));
  return new Set([...after.keys()].filter((id) => after.get(id)!.fixed && rank(after.get(id)) > rank(before.get(id))));
}

/** What the strip of a session shows for one answer. */
export type Mark = 'clean' | 'hard' | 'big' | 'helped' | 'none';
export const markOf = (tier: Tier): Mark => (tier === 'mastered' || tier === 'fixed' ? 'big' : tier === 'echo' ? 'clean' : tier);
/** Without a grade, as in Punish, the outcome alone decides. */
export const markOfOutcome = (o: Outcome): Mark => (o === 'unaided' ? 'clean' : o === 'hinted' || o === 'retried' ? 'helped' : 'none');
