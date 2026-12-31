import { Chess, type PieceSymbol } from 'chess.js';

export const PIECE_VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const ORDER: readonly PieceSymbol[] = ['q', 'r', 'b', 'n', 'p'];

export type Pieces = Partial<Record<PieceSymbol, number>>;

export interface Material {
  /** Pieces that one side has more of than the other. */
  white: Pieces;
  black: Pieces;
  /** In pawns. Positive: Black has more. */
  lead: number;
}

/** What each side has more of, so that equal trades cancel out. */
export function materialDifference(fen: string): Material {
  const count = { w: {} as Pieces, b: {} as Pieces };
  for (const row of new Chess(fen).board()) for (const p of row) if (p) count[p.color][p.type] = (count[p.color][p.type] ?? 0) + 1;
  const result: Material = { white: {}, black: {}, lead: 0 };
  for (const type of ORDER) {
    const more = (count.b[type] ?? 0) - (count.w[type] ?? 0);
    if (more > 0) result.black[type] = more;
    if (more < 0) result.white[type] = -more;
    result.lead += more * PIECE_VALUE[type];
  }
  return result;
}

export const listPieces = (p: Pieces): PieceSymbol[] => ORDER.flatMap((type) => Array.from({ length: p[type] ?? 0 }, () => type));
