import { playMove } from './position';

export interface PlayedSan {
  san: string;
  uci: string;
  fen: string;
}
export type Play = (fen: string, san: string) => PlayedSan | null;

/** Every position once, and moves as [from position, SAN, UCI, to position]. */
export interface KnownMoves {
  fens: string[];
  moves: [from: number, san: string, uci: string, to: number][];
}

/** Plays each move only once. Known moves need no calculation, others are still played. */
export function remember(known: KnownMoves = { fens: [], moves: [] }): { play: Play; all: () => KnownMoves } {
  const results = new Map<string, PlayedSan | null>(known.moves.map(([from, san, uci, to]) => [`${known.fens[from]} ${san}`, { san, uci, fen: known.fens[to]! }]));
  const played: [string, PlayedSan][] = [];
  return {
    play: (fen, san) => {
      const id = `${fen} ${san}`;
      let result = results.get(id);
      if (result === undefined) {
        result = playMove(fen, san);
        results.set(id, result);
        if (result?.san === san) played.push([fen, result]);
      }
      return result;
    },
    all: () => {
      const fens = new Map(known.fens.map((fen, i) => [fen, i]));
      const index = (fen: string) => fens.get(fen) ?? (fens.set(fen, fens.size), fens.size - 1);
      const moves = [...known.moves, ...played.map(([fen, m]): KnownMoves['moves'][number] => [index(fen), m.san, m.uci, index(m.fen)])];
      return { fens: [...fens.keys()], moves };
    },
  };
}
