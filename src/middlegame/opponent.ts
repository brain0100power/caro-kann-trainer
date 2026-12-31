import { playMove } from '../chess/position';
import { ENGINE_ELO, toCp, type SearchOptions, type SearchResult } from '../engine/uci';

export type Search = (fen: string, options: SearchOptions) => Promise<SearchResult>;

const NODES = 100_000;

/**
 * Move of the computer opponent. From 1320 on Stockfish limits its own
 * strength. Below that, a move is drawn from its best ones: the lower the
 * rating, the more often a worse one. Both only roughly match human ratings.
 */
export async function chooseMove(search: Search, fen: string, elo: number, random: () => number, signal: AbortSignal): Promise<string | null> {
  if (elo >= ENGINE_ELO[0]) return (await search(fen, { nodes: NODES, elo, signal })).move;
  const { scores } = await search(fen, { nodes: NODES / 4, count: 10, signal });
  if (scores.length === 0) return null;
  const top = toCp(scores[0]!);
  const spread = 40 + (ENGINE_ELO[0] - elo) * 0.2;
  const weights = scores.map((s) => Math.exp(-(top - toCp(s)) / spread));
  let rest = random() * weights.reduce((a, b) => a + b, 0);
  return (scores.find((_, i) => (rest -= weights[i]!) < 0) ?? scores[0]!).pv[0]!;
}

/** What the engine thinks of a position, from the side to move. */
export interface Evaluation {
  cp: number;
  best: string | null;
}

export async function evaluate(search: Search, fen: string, nodes: number, signal: AbortSignal, onUpdate?: SearchOptions['onUpdate']): Promise<Evaluation & Pick<SearchResult['scores'][0], 'mate'>> {
  const score = (await search(fen, { nodes, signal, ...(onUpdate && { onUpdate }) })).scores[0];
  if (!score) return { cp: 0, best: null };
  return { cp: toCp(score), best: playMove(fen, score.pv[0]!)!.san, ...(score.mate !== undefined && { mate: score.mate }) };
}

/** Loss from which on the trainer interrupts. */
export const BLUNDER = 120;
const limit = (cp: number) => Math.max(-1000, Math.min(1000, cp));

/** Centipawns lost by Black's move. `after` is seen from White, who is to move then. */
export const lossOf = (before: Evaluation, after: Evaluation): number => Math.max(0, limit(before.cp) - limit(-after.cp));
/** Whether the loss matters. In lost positions, or if the game stays won, it does not. */
export const isBlunder = (before: Evaluation, after: Evaluation): boolean => lossOf(before, after) >= BLUNDER && before.cp > -500 && -after.cp < 500;
