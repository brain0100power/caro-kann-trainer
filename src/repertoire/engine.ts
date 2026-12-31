import type { PositionSpec } from './types';

/** Legal move -> [loss in centipawns compared with the best move, White's best line if the loss is large]. */
export type EngineMoves = Record<string, [loss: number, line?: string]>;

/** Up to this loss a move is as good as the repertoire move for practical purposes. */
export const SOUND_LOSS = 30;
/** From this loss on, a move counts as a mistake. */
export const MISTAKE_LOSS = 100;

/**
 * Describes a move the authors did not comment on. The text appears before a
 * retry, so a line that contains an accepted move is left out.
 */
export function describeEngineMove([loss, line]: [loss: number, line?: string], fen: string, d: PositionSpec): { mistake: boolean; note: string } {
  const accepted = [d.play, ...(d.also ?? []).map((a) => a.move)];
  const sans = line?.split(' ') ?? [];
  // Black's moves are at odd places, after White's reply.
  const safe = sans.length > 0 && !sans.some((san, i) => i % 2 === 1 && accepted.includes(san));
  const first = Number(fen.split(' ')[5]) + 1;
  const reply = safe ? ` White's best reply is ${sans.map((san, i) => (i % 2 === 0 ? `${first + i / 2}.${san}` : san)).join(' ')}.` : '';
  if (loss >= MISTAKE_LOSS) return { mistake: true, note: `Stockfish rates it clearly worse than the best move.${reply}` };
  if (loss > SOUND_LOSS) return { mistake: false, note: `It is playable, but Stockfish rates it a little worse.${reply}` };
  return { mistake: false, note: 'Stockfish rates it as a good move too. This trainer uses another one.' };
}
