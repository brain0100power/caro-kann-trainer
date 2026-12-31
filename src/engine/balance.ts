import { Chess } from 'chess.js';
import type { Play } from '../chess/known-moves';
import { keyOf, playMove, sideToMove } from '../chess/position';
import type { RepertoireGraph } from '../repertoire/types';
import type { Score } from './uci';

/** Evaluation from Black's perspective, the side the user plays. */
export type Balance = { cp: number } | { mate: number };

export function balanceFrom(score: Pick<Score, 'cp' | 'mate'>, fen: string): Balance {
  const sign = sideToMove(fen) === 'b' ? 1 : -1;
  return score.cp !== undefined ? { cp: sign * score.cp } : { mate: sign * score.mate! };
}

/** Balance of a finished game, which no engine evaluates. */
export function finalBalance(fen: string): Balance | null {
  const chess = new Chess(fen);
  if (chess.isCheckmate()) return { mate: 0 };
  return chess.isGameOver() ? { cp: 0 } : null;
}

export interface BalanceData {
  start: number;
  positions: Record<string, [best: number, moves: Record<string, number>]>;
}

/** Balances that were computed in advance, by position. */
export function knownBalances(graph: RepertoireGraph, data: BalanceData, play: Play = playMove): Map<string, Balance> {
  const known = new Map<string, Balance>([[graph.rootKey, { cp: data.start }]]);
  for (const [id, node] of graph.decisionsById) {
    const entry = data.positions[id];
    if (!entry) continue;
    known.set(node.key, { cp: entry[0] });
    for (const [san, cp] of Object.entries(entry[1])) known.set(keyOf(play(node.fen, san)!.fen), { cp });
  }
  // Positions that Black decides in are the more reliable source when moves transpose.
  for (const [id, node] of graph.decisionsById) if (data.positions[id]) known.set(node.key, { cp: data.positions[id][0] });
  return known;
}

/** Black's part of the balance bar, between 0 and 1. The curve is the one that Lichess uses. */
export function blackShare(b: Balance, fen: string): number {
  if ('mate' in b) return b.mate > 0 || (b.mate === 0 && sideToMove(fen) === 'w') ? 1 : 0;
  return 1 / (1 + Math.exp(-0.00368208 * b.cp));
}

/** For example "White +0.4", "Equal" or "Black mates in 3". */
export function describeBalance(b: Balance, fen: string): string {
  if ('mate' in b) {
    if (b.mate === 0) return `Checkmate, ${sideToMove(fen) === 'w' ? 'Black' : 'White'} wins`;
    return `${b.mate > 0 ? 'Black' : 'White'} mates in ${Math.abs(b.mate)}`;
  }
  const pawns = Math.abs(b.cp / 100).toFixed(1);
  if (pawns === '0.0') return 'Equal';
  return `${b.cp > 0 ? 'Black' : 'White'} +${pawns}`;
}
