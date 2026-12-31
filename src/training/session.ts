import type { Attempt } from './attempts';
import { hasEvidence, showAnswer, startExercise, type Exercise, type Outcome } from './exercise';

export interface SessionItem {
  positionId: string;
  /** Number of the simulated game this position belongs to. */
  game?: number;
  repeat: boolean;
}

export interface Session {
  id: string;
  mode: SessionMode;
  startedAt: number;
  queue: SessionItem[];
  index: number;
  exercise: Exercise;
  /** Training time after which no further planned position is started. */
  limitMs: number | null;
  /** Time spent so far. Long pauses count only up to a limit. */
  activeMs: number;
  /** Planned positions dropped because the time was up or the user stopped. */
  dropped: number;
  /** One entry per finished exercise, in order. */
  results: { item: SessionItem; outcome: Outcome }[];
}

/** Stored summary of a session. */
export interface SessionRecord {
  id: string;
  startedAt: number;
  finishedAt: number | null;
  planned: number;
  /** Missing in sessions from before Milestone 3. */
  mode?: SessionMode;
}

const MODES = ['daily', 'mistakes', 'drill', 'simulation', 'games'] as const;
export type SessionMode = (typeof MODES)[number];

export function isSessionRecord(value: unknown): value is SessionRecord {
  const s = value as Partial<SessionRecord> | null;
  const isNumber = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  return typeof s === 'object' && s !== null && typeof s.id === 'string' && isNumber(s.startedAt) && (s.finishedAt === null || isNumber(s.finishedAt)) && isNumber(s.planned) && (s.mode === undefined || MODES.includes(s.mode));
}

/** Longer pauses are treated as breaks, not training. */
export const MAX_STEP_MS = 120_000;

export function startSession(id: string, items: readonly SessionItem[], now: number, options: Pick<Session, 'mode' | 'limitMs'>): Session | null {
  const first = items[0];
  if (first === undefined) return null;
  return {
    id,
    startedAt: now,
    queue: [...items],
    index: 0,
    exercise: startExercise(first.positionId, now),
    ...options,
    activeMs: 0,
    dropped: 0,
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

/** Moves on. When the time is up, only repeats of missed positions are still shown. */
export function nextExercise(session: Session, now: number): Session {
  if (!session.exercise.outcome) return session;
  const index = session.index + 1;
  const activeMs = session.activeMs + Math.min(MAX_STEP_MS, Math.max(0, now - session.exercise.startedAt));
  const timeUp = session.limitMs !== null && activeMs >= session.limitMs;
  const queue = timeUp ? session.queue.filter((q, i) => i < index || (q.repeat && q.game === undefined)) : session.queue;
  const item = queue[index];
  const dropped = timeUp ? session.queue.slice(index).filter((q) => !q.repeat).length : 0;
  return {
    ...session,
    index,
    queue,
    activeMs,
    dropped: session.dropped + dropped,
    exercise: item ? startExercise(item.positionId, now) : session.exercise,
  };
}

/**
 * Ends the session early. An open exercise with a wrong move or help counts as
 * failed; an untouched one is dropped.
 */
export function stopSession(open: Session): Session {
  const session = hasEvidence(open.exercise) ? updateExercise(open, showAnswer(open.exercise), false) : open;
  const index = session.results.length;
  const dropped = session.queue.slice(index).filter((q) => !q.repeat).length;
  return { ...session, index, queue: session.queue.slice(0, index), dropped: session.dropped + dropped };
}

/** Positions of the current game up to now, or just the current position outside of games. */
export function currentGame(s: Session): string[] {
  const game = s.queue[s.index]!.game;
  const ids = s.queue.slice(0, s.index + 1).filter((q, i) => i === s.index || (game !== undefined && q.game === game));
  return ids.map((q) => q.positionId);
}

/** Whether the simulated game continues after the current position. */
export const gameContinues = (s: Session): boolean => {
  const game = s.queue[s.index]?.game;
  return game !== undefined && s.queue[s.index + 1]?.game === game;
};

export function toAttempt(session: Session, id: string, now: number, repertoireVersion: string): Attempt {
  const ex = session.exercise;
  const item = session.queue[session.index]!;
  if (!ex.outcome) throw new Error('The exercise is not finished');
  return {
    id,
    sessionId: session.id,
    positionId: ex.positionId,
    at: now,
    outcome: ex.outcome,
    // Learn mode shows the move, like the last hint.
    hints: ex.lookedUp ? 3 : ex.hints,
    wrongMoves: ex.wrongMoves,
    answer: ex.answer?.san ?? null,
    durationMs: Math.max(0, now - ex.startedAt),
    repeat: item.repeat,
    repertoireVersion,
    ...(item.game !== undefined && { game: true }),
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
