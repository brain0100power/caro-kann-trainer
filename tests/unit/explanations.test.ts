import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { playMove } from '../../src/chess/position';
import { buildGraph } from '../../src/repertoire/graph';
import { repertoireSpec } from '../../src/repertoire/index';
import { namesAnswer } from '../../src/training/exercise';

/** Every text next to the move it belongs to. */
const texts = [...buildGraph(repertoireSpec).decisionsById].flatMap(([id, node]) => {
  const d = node.decision!;
  const notes = [...(d.also ?? []), ...(d.outside ?? []), ...(d.mistakes ?? [])];
  return [...[d.why, ...(d.tactics ?? [])].map((text) => ({ id, node, move: d.play, text })), ...notes.map((n) => ({ id, node, move: n.move, text: n.note }))];
});

const passTurn = (fen: string): string => {
  const f = fen.split(' ');
  return [f[0], f[1] === 'w' ? 'b' : 'w', f[2], '-', f[4], f[5]].join(' ');
};
const canPlay = (fen: string, san: string): boolean => {
  try {
    return playMove(fen, san) !== null;
  } catch {
    return false; // The side that passed is in check.
  }
};
/** Whether one side could play the move now or after one preparing move of its own. */
function possible(fen: string, san: string, side: 'w' | 'b'): boolean {
  const own = fen.split(' ')[1] === side ? fen : passTurn(fen);
  if (canPlay(own, san)) return true;
  try {
    return new Chess(own).moves({ verbose: true }).some((m) => canPlay(passTurn(m.after), san));
  } catch {
    return false;
  }
}

describe('explanations', () => {
  it('give lines with move numbers that can be played on the board', () => {
    let lines = 0;
    for (const { id, node, move, text } of texts) {
      for (const [line] of text.matchAll(/\d+\.[KQRBNa-hO][^\s,;]*(?: (?:\d+\.)?[KQRBNO]?[a-h1-8x]*[a-h][1-8][+#]?(?![\w-]))*/g)) {
        const [first, ...rest] = line.split(' ').map((t) => t.replace(/[.,;:]+$/, ''));
        const sans = [first!, ...rest].map((t) => t.replace(/^\d+\./, ''));
        // A line continues after the move it explains. "3.Nc3" may also name a move played earlier.
        let fen = playMove(node.fen, move)!.fen;
        const start = Number(first!.split('.')[0]);
        if (start !== Number(fen.split(' ')[5])) continue;
        lines++;
        for (const san of sans) {
          const next = playMove(fen, san);
          expect(next, `${id}: ${san} in "${text}"`).not.toBeNull();
          fen = next!.fen;
        }
      }
    }
    expect(lines).toBeGreaterThan(20);
  });

  it('mention only Black moves that are possible soon', () => {
    for (const { id, node, move, text } of texts) {
      const after = playMove(node.fen, move)!.fen;
      // Recaptures and castling depend on White's next move; pushes that were already played are fine.
      for (const [, san] of text.matchAll(/\.\.\.([KQRBN][a-h1-8]?[a-h][1-8]|[a-h][1-8])(?![\w-])/g)) {
        const pawnIsThere = /^[a-h]/.test(san!) && new Chess(after).get(san as 'a1')?.type === 'p';
        expect(pawnIsThere || possible(after, san!, 'b') || possible(node.fen, san!, 'b') || /\.\.\.a6 and then/.test(text), `${id}: ...${san} in "${text}"`).toBe(true);
      }
    }
  });

  it('name pieces that stand where the text says', () => {
    const types = { pawn: 'p', knight: 'n', bishop: 'b', queen: 'q', rook: 'r' } as const;
    for (const { id, node, move, text } of texts) {
      const boards = [node.fen, playMove(node.fen, move)!.fen].map((fen) => new Chess(fen));
      for (const [phrase, square, piece] of text.matchAll(/\b([a-h][1-8])-(pawn|knight|bishop|queen|rook)\b/g)) {
        if (EARLIER_OR_LATER.has(`${id} ${phrase}`)) continue;
        expect(boards.some((b) => b.get(square as 'a1')?.type === types[piece as 'pawn']), `${id}: ${phrase} in "${text}"`).toBe(true);
      }
    }
  });

  it('claim a pin only where a line piece holds a piece in front of the king or queen', () => {
    let pins = 0;
    for (const { id, node, move, text } of texts) {
      if (!/^Pins |\bpins? the/.test(text) || /^(White breaks|Answers|The bishop breaks)/.test(text)) continue;
      pins++;
      const fen = playMove(node.fen, move)!.fen;
      expect.soft(hasPin(node.fen) || hasPin(fen), `${id} ${move}: "${text}"`).toBe(true);
    }
    expect(pins).toBeGreaterThan(10);
  });

  it('do not give the answer away before a retry', () => {
    for (const { id, node } of texts) {
      const d = node.decision!;
      for (const n of [...(d.outside ?? []), ...(d.mistakes ?? [])]) expect(namesAnswer(n.note, d), `${id}: ${n.note}`).toBe(false);
    }
  });
});

/** Whether some knight stands alone between an enemy bishop or queen and its own king or queen. */
function hasPin(fen: string): boolean {
  const pieces = new Map(new Chess(fen).board().flat().flatMap((p) => (p ? [[p.square as string, p] as const] : [])));
  const name = (file: number, rank: number) => String.fromCharCode(97 + file) + (rank + 1);
  return [...pieces.values()].filter((p) => p.type === 'b' || p.type === 'q').some((bishop) =>
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].some(([df, dr]) => {
      const met = [];
      let [file, rank] = [bishop.square.charCodeAt(0) - 97 + df!, Number(bishop.square[1]) - 1 + dr!];
      for (; file >= 0 && file < 8 && rank >= 0 && rank < 8; file += df!, rank += dr!) {
        const piece = pieces.get(name(file, rank));
        if (piece) met.push(piece);
      }
      const [front, behind] = met;
      return front?.type === 'n' && front.color !== bishop.color && behind?.color === front.color && (behind.type === 'k' || behind.type === 'q');
    }));
}

/** Pieces that the text places there one move earlier or later, checked by hand. */
const EARLIER_OR_LATER = new Set(['sid-nc3-qf3 e4-knight', 'sid-b3 b2-bishop', 'fan-be3-fxe4 f3-pawn']);
