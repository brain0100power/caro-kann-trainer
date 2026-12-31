import { Rating, type Grade } from 'ts-fsrs';
import { FSRS6Model, FSRS6_DEFAULT_WEIGHTS } from 'ts-fsrs/models/fsrs-6';
import type { Attempt } from '../training/attempts';
import type { Outcome, WrongMove } from '../training/exercise';

const DAY = 86_400_000;

/**
 * Number of the local training day. It starts at 4:00, so training past
 * midnight still belongs to the evening before.
 */
export function trainingDay(at: number): number {
  const d = new Date(at);
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY) - (d.getHours() < 4 ? 1 : 0);
}

/** Whole days only: same-day looks measure short-term memory, which must not lengthen intervals. */
const model = FSRS6Model.create({ config: { weights: [...FSRS6_DEFAULT_WEIGHTS], enableShortTerm: false, numRelearningSteps: 0 } });

/** Recalled unaided on this many separate days since the last problem: no longer an open mistake. */
export const RESOLVED_AFTER = 2;
/** Stability in days (time until estimated recall drops to 90%) needed to count as mastered. */
export const MASTERED_STABILITY = 21;

export interface Memory {
  positionId: string;
  firstDay: number;
  lastDay: number;
  /** First looks, without repeats and skips. */
  looks: number;
  lapses: number;
  /** Days with a first look that was not unaided. Starts again at 0 once the mistake is resolved. */
  problems: number;
  /** Wrong moves on those first looks. */
  wrongMoves: WrongMove[];
  /**
   * Solved unaided since the last problem, on the same day at the earliest in a new session.
   * The position then leaves the list of mistakes, but stays open until `RESOLVED_AFTER`.
   */
  fixed: boolean;
  /** Unaided recalls on separate days since the last problem. */
  streak: number;
  lastProblem: { at: number; day: number; wrongMoves: WrongMove[] } | null;
  stability: number;
  difficulty: number;
}

/**
 * Rating given to FSRS. "Easy" is never used, because nothing reliable tells
 * easy from good. Theme hints leave the move to be recalled (Hard); later hints
 * name the piece, so the move was not recalled (Again).
 */
export function gradeOf(outcome: Exclude<Outcome, 'skipped'>, hints: number): Grade {
  if (outcome === 'unaided') return Rating.Good;
  return outcome === 'hinted' && hints <= 1 ? Rating.Hard : Rating.Again;
}

/**
 * Replays all attempts into one memory state per position. Nothing derived is
 * stored, so the rules can change without losing history.
 *
 * Repeats and skips are ignored. Per training day, a correct answer counts only
 * if the position was not seen earlier that day, and a failure counts once.
 *
 * `onLook` hears about every look that counts, with the memory before and after it.
 */
export function replayAttempts(attempts: readonly Attempt[], onLook?: (attempt: Attempt, before: Memory | undefined, after: Memory) => void): Map<string, Memory> {
  const result = new Map<string, Memory>();
  /** Last day on which a position was seen in any way, including repeats and skips that revealed the move. */
  const seen = new Map<string, number>();
  const failedOn = new Map<string, number>();

  for (const a of [...attempts].sort((x, y) => x.at - y.at)) {
    const id = a.positionId;
    const day = trainingDay(a.at);
    const seenToday = seen.get(id) === day;
    seen.set(id, day);
    if (a.repeat || a.outcome === 'skipped') continue;

    const old = result.get(id);
    // A first look right after a skip follows the revealed move, so it proves nothing.
    const grade = !old && seenToday ? Rating.Again : gradeOf(a.outcome, a.hints);
    const failed = grade === Rating.Again;
    const unaided = a.outcome === 'unaided';
    const streak = unaided ? (old?.streak ?? 0) + (seenToday ? 0 : 1) : 0;
    const open = streak < RESOLVED_AFTER;
    const newProblemDay = !unaided && (!old?.problems || old.lastProblem?.day !== day);
    const counts = failed ? failedOn.get(id) !== day : !seenToday || !old;
    if (failed) failedOn.set(id, day);

    const state = counts
      ? model.step({
          memoryState: old ? { stability: old.stability, difficulty: old.difficulty } : null,
          rating: grade,
          elapsedDays: old ? day - old.lastDay : 0,
        })
      : { stability: old!.stability, difficulty: old!.difficulty };

    const memory: Memory = {
      positionId: id,
      firstDay: old?.firstDay ?? day,
      lastDay: counts ? day : old!.lastDay,
      looks: (old?.looks ?? 0) + 1,
      lapses: (old?.lapses ?? 0) + (counts && failed && old && old.streak > 0 ? 1 : 0),
      problems: open ? (old?.problems ?? 0) + (newProblemDay ? 1 : 0) : 0,
      wrongMoves: open ? [...(old?.wrongMoves ?? []), ...a.wrongMoves] : [],
      fixed: unaided,
      streak,
      lastProblem: unaided ? (old?.lastProblem ?? null) : { at: a.at, day, wrongMoves: a.wrongMoves },
      stability: state.stability,
      difficulty: state.difficulty,
    };
    result.set(id, memory);
    onLook?.(a, old, memory);
  }
  return result;
}

/** Estimated chance of recalling the move on the given day. */
export const retrievability = (m: Memory, day: number): number => model.forgettingCurve(m, Math.max(0, day - m.lastDay));

/** Day on which estimated recall falls to the target. Never earlier than the next day. */
export const dueDay = (m: Memory, targetRetention: number): number => m.lastDay + Math.max(1, Math.round(model.nextInterval(m, targetRetention)));

/** Still has to be solved once without help. */
export const needsPractice = (m: Memory): boolean => m.problems > 0 && !m.fixed;
/** Practised or not, but not yet confirmed on separate days. */
export const isOpenMistake = (m: Memory): boolean => m.problems > 0;
/** Ends when the next review is due, because stability describes the time of the last review. */
export const isMastered = (m: Memory, targetRetention: number, day: number): boolean =>
  m.streak >= RESOLVED_AFTER && m.stability >= MASTERED_STABILITY && dueDay(m, targetRetention) > day;

/** Positions seen on the given day in any way, including skips and repeats. */
export const seenOn = (attempts: readonly Attempt[], day: number): Set<string> =>
  new Set(attempts.filter((a) => trainingDay(a.at) === day).map((a) => a.positionId));
