import { formatLine, positionKey, replayLine } from '../chess/position';
import { trainingDay } from '../learning/memory';
import type { Statistics } from '../opponent/statistics';
import type { HintLevel, Outcome, Retries } from '../training/exercise';
import type { VariationId } from '../repertoire/types';
import type { Puzzle } from './puzzles';

/** One finished puzzle. Only ever added, like attempts, but it says nothing about the repertoire. */
export interface PuzzleAttempt {
  id: string;
  sessionId: string;
  puzzleId: string;
  at: number;
  outcome: Outcome;
}

const OUTCOMES: readonly unknown[] = ['unaided', 'hinted', 'retried', 'failed', 'skipped'];
export function isPuzzleAttempt(value: unknown): value is PuzzleAttempt {
  const a = value as Partial<PuzzleAttempt> | null;
  return typeof a === 'object' && a !== null && [a.id, a.sessionId, a.puzzleId].every((s) => typeof s === 'string') && typeof a.at === 'number' && Number.isFinite(a.at) && OUTCOMES.includes(a.outcome);
}

/** A puzzle that is being solved. */
export interface PuzzleRun {
  puzzle: Puzzle;
  /** All moves on the board, from the initial position. */
  line: string[];
  step: number;
  /** `mistake`: White is about to err. `reply`: White is about to answer. */
  phase: 'mistake' | 'solve' | 'reply' | 'done';
  hints: HintLevel;
  wrong: string[];
  /** Last wrong move, for feedback. */
  lastWrong: string | null;
  /** The last move, if it was good but not the one that the line goes on with. */
  alternative: string | null;
  outcome: Outcome | null;
}

export function startPuzzle(puzzle: Puzzle): PuzzleRun {
  return { puzzle, line: puzzle.line, step: 0, phase: 'mistake', hints: 0, wrong: [], lastWrong: null, alternative: null, outcome: null };
}

/** All moves of the solution, starting with the one the solver has to find first. */
export const solutionMoves = (p: Puzzle): string[] => p.steps.flatMap((s) => [s.accept[0]!, ...(s.reply ? [s.reply] : [])]);

/**
 * Balance along the solution, as found by the full Stockfish. The small engine
 * in the browser may need longer to see it, and would contradict the solution.
 */
export function solutionBalances(p: Puzzle): Map<string, { cp: number }> {
  if (p.gain === 'mate') return new Map();
  const positions = replayLine([...p.line, p.mistake, ...solutionMoves(p)]).slice(p.line.length + 1);
  return new Map(positions.map(({ fen }) => [positionKey(fen), { cp: p.advantage }]));
}

/** Moves up to the position in which the given step starts. */
const lineBefore = (p: Puzzle, step: number): string[] => [...p.line, p.mistake, ...solutionMoves(p).slice(0, step * 2)];

/** White's next move: the mistake at the beginning, later the answers. */
export function whiteMoves(run: PuzzleRun): PuzzleRun {
  if (run.phase === 'mistake') return { ...run, phase: 'solve', line: lineBefore(run.puzzle, 0) };
  if (run.phase === 'reply') return { ...run, phase: 'solve', step: run.step + 1, line: lineBefore(run.puzzle, run.step + 1) };
  return run;
}

const fail = (run: PuzzleRun, outcome: 'failed' | 'skipped'): PuzzleRun =>
  // The whole solution goes on the board, so that the user can step through it.
  ({ ...run, phase: 'done', outcome, line: [...run.puzzle.line, run.puzzle.mistake, ...solutionMoves(run.puzzle)] });

export function answerPuzzle(run: PuzzleRun, san: string, retries: Retries): PuzzleRun {
  if (run.phase !== 'solve') return run;
  const step = run.puzzle.steps[run.step]!;
  const index = step.accept.indexOf(san);
  if (index < 0 && !san.endsWith('#')) {
    const wrong = [...run.wrong, san];
    const allowed = retries === 'none' ? 0 : retries === 'once' ? 1 : Infinity;
    return { ...(wrong.length > allowed ? fail(run, 'failed') : run), wrong, lastWrong: san };
  }
  // The line goes on with the main move, so that its goal is always reached. An
  // exercise from an own game has no such line, and checkmate needs none.
  const own = index <= 0 || run.puzzle.own !== undefined || san.endsWith('#');
  const next = { ...run, lastWrong: null, line: [...run.line, own ? san : step.accept[0]!], alternative: index === 0 ? null : san };
  if (step.reply && !san.endsWith('#')) return { ...next, phase: 'reply' };
  return { ...next, phase: 'done', outcome: run.wrong.length > 0 ? 'retried' : run.hints > 0 ? 'hinted' : 'unaided' };
}

/**
 * Result so far. A wrong move or a hint is recorded when it happens, so that
 * leaving the exercise and starting it again cannot turn it into a solved one.
 */
export const resultSoFar = (run: PuzzleRun): Outcome | null => run.outcome ?? (run.wrong.length > 0 ? 'retried' : run.hints > 0 ? 'hinted' : null);

/** Attempts in order, without correct answers on a day on which the solution or a hint was seen before. */
function evidence(attempts: readonly PuzzleAttempt[]): PuzzleAttempt[] {
  const helped = new Set<string>();
  return [...attempts].sort((a, b) => a.at - b.at).filter((a) => {
    const key = `${trainingDay(a.at)} ${a.puzzleId}`;
    if (a.outcome === 'unaided') return !helped.has(key);
    helped.add(key);
    return true;
  });
}

export const solvedPuzzles = (attempts: readonly PuzzleAttempt[]): Set<string> => new Set(evidence(attempts).filter((a) => a.outcome === 'unaided').map((a) => a.puzzleId));

export const hintPuzzle = (run: PuzzleRun, max: HintLevel): PuzzleRun =>
  run.phase !== 'solve' || run.hints >= max ? run : { ...run, hints: (run.hints + 1) as HintLevel };
export const showSolution = (run: PuzzleRun): PuzzleRun => (run.outcome ? run : fail(run, 'failed'));
export const skipPuzzle = (run: PuzzleRun): PuzzleRun => (run.outcome ? run : fail(run, 'skipped'));

/** Index of the first position of the solution in the replay, to start looking at it from there. */
export const solutionStart = (run: PuzzleRun): number | undefined => (run.outcome === 'failed' || run.outcome === 'skipped' ? run.puzzle.line.length + 1 + run.step * 2 + 1 : undefined);

const PIECE: Record<string, string> = { q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
const AMOUNT = ['', 'a', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
/** "np" becomes "a knight and a pawn". */
export function describePieces(letters: string): string {
  const parts = [...new Set(letters)].map((l) => {
    const n = letters.split(l).length - 1;
    return `${AMOUNT[n]} ${PIECE[l]}${n > 1 ? 's' : ''}`;
  });
  return parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

/** What Black gets, for example "wins a knight for a pawn". */
export function describeGain({ gain }: Puzzle): string {
  if (gain === 'mate') return 'leads to checkmate';
  if (gain === 'position') return 'gives Black a clearly better position';
  return `wins ${describePieces(gain.won)}${gain.lost ? ` for ${describePieces(gain.lost)}` : ''}`;
}

/** Complete sentence about the solution. A move from an own game is only compared with the one that was played. */
export function describeSolution(p: Puzzle): string {
  const line = formatLine(solutionMoves(p), p.line.length + 1);
  if (!p.own || p.gain === 'mate') return `${line} ${describeGain(p)}.`;
  return `${line} is about ${(p.cost / 100).toFixed(1)} pawns better than ${formatLine([p.own.played], p.line.length + 1)}.`;
}

/** Share of the games in the statistics in which White made this mistake, if there are enough games. */
export function mistakeShare(p: Puzzle, statistics: Statistics | null, keyOf: (p: Puzzle) => string): number | null {
  const data = statistics?.positions[keyOf(p)];
  return data && data.total >= 100 ? (data.moves[p.mistake] ?? 0) / data.total : null;
}

/** Position before the mistake. Replaying many lines takes time, so results are kept. */
export function sourceKeys(): (p: Puzzle) => string {
  const known = new Map<string, string>();
  return (p) => {
    const line = p.line.join(' ');
    let key = known.get(line);
    if (key === undefined) known.set(line, (key = positionKey(replayLine(p.line).at(-1)!.fen)));
    return key;
  };
}

const DAY = 86_400_000;
/** A solved puzzle does not return before this time. */
const REST = 45 * DAY;
/** Spread of the difficulty around the wanted rating. */
const SPREAD = 200;

export interface PuzzleChoice {
  puzzles: readonly Puzzle[];
  attempts: readonly PuzzleAttempt[];
  statistics: Statistics | null;
  keyOf: (p: Puzzle) => string;
  /** Typical rating of the opponents. */
  rating: number;
  variations: readonly VariationId[];
  count: number;
  now: number;
}

/**
 * Picks puzzles for a session: up to a third are ones that were missed before,
 * the others are new and near the wanted rating. Mistakes that players of this
 * rating really make in the downloaded games are preferred.
 */
export function choosePuzzles(c: PuzzleChoice, random: () => number): Puzzle[] {
  const last = new Map<string, PuzzleAttempt>();
  for (const a of evidence(c.attempts)) if (a.outcome !== 'skipped') last.set(a.puzzleId, a);
  const allowed = c.puzzles.filter((p) => c.variations.includes(p.variation));
  const missed = allowed.filter((p) => {
    const a = last.get(p.id);
    return a && a.outcome !== 'unaided';
  }).sort((a, b) => last.get(a.id)!.at - last.get(b.id)!.at).slice(0, Math.floor(c.count / 3));

  const weight = (p: Puzzle): number => {
    const a = last.get(p.id);
    if (a && (a.outcome !== 'unaided' || c.now - a.at < REST)) return 0;
    const share = mistakeShare(p, c.statistics, c.keyOf);
    const real = share === null ? 1 : share === 0 ? 0.3 : 1 + Math.min(10, share * 200);
    return Math.exp(-(((p.rating - c.rating) / SPREAD) ** 2) / 2) * real;
  };
  let pool = allowed.map((p) => ({ p, w: weight(p) })).filter((x) => x.w > 0);
  const chosen = [...missed];
  while (chosen.length < c.count && pool.length > 0) {
    let rest = random() * pool.reduce((sum, x) => sum + x.w, 0);
    const pick = (pool.find((x) => (rest -= x.w) < 0) ?? pool.at(-1)!).p;
    chosen.push(pick);
    // One puzzle per starting position keeps the session varied.
    const source = pick.line.join(' ');
    const others = pool.filter((x) => x.p !== pick && x.p.line.join(' ') !== source);
    pool = others.length > 0 ? others : pool.filter((x) => x.p !== pick);
  }
  // Missed ones are spread over the session.
  return chosen.map((p) => ({ p, at: random() })).sort((a, b) => a.at - b.at).map((x) => x.p);
}
