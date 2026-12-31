import type { VariationId } from '../repertoire/types';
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
