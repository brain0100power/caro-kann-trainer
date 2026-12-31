import type { VariationId } from '../repertoire/types';
import { playMove, replayLine } from '../chess/position';
import type { Solution } from './build';

/** A position in which White has just made a mistake. */
export interface Puzzle {
  id: string;
  /** Moves before the mistake. */
  line: string[];
  /** Number of moves in `line` that belong to the repertoire. */
  theory: number;
  mistake: string;
  /** What White should have played, according to the engine. */
  better: string;
  variation: VariationId;
  steps: Solution['steps'];
  gain: Solution['gain'];
  /** In centipawns, for Black. */
  advantage: number;
  /** In centipawns, what the mistake cost White. */
  cost: number;
  /** Rough estimate, see estimateRating. */
  rating: number;
  /** Set for exercises from the user's own games: the mistake to improve on is the user's, not White's. */
  own?: { gameId: string; played: string; opponent: string; url: string | null };
}

/** Checks a puzzle from outside: complete, and with moves that can be played. */
export function isSoundPuzzle(value: unknown): value is Puzzle {
  const p = value as Partial<Puzzle> | null;
  const texts = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
  if (typeof p !== 'object' || p === null || !texts(p.line) || !Array.isArray(p.steps) || p.steps.length === 0) return false;
  if (![p.id, p.mistake, p.better, p.variation].every((x) => typeof x === 'string') || ![p.theory, p.advantage, p.cost, p.rating].every(Number.isFinite)) return false;
  if (p.gain !== 'mate' && p.gain !== 'position' && !(p.gain && [p.gain.won, p.gain.lost].every((x) => typeof x === 'string' && /^[qrbnp]*$/.test(x)))) return false;
  if (p.own !== undefined && !(typeof p.own === 'object' && p.own !== null && [p.own.gameId, p.own.played, p.own.opponent].every((x) => typeof x === 'string') && (p.own.url === null || typeof p.own.url === 'string'))) return false;
  const line = [...p.line, p.mistake!];
  const positions = replayLine(line);
  if (positions.length !== line.length + 1) return false;
  let { fen } = positions.at(-1)!;
  for (const [i, step] of p.steps.entries()) {
    if (!texts(step?.accept) || step.accept.length === 0 || !step.accept.every((san) => playMove(fen, san))) return false;
    if (step.reply === undefined) return i === p.steps.length - 1;
    const reply = playMove(playMove(fen, step.accept[0]!)!.fen, step.reply);
    if (!reply) return false;
    fen = reply.fen;
  }
  return false;
}

/** [accepted moves separated by "/", White's answer]. */
type PackedStep = [string] | [string, string];
/** Compact form in the generated file. */
export type PackedPuzzle = [
  line: string, theory: number, mistake: string, better: string, variation: VariationId, steps: PackedStep[],
  gain: 'mate' | 'position' | [won: string, lost: string], advantage: number, cost: number, rating: number,
];

export const pack = (p: Puzzle): PackedPuzzle => [
  p.line.join(' '), p.theory, p.mistake, p.better, p.variation,
  p.steps.map((s): PackedStep => (s.reply ? [s.accept.join('/'), s.reply] : [s.accept.join('/')])),
  typeof p.gain === 'string' ? p.gain : [p.gain.won, p.gain.lost], p.advantage, p.cost, p.rating,
];

export function unpack([line, theory, mistake, better, variation, steps, gain, advantage, cost, rating]: PackedPuzzle): Puzzle {
  return {
    // The moves identify the puzzle, so results stay valid when the file is generated again.
    id: `${line} ${mistake}`.replaceAll(' ', '_'),
    line: line.split(' '), theory, mistake, better, variation,
    steps: steps.map(([accept, reply]) => ({ accept: accept.split('/'), ...(reply && { reply }) })),
    gain: typeof gain === 'string' ? gain : { won: gain[0], lost: gain[1] },
    advantage, cost, rating,
  };
}
