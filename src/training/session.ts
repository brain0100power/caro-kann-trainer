import type { Attempt } from './attempts';
import { startExercise, type Exercise, type Outcome } from './exercise';

export interface SessionItem {
  positionId: string;
  repeat: boolean;
}

export interface Session {
  id: string;
  startedAt: number;
  queue: SessionItem[];
  index: number;
  exercise: Exercise;
  /** One entry per finished exercise, in order. */
  results: { item: SessionItem; outcome: Outcome }[];
}

/** Stored summary of a session. */
export interface SessionRecord {
  id: string;
  startedAt: number;
  finishedAt: number | null;
  planned: number;
}

export function startSession(id: string, positionIds: readonly string[], now: number): Session | null {
  const first = positionIds[0];
  if (first === undefined) return null;
  return {
    id,
    startedAt: now,
    queue: positionIds.map((positionId) => ({ positionId, repeat: false })),
    index: 0,
    exercise: startExercise(first, now),
    results: [],
  };
}

/**
 * Stores the updated exercise. When it has just ended, records the result once
 * and, if wanted, queues a missed position for one second look.
 */
export function updateExercise(session: Session, exercise: Exercise, repeatMissed: boolean): Session {
  if (!exercise.outcome || session.exercise.outcome) return { ...session, exercise };
  const item = session.queue[session.index]!;
  const missed = exercise.outcome !== 'unaided' && exercise.outcome !== 'skipped';
  return {
    ...session,
    exercise,
    results: [...session.results, { item, outcome: exercise.outcome }],
    queue: missed && repeatMissed && !item.repeat ? [...session.queue, { positionId: item.positionId, repeat: true }] : session.queue,
  };
}

export const isFinished = (s: Session): boolean => s.index >= s.queue.length;

export function nextExercise(session: Session, now: number): Session {
  if (!session.exercise.outcome) return session;
  const index = session.index + 1;
  const item = session.queue[index];
  return { ...session, index, exercise: item ? startExercise(item.positionId, now) : session.exercise };
}

export function toAttempt(session: Session, id: string, now: number, repertoireVersion: string): Attempt {
  const ex = session.exercise;
  if (!ex.outcome) throw new Error('The exercise is not finished');
  return {
    id,
    sessionId: session.id,
    positionId: ex.positionId,
    at: now,
    outcome: ex.outcome,
    hints: ex.hints,
    wrongMoves: ex.wrongMoves,
    answer: ex.answer?.san ?? null,
    durationMs: Math.max(0, now - ex.startedAt),
    repeat: session.queue[session.index]!.repeat,
    repertoireVersion,
  };
}

/** Counts first looks only, so repeats cannot improve the result. */
export function sessionSummary(session: Session): { total: number; counts: Record<Outcome, number>; missed: string[] } {
  const counts: Record<Outcome, number> = { unaided: 0, hinted: 0, retried: 0, failed: 0, skipped: 0 };
  const missed: string[] = [];
  const first = session.results.filter((r) => !r.item.repeat);
  for (const r of first) {
    counts[r.outcome]++;
    if (r.outcome !== 'unaided') missed.push(r.item.positionId);
  }
  return { total: first.length, counts, missed };
}
