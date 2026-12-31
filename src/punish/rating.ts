import { Chess, type Color, type Square } from 'chess.js';
import { PIECE_VALUE } from '../chess/material';
import type { Solution } from './build';

const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');

/** Whether a piece on the square can be taken by a cheaper piece, or is attacked without being protected. */
function isHanging(chess: Chess, square: Square): boolean {
  const piece = chess.get(square)!;
  const attackers = chess.attackers(square, other(piece.color));
  if (attackers.length === 0) return false;
  if (chess.attackers(square, piece.color).length === 0) return true;
  return attackers.some((a) => PIECE_VALUE[chess.get(a)!.type] < PIECE_VALUE[piece.type] && chess.get(a)!.type !== 'k');
}

/**
 * How likely a person is to consider the move, as a rough score: 1 or more is
 * plausible. Engines find many losing moves that nobody would ever play.
 */
export function naturalness(fen: string, san: string): number {
  const before = new Chess(fen);
  const m = before.move(san);
  const white = m.color === 'w';
  const rank = Number(m.to[1]);
  const home = white ? 1 : 8;
  let score = 0;
  if (m.isCapture()) score += 3;
  if (/[+#]/.test(m.san)) score += 2;
  if (m.isKingsideCastle() || m.isQueensideCastle()) score += 4;
  if ((m.piece === 'n' || m.piece === 'b') && Number(m.from[1]) === home && rank !== home) score += /[ah]/.test(m.to[0]!) ? 1 : 3;
  if (m.piece === 'p') score += /[cdef]/.test(m.to[0]!) ? 2 : 1;
  if (m.piece === 'q') score += 1;
  if (m.piece === 'n' || m.piece === 'b') score += 1;
  if (m.piece === 'r') score += /[cde]/.test(m.to[0]!) ? 1 : -1;
  if (m.piece === 'k' && !/O-O/.test(m.san)) score -= new Chess(fen).inCheck() ? 0 : 4;
  if (m.piece !== 'p' && rank === home && m.piece !== 'r' && !/O-O/.test(m.san)) score -= 3;
  // Attacks something: threats attract people.
  const after = new Chess(m.after.replace(/ [wb] /, ` ${m.color} `).replace(/ [a-h][36] /, ' - '));
  for (const row of after.board()) {
    for (const p of row) if (p && p.color !== m.color && p.type !== 'k' && after.attackers(p.square, m.color).includes(m.to) && (PIECE_VALUE[p.type] > PIECE_VALUE[m.piece] || after.attackers(p.square, p.color).length === 0)) score += 1;
  }
  // Moving a piece to a square where it is simply lost.
  if (m.piece !== 'p' && isHanging(new Chess(m.after), m.to)) score -= m.isCapture() ? 1 : 4;
  return score;
}

/**
 * Rough rating of a player who misses and finds this about half of the time.
 * A judgment by rules, not measured with players.
 */
export function estimateRating(fen: string, { steps, gain, advantage, foundAt }: Solution): number {
  const chess = new Chess(fen);
  const first = chess.move(steps[0]!.accept[0]!);
  const capture = first.isCapture();
  const check = /[+#]/.test(first.san);
  const offered = first.piece !== 'p' && isHanging(new Chess(first.after), first.to);
  let rating = capture ? 800 : check ? 1150 : 1350;
  // Taking a protected piece, or putting a piece where it can be taken, needs calculation.
  if (offered && steps.length > 1) rating += 250;
  if (first.captured && PIECE_VALUE[first.captured] <= 1) rating += 200;
  rating += (steps.length - 1) * 200;
  rating += Math.min(foundAt, 16) * 20;
  if (gain === 'position') rating += 300;
  else if (gain !== 'mate' && advantage < 250) rating += 150;
  return Math.round(Math.min(2400, rating) / 50) * 50;
}
