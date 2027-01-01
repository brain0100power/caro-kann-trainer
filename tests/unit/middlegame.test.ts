import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { START_FEN, playMove } from '../../src/chess/position';
import type { Score, SearchOptions } from '../../src/engine/uci';
import { chooseMove, evaluate, isBlunder, lossOf, type Search } from '../../src/middlegame/opponent';
import { middlegames, randomMiddlegame } from '../../src/middlegame/positions';
import { buildGraph } from '../../src/repertoire/graph';
import { repertoireSpec } from '../../src/repertoire/index';
import { seeded } from '../helpers';

const signal = new AbortController().signal;
const answer = (scores: Score[], move = scores[0]?.pv[0] ?? null) => {
  const asked: SearchOptions[] = [];
  const search: Search = async (_, o) => {
    asked.push(o);
    return { scores, move, history: new Map() };
  };
  return { search, asked };
};
const list: Score[] = ['e2e4', 'd2d4', 'a2a3', 'g2g4'].map((m, i) => ({ cp: 50 - [0, 10, 90, 400][i]!, depth: 9, pv: [m] }));

describe('starting positions', () => {
  const graph = buildGraph(repertoireSpec);

  it('exist, differ and cover every variation', () => {
    expect(new Set(middlegames.map((m) => m.from)).size).toBe(middlegames.length);
    expect(new Set(middlegames.map((m) => m.title)).size).toBe(middlegames.length);
    expect(new Set(middlegames.map((m) => m.variation))).toEqual(new Set(graph.variations.map((v) => v.id)));
    for (const m of middlegames) {
      const node = graph.decisionsById.get(m.from);
      expect(node?.variation, m.from).toBe(m.variation);
      expect(new Chess(playMove(node!.fen, node!.decision!.play)!.fen).turn()).toBe('w');
    }
  });
});

describe('computer opponent', () => {
  it('leaves the choice to Stockfish from its lowest rating on', async () => {
    const { search, asked } = answer(list, 'g1f3');
    expect(await chooseMove(search, START_FEN, 1600, () => 0, signal)).toBe('g1f3');
    expect(asked[0]).toMatchObject({ elo: 1600 });
  });

  it('errs more often the weaker it is', async () => {
    const mean = async (elo: number) => {
      const random = seeded(1);
      let loss = 0;
      for (let i = 0; i < 400; i++) {
        const move = await chooseMove(answer(list).search, START_FEN, elo, random, signal);
        loss += 50 - list.find((s) => s.pv[0] === move)!.cp!;
      }
      return loss / 400;
    };
    const [weak, better] = [await mean(600), await mean(1200)];
    expect(weak).toBeGreaterThan(better * 1.5);
    expect(better).toBeGreaterThan(0);
  });

  it('has no move when the game is over', async () => {
    expect(await chooseMove(answer([]).search, START_FEN, 800, () => 0, signal)).toBeNull();
    expect(await evaluate(answer([]).search, START_FEN, 1, signal)).toEqual({ cp: 0, best: null });
  });
});

describe('a random middlegame', () => {
  const draw = (variations: Parameters<typeof randomMiddlegame>[0], last: string | null) => Array.from({ length: 50 }, (_, i) => randomMiddlegame(variations, last, () => i / 50));
  it('can be any position of the chosen variations, except the last one', () => {
    const fantasy = middlegames.filter((m) => m.variation === 'fantasy');
    expect(new Set(draw(['fantasy'], null))).toEqual(new Set(fantasy));
    expect(draw(['fantasy'], fantasy[0]!.from)).not.toContain(fantasy[0]);
    expect(new Set(draw(middlegames.map((m) => m.variation), null)).size).toBe(middlegames.length);
  });
  it('repeats the only position there is', () => {
    const only = middlegames.find((m) => m.variation === 'two-knights')!;
    expect(draw(['two-knights'], only.from)[0]).toBe(only);
  });
});

describe('mistakes in the middlegame', () => {
  const at = (cp: number) => ({ cp, best: null });
  it('are measured from Black', () => {
    // `before` is seen from Black, `after` from White.
    expect(lossOf(at(20), at(150))).toBe(170);
    expect(lossOf(at(20), at(-60))).toBe(0);
    expect(isBlunder(at(20), at(150))).toBe(true);
    expect(isBlunder(at(20), at(80))).toBe(false);
  });

  it('do not interrupt a game that is decided', () => {
    expect(isBlunder(at(-700), at(990))).toBe(false);
    expect(isBlunder(at(950), at(-600))).toBe(false);
    expect(isBlunder(at(950), at(-100))).toBe(true);
    expect(isBlunder(at(0), at(9998))).toBe(true);
  });
});
