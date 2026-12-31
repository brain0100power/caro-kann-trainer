import { describe, expect, it } from 'vitest';
import { START_FEN, playMove, positionKey } from '../../src/chess/position';
import { listPieces, materialDifference } from '../../src/chess/material';
import { balanceFrom, blackShare, describeBalance, finalBalance, knownBalances, type BalanceData } from '../../src/engine/balance';
import { EngineError, UciEngine, isAborted, toCp, type Transport } from '../../src/engine/uci';
import balances from '../../src/repertoire/balances.json';
import { buildGraph } from '../../src/repertoire/graph';
import { repertoireSpec } from '../../src/repertoire/index';

const graph = buildGraph(repertoireSpec);
const fenAfter = (line: string) => line.split(' ').reduce((fen, san) => playMove(fen, san)!.fen, START_FEN);

/** Answers like Stockfish. `searches` holds the output of each search in turn. */
function fakeEngine(searches: string[][], { hold = false } = {}) {
  const sent: string[] = [];
  let say: (line: string) => void = () => {};
  let fail: () => void = () => {};
  const finish = () => searches.shift()?.forEach((l) => say(l));
  const transport: Transport = {
    listen: (onLine, onFail) => {
      say = onLine;
      fail = onFail;
    },
    post: (c) => {
      sent.push(c);
      queueMicrotask(() => {
        if (c === 'uci') say('uciok');
        if (c === 'isready') say('readyok');
        if (c === 'stop' || (c.startsWith('go') && !hold)) finish();
      });
    },
    close: () => {},
  };
  return { engine: new UciEngine(transport), sent, crash: () => fail() };
}
const info = (depth: number, rank: number, cp: number | string, pv: string) => `info depth ${depth} seldepth 9 multipv ${rank} score ${typeof cp === 'number' ? `cp ${cp}` : cp} nodes 1 nps 1 time 1 pv ${pv}`;

describe('engine', () => {
  it('never mixes scores of different depths', async () => {
    // a2a3 looks great at depth 1 and is not among the best two later.
    const { engine } = fakeEngine([[
      info(1, 1, 300, 'a2a3'), info(1, 2, 10, 'e2e4'),
      info(2, 1, 30, 'e2e4 e7e5'), info(2, 2, 20, 'd2d4'),
      info(3, 1, 35, 'd2d4 d7d5'), 'bestmove d2d4',
    ]]);
    const { scores, history } = await engine.search(START_FEN, { nodes: 1, count: 2 });
    expect(scores.map((s) => [s.pv[0], s.cp, s.depth])).toEqual([['e2e4', 30, 2], ['d2d4', 20, 2]]);
    expect(history.get(1)!.get('a2a3')).toBe(300);
  });

  it('returns the last score for a single line and leaves out bounds', async () => {
    const { engine } = fakeEngine([[info(5, 1, 12, 'e2e4'), info(6, 1, 15, 'd2d4 d7d5'), info(7, 1, 90, 'g2g4').replace('score cp 90', 'score cp 90 lowerbound'), 'bestmove d2d4']]);
    const { scores, move } = await engine.search(START_FEN, { nodes: 1 });
    expect(scores).toEqual([{ cp: 15, depth: 6, pv: ['d2d4', 'd7d5'] }]);
    expect(move).toBe('d2d4');
  });

  it('keeps mates apart from centipawns', async () => {
    const { engine } = fakeEngine([[info(5, 1, 'mate 3', 'e2e4'), info(5, 2, 900, 'd2d4'), info(5, 3, 'mate -2', 'a2a3'), 'bestmove e2e4']]);
    const { scores } = await engine.search(START_FEN, { nodes: 1, count: 3 });
    expect(scores.map((s) => s.mate)).toEqual([3, undefined, -2]);
    expect(scores.map(toCp)).toEqual([9997, 900, -9998]);
  });

  it('has no move in a finished game', async () => {
    const { engine } = fakeEngine([['info depth 0 score mate 0', 'bestmove (none)']]);
    expect(await engine.search(START_FEN, { nodes: 1 })).toMatchObject({ scores: [], move: null });
  });

  it('stops a cancelled search, drops waiting ones and goes on with the next', async () => {
    const { engine, sent } = fakeEngine([[info(1, 1, 1, 'e2e4'), 'bestmove e2e4'], [info(1, 1, 2, 'd2d4'), 'bestmove d2d4']], { hold: true });
    const [a, b] = [new AbortController(), new AbortController()];
    const updates: unknown[] = [];
    const first = engine.search(START_FEN, { nodes: 1, signal: a.signal, onUpdate: (s) => updates.push(s) }).catch((e: unknown) => isAborted(e));
    const second = engine.search(START_FEN, { nodes: 2, signal: b.signal }).catch((e: unknown) => isAborted(e));
    const third = engine.search(START_FEN, { nodes: 3 });
    b.abort();
    await new Promise((r) => setTimeout(r));
    a.abort();
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    expect(updates).toEqual([]);
    await new Promise((r) => setTimeout(r));
    expect(sent.filter((c) => c.startsWith('go'))).toEqual(['go nodes 1', 'go nodes 3']);
    // Ends the third search.
    (engine as unknown as { transport: Transport }).transport.post('stop');
    expect((await third).move).toBe('d2d4');
  });

  it('reports a crash to running and later searches', async () => {
    const { engine, crash } = fakeEngine([[]], { hold: true });
    const running = engine.search(START_FEN, { nodes: 1 });
    await new Promise((r) => setTimeout(r));
    crash();
    await expect(running).rejects.toThrow(EngineError);
    await expect(engine.search(START_FEN, { nodes: 1 })).rejects.toThrow(EngineError);
    expect(engine.failed).toBe(true);
  });

  it('limits its strength only when asked to, within what Stockfish allows', async () => {
    const { engine, sent } = fakeEngine([['bestmove e2e4'], ['bestmove e2e4']]);
    await engine.search(START_FEN, { nodes: 1, elo: 900 });
    expect(sent).toContain('setoption name UCI_Elo value 1320');
    await engine.search(START_FEN, { nodes: 1 });
    expect(sent.filter((c) => c.includes('LimitStrength')).at(-1)).toContain('false');
  });
});

describe('balance', () => {
  const black = fenAfter('e4');
  it('is seen from Black', () => {
    expect(balanceFrom({ cp: 40 }, START_FEN)).toEqual({ cp: -40 });
    expect(balanceFrom({ cp: 40 }, black)).toEqual({ cp: 40 });
    expect(balanceFrom({ mate: 2 }, START_FEN)).toEqual({ mate: -2 });
  });

  it('is described in words', () => {
    expect(describeBalance({ cp: -42 }, black)).toBe('White +0.4');
    expect(describeBalance({ cp: 120 }, black)).toBe('Black +1.2');
    expect(describeBalance({ cp: 3 }, black)).toBe('Equal');
    expect(describeBalance({ mate: 3 }, black)).toBe('Black mates in 3');
    expect(describeBalance({ mate: -1 }, black)).toBe('White mates in 1');
  });

  it('knows finished games', () => {
    const mated = fenAfter('f3 e5 g4 Qh4#');
    expect(finalBalance(mated)).toEqual({ mate: 0 });
    expect(describeBalance({ mate: 0 }, mated)).toBe('Checkmate, Black wins');
    expect(blackShare({ mate: 0 }, mated)).toBe(1);
    expect(finalBalance('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')).toEqual({ cp: 0 });
    expect(finalBalance(START_FEN)).toBeNull();
  });

  it('fills the bar evenly and in the right direction', () => {
    expect(blackShare({ cp: 0 }, black)).toBe(0.5);
    expect(blackShare({ cp: 100 }, black)).toBeCloseTo(0.59, 2);
    expect(blackShare({ mate: -4 }, black)).toBe(0);
  });

  it('is known for every repertoire position and every accepted move', () => {
    const known = knownBalances(graph, balances as unknown as BalanceData);
    for (const node of graph.nodes.values()) {
      expect(known.has(node.key), node.line.join(' ')).toBe(true);
      for (const m of node.decision?.also ?? []) expect(known.has(positionKey(playMove(node.fen, m.move)!.fen))).toBe(true);
    }
    for (const b of known.values()) expect('cp' in b && Math.abs(b.cp)).toBeLessThan(1000);
  });
});

describe('material', () => {
  it('cancels equal trades', () => {
    expect(materialDifference(START_FEN)).toEqual({ white: {}, black: {}, lead: 0 });
    // Black has won a pawn, and has a bishop for a knight.
    const m = materialDifference('4k3/pp6/8/8/8/8/P7/4KN1b w - - 0 1');
    expect(m).toEqual({ white: { n: 1 }, black: { b: 1, p: 1 }, lead: 1 });
    expect(listPieces(m.black)).toEqual(['b', 'p']);
  });
});
