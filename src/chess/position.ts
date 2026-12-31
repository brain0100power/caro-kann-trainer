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

/** The same for a FEN that chess.js has written, without calculating. */
export const keyOf = (fen: string): string => fen.split(' ').slice(0, 4).join(' ');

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

export interface ReplayPosition {
  fen: string;
  /** The move that led here. */
  move: PlayedMove | null;
}

/** Positions of a line from the initial position. Stops at an illegal move. */
export function replayLine(line: readonly string[]): ReplayPosition[] {
  const positions: ReplayPosition[] = [{ fen: START_FEN, move: null }];
  for (const san of line) {
    const move = playMove(positions.at(-1)!.fen, san);
    if (!move) break;
    positions.push({ fen: move.fen, move });
  }
  return positions;
}

/** All pieces in words, for people who cannot see the board. */
export function describePosition(fen: string): string {
  const names = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' } as const;
  const pieces = new Chess(fen).board().flat().filter((p) => p !== null);
  const side = (color: 'w' | 'b') =>
    Object.entries(names).flatMap(([type, name]) => {
      const squares = pieces.filter((p) => p.color === color && p.type === type).map((p) => p.square).sort();
      return squares.length === 0 ? [] : [`${name}${squares.length > 1 ? 's' : ''} ${squares.join(' ')}`];
    }).join(', ');
  return `White: ${side('w')}. Black: ${side('b')}. ${sideToMove(fen) === 'w' ? 'White' : 'Black'} to move.`;
}

export function legalTargets(fen: string, square: string): string[] {
  return new Chess(fen).moves({ square: square as Square, verbose: true }).map((m) => m.to);
}

/** Formats a SAN list as "1.e4 c6 2.d4". `start` is the number of moves played before: "2...d5 3.Nc3". */
export function formatLine(sans: readonly string[], start = 0): string {
  return sans
    .map((san, i) => {
      const ply = start + i;
      const number = Math.floor(ply / 2) + 1;
      return ply % 2 === 0 ? `${number}.${san}` : i === 0 ? `${number}...${san}` : san;
    })
    .join(' ');
}
