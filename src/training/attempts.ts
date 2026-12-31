import type { HintLevel, Outcome, WrongMove } from './exercise';

/** One finished exercise. Attempts are only ever added, never changed. */
export interface Attempt {
  id: string;
  sessionId: string;
  positionId: string;
  at: number;
  outcome: Outcome;
  hints: HintLevel;
  wrongMoves: WrongMove[];
  answer: string | null;
  durationMs: number;
  /** Second look within the same session. Never counts toward statistics or mastery. */
  repeat: boolean;
  repertoireVersion: string;
}

export interface PositionHistory {
  reviews: number;
  unaided: number;
  lastOutcome: Outcome;
  lastAt: number;
}

/** Summarizes first looks. Repeats and skips say nothing about recall, so they are left out. */
export function summarizeHistory(attempts: readonly Attempt[]): Map<string, PositionHistory> {
  const result = new Map<string, PositionHistory>();
  for (const a of [...attempts].sort((x, y) => x.at - y.at)) {
    if (a.repeat || a.outcome === 'skipped') continue;
    const old = result.get(a.positionId);
    result.set(a.positionId, {
      reviews: (old?.reviews ?? 0) + 1,
      unaided: (old?.unaided ?? 0) + (a.outcome === 'unaided' ? 1 : 0),
      lastOutcome: a.outcome,
      lastAt: a.at,
    });
  }
  return result;
}

const OUTCOMES: readonly unknown[] = ['unaided', 'hinted', 'retried', 'failed', 'skipped'];
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** Guards against corrupted stored data. */
export function isAttempt(value: unknown): value is Attempt {
  if (typeof value !== 'object' || value === null) return false;
  const a = value as Record<string, unknown>;
  return (
    typeof a.id === 'string' &&
    typeof a.sessionId === 'string' &&
    typeof a.positionId === 'string' &&
    isTime(a.at) &&
    OUTCOMES.includes(a.outcome) &&
    [0, 1, 2, 3].includes(a.hints as number) &&
    Array.isArray(a.wrongMoves) &&
    a.wrongMoves.every((w: unknown) => {
      const m = w as WrongMove | null;
      return typeof m?.san === 'string' && (m.kind === 'mistake' || m.kind === 'outside');
    }) &&
    (a.answer === null || typeof a.answer === 'string') &&
    isTime(a.durationMs) &&
    typeof a.repeat === 'boolean' &&
    typeof a.repertoireVersion === 'string'
  );
}
