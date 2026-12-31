import { Chess, type Square } from 'chess.js';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/**
 * Position identity: placement, side to move, castling rights and en passant
 * square, without move counters. The FEN is round-tripped through chess.js,
 * which emits an en passant square only when a capture is actually legal.
 */
export function positionKey(fen: string): string {
  return new Chess(fen).fen().split(' ').slice(0, 4).join(' ');
}

export function sideToMove(fen: string): 'w' | 'b' {
  return fen.split(' ')[1] === 'b' ? 'b' : 'w';
}

export interface PlayedMove {
  san: string;
  uci: string;
  from: Square;
  to: Square;
  fen: string;
}

/** Plays a SAN string or a from/to pair. Returns null when the move is illegal. */
export function playMove(
  fen: string,
  move: string | { from: string; to: string; promotion?: string },
): PlayedMove | null {
  const chess = new Chess(fen);
  try {
    const m = chess.move(move);
    return { san: m.san, uci: m.lan, from: m.from, to: m.to, fen: m.after };
  } catch {
    return null;
  }
}

export function legalTargets(fen: string, square: string): string[] {
  return new Chess(fen).moves({ square: square as Square, verbose: true }).map((m) => m.to);
}

/** Formats a SAN list as "1.e4 c6 2.d4", starting from the initial position. */
export function formatLine(sans: readonly string[]): string {
  return sans.map((san, i) => (i % 2 === 0 ? `${i / 2 + 1}.${san}` : san)).join(' ');
}
