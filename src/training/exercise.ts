import type { PlayedMove } from '../chess/position';
import { judgeMove, type MoveVerdict } from '../repertoire/graph';
import type { GraphNode, PositionSpec } from '../repertoire/types';

/**
 * Final classification of one exercise. A wrong move weighs more than a hint,
 * and nothing that happens later can turn either into 'unaided'.
 */
export type Outcome =
  /** First move correct, no hint. The only outcome that counts as recall. */
  | 'unaided'
  /** First move correct after at least one hint. */
  | 'hinted'
  /** Correct after at least one wrong move. */
  | 'retried'
  /** Not solved: attempts used up or the answer was shown. */
  | 'failed'
  | 'skipped';

export type HintLevel = 0 | 1 | 2 | 3;
export type Retries = 'none' | 'once' | 'unlimited';

export interface WrongMove {
  san: string;
  /** 'outside' moves miss the repertoire but may be perfectly good chess. */
  kind: 'mistake' | 'outside';
}

export interface Exercise {
  positionId: string;
  startedAt: number;
  hints: HintLevel;
  /** The user opened Learn mode, where the answer is visible. */
  lookedUp: boolean;
  wrongMoves: WrongMove[];
  /** Verdict on the latest move, for feedback. */
  last: { san: string; verdict: MoveVerdict } | null;
  /** Set when the exercise is over. */
  outcome: Outcome | null;
  answer: PlayedMove | null;
}

export function startExercise(positionId: string, now: number): Exercise {
  return { positionId, startedAt: now, hints: 0, lookedUp: false, wrongMoves: [], last: null, outcome: null, answer: null };
}

export function answerExercise(ex: Exercise, node: GraphNode, move: PlayedMove, retries: Retries): Exercise {
  if (ex.outcome) return ex;
  const verdict = judgeMove(node, move.san);
  const last = { san: move.san, verdict };
  if (verdict.kind === 'preferred' || verdict.kind === 'accepted') {
    const outcome = ex.wrongMoves.length > 0 ? 'retried' : ex.hints > 0 || ex.lookedUp ? 'hinted' : 'unaided';
    return { ...ex, last, outcome, answer: move };
  }
  const wrongMoves = [...ex.wrongMoves, { san: move.san, kind: verdict.kind }];
  const allowed = retries === 'none' ? 0 : retries === 'once' ? 1 : Infinity;
  return { ...ex, last, wrongMoves, outcome: wrongMoves.length > allowed ? 'failed' : null };
}

export function takeHint(ex: Exercise, max: HintLevel): Exercise {
  if (ex.outcome || ex.hints >= max) return ex;
  return { ...ex, hints: (ex.hints + 1) as HintLevel };
}

export const lookUp = (ex: Exercise): Exercise => (ex.outcome || ex.lookedUp ? ex : { ...ex, lookedUp: true });
/** Leaving now must not hide what already happened. */
export const hasEvidence = (ex: Exercise): boolean => !ex.outcome && (ex.wrongMoves.length > 0 || ex.hints > 0 || ex.lookedUp);
export const showAnswer = (ex: Exercise): Exercise => (ex.outcome ? ex : { ...ex, outcome: 'failed' });
export const skipExercise = (ex: Exercise): Exercise => (ex.outcome ? ex : { ...ex, outcome: 'skipped' });

/** Whether a text names one of Black's accepted moves. White moves such as "7.h5" do not count. */
export function namesAnswer(text: string, d: PositionSpec): boolean {
  const accepted = [d.play, ...(d.also ?? []).map((a) => a.move)];
  return accepted.some((san) => {
    const escaped = san.replace(/[+#]$/, '').replace(/[-]/g, '\\-');
    return new RegExp(`(?<!\\d\\.|[\\w-])${escaped}(?![\\w-])`).test(text);
  });
}
