import { trainingDay } from '../learning/memory';
import type { Attempt } from './attempts';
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

/** Training days in a row, up to today. Before today's first exercise, yesterday still counts. */
export function dayStreak(attempts: readonly { at: number }[], now: number): number {
  const days = new Set(attempts.map((a) => trainingDay(a.at)));
  const today = trainingDay(now);
  let day = days.has(today) ? today : today - 1;
  let count = 0;
  while (days.has(day--)) count++;
  return count;
}
