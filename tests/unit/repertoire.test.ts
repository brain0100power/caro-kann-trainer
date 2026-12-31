import { readFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { START_FEN, playMove, positionKey, sideToMove } from '../../src/chess/position';
import { describeEngineMove, type EngineMoves } from '../../src/repertoire/engine';
import engineMoves from '../../src/repertoire/engine-moves.json';
import { buildGraph, judgeMove, listedMoves, RepertoireError } from '../../src/repertoire/graph';
import { repertoireSpec } from '../../src/repertoire/index';
import type { PositionSpec, RepertoireSpec } from '../../src/repertoire/types';
import { follow, goTo, walkLine } from '../../src/features/learn/navigation';

const graph = buildGraph(repertoireSpec);
const rated = buildGraph(repertoireSpec, engineMoves.positions as unknown as Record<string, EngineMoves>);
const keyAfter = (line: string): string =>
  positionKey(line.split(' ').reduce((fen, san) => playMove(fen, san)!.fen, START_FEN));

const spec = (positions: PositionSpec[], transpositions: string[] = []): RepertoireSpec => ({
  version: 'test',
  variations: [{ id: 'sidelines', name: '', eco: '', start: 'e4 c6', summary: '', structure: '', blackPlans: [], whitePlans: [], positions, transpositions }],
});
const root: PositionSpec = { id: 'a', after: 'e4', play: 'c6', why: 'x' };

describe('repertoire', () => {
  it('has parseable positions and edges that lead where they claim', () => {
    for (const node of graph.nodes.values()) {
      expect(() => new Chess(node.fen)).not.toThrow();
      for (const e of node.edges) expect(positionKey(playMove(node.fen, e.san)!.fen)).toBe(e.to);
    }
  });

  it('answers every covered position with exactly the preferred move', () => {
    for (const node of graph.nodes.values()) {
      if (sideToMove(node.fen) === 'b') expect(node.edges.map((e) => e.san)).toEqual([node.decision!.play]);
    }
  });

  it.each([
    ['e4 c6 d4 d5 Nd2 dxe4 Nxe4', 'e4 c6 d4 d5 Nc3 dxe4 Nxe4', 'cla-nxe4'],
    ['e4 c6 c4 d5 exd5 cxd5 d4', 'e4 c6 d4 d5 exd5 cxd5 c4', 'pan-root'],
    ['e4 c6 Nf3 d5 Nc3', 'e4 c6 Nc3 d5 Nf3', 'tkn-root'],
    ['e4 c6 Nc3 d5 d4', 'e4 c6 d4 d5 Nc3', 'cla-root'],
  ])('joins the transposition %s', (a, b, id) => {
    expect(keyAfter(a)).toBe(keyAfter(b));
    expect(walkLine(graph, a.split(' ')).keys.at(-1)).toBe(graph.decisionsById.get(id)!.key);
  });

  it.each([
    ['e4 c6 d4 d5 e5', 'advance'],
    ['e4 c6 d4 d5 Nd2', 'classical'],
    ['e4 c6 d4 d5 exd5 cxd5 Bd3', 'exchange'],
    ['e4 c6 d4 d5 exd5 cxd5 c4', 'panov'],
    ['e4 c6 d4 d5 f3', 'fantasy'],
    ['e4 c6 Nc3 d5 Nf3', 'two-knights'],
    ['e4 c6 d3', 'sidelines'],
  ])('classifies %s as %s', (line, variation) => {
    expect(graph.nodes.get(keyAfter(line))!.variation).toBe(variation);
  });

  it('separates preferred, accepted, outside and mistaken moves', () => {
    const adv = graph.decisionsById.get('adv-root')!;
    expect(judgeMove(adv, 'Bf5').kind).toBe('preferred');
    expect(judgeMove(adv, 'c5').kind).toBe('accepted');
    expect(judgeMove(adv, 'e6')).toMatchObject({ kind: 'outside', note: expect.any(String) });
    expect(judgeMove(adv, 'a6')).toEqual({ kind: 'outside' });
    expect(judgeMove(rated.decisionsById.get('adv-root')!, 'Nh6')).toMatchObject({ note: expect.stringContaining('Stockfish') });
    expect(judgeMove(graph.decisionsById.get('adv-tal')!, 'e6').kind).toBe('mistake');
  });
});

describe('repertoire validation', () => {
  const problems = (s: RepertoireSpec): string => {
    try {
      buildGraph(s);
    } catch (e) {
      if (e instanceof RepertoireError) return e.message;
      throw e;
    }
    return '';
  };

  it('accepts a minimal repertoire', () => expect(problems(spec([root]))).toBe(''));
  it.each([
    ['illegal moves', spec([{ ...root, play: 'c4' }]), 'illegal move c4'],
    ['illegal listed mistakes', spec([{ ...root, mistakes: [{ move: 'Ke7', note: '' }] }]), 'illegal move Ke7'],
    ['non-canonical notation', spec([{ ...root, also: [{ move: 'Ngf6', note: '' }] }]), 'write Nf6'],
    ['a missing answer', spec([root], ['e4 c6 d4']), 'no answer defined after "e4 c6 d4"'],
    ['the same position twice', spec([root, { ...root, id: 'b' }]), 'same position as a'],
    ['a line that leaves the repertoire', spec([root, { id: 'b', after: 'e4 e5 Nf3', play: 'Nc6', why: 'x' }]), 'continues with e5'],
    ['a move listed twice', spec([{ ...root, also: [{ move: 'c6', note: '' }] }]), 'listed twice'],
  ])('reports %s', (_, s, message) => expect(problems(s)).toContain(message));
});

describe('engine evaluations', () => {
  const file = JSON.parse(readFileSync('docs/engine-evaluations.json', 'utf8')) as {
    positions: { id: string; fen: string; moves: { move: string; role: string; loss: number }[] }[];
  };

  it('cover the current repertoire', () => {
    expect(file.positions.map((p) => p.id)).toEqual([...graph.decisionsById.keys()]);
    for (const p of file.positions) {
      const node = graph.decisionsById.get(p.id)!;
      const d = node.decision!;
      expect(p.fen).toBe(node.key);
      const listed = [d.play, ...[...(d.also ?? []), ...(d.outside ?? []), ...(d.mistakes ?? [])].map((m) => m.move)];
      expect(p.moves.map((m) => m.move)).toEqual(listed);
    }
  });

  it('support the labels: accepted moves are sound and mistakes are costly', () => {
    for (const p of file.positions) {
      for (const m of p.moves) {
        const label = `${p.id} ${m.move}`;
        if (m.role === 'play') expect(m.loss, label).toBeLessThanOrEqual(50);
        if (m.role === 'also') expect(m.loss, label).toBeLessThanOrEqual(65);
        if (m.role === 'mistake') expect(m.loss, label).toBeGreaterThanOrEqual(60);
      }
    }
  });
});

describe('ratings of moves without a comment', () => {
  it('cover every legal move of every position', () => {
    for (const [id, node] of rated.decisionsById) {
      const listed = listedMoves(node.decision!);
      const legal = new Chess(node.fen).moves().filter((san) => !listed.includes(san));
      expect(Object.keys(node.engine ?? {}).sort(), id).toEqual(legal.sort());
      for (const san of legal) expect(judgeMove(node, san), `${id} ${san}`).toMatchObject({ note: expect.any(String) });
    }
  });

  it('show only lines that can be played and never the answer', () => {
    for (const [id, node] of rated.decisionsById) {
      for (const [san, move] of Object.entries(node.engine!)) {
        if (!move[1]) continue;
        let fen = playMove(node.fen, san)!.fen;
        for (const reply of move[1].split(' ')) fen = playMove(fen, reply)!.fen;
        const { note } = describeEngineMove(move, node.fen, node.decision!);
        // White moves are numbered, Black moves are not.
        const black = note.split('best reply is ')[1]?.replace(/\.$/, '').split(' ').filter((t) => !/^\d/.test(t)) ?? [];
        for (const a of [node.decision!.play, ...(node.decision!.also ?? []).map((x) => x.move)]) expect(black, `${id} ${san}`).not.toContain(a);
      }
    }
  }, 30_000);

  it('describe good, slightly worse and bad moves differently', () => {
    const node = rated.decisionsById.get('adv-tal')!;
    const say = (loss: number, line?: string) => describeEngineMove(line ? [loss, line] : [loss], node.fen, node.decision!);
    expect(say(10)).toEqual({ mistake: false, note: expect.stringContaining('a good move too') });
    expect(say(70, 'Bd3 Bxd3')).toEqual({ mistake: false, note: 'It is playable, but Stockfish rates it a little worse. White\'s best reply is 5.Bd3 Bxd3.' });
    expect(say(300, 'g4 h5 gxf5')).toEqual({ mistake: true, note: 'Stockfish rates it clearly worse than the best move.' });
  });
});

describe('learn navigation', () => {
  it('keeps the continuation when the same move is replayed and drops it on a branch', () => {
    const walk = goTo(walkLine(graph, 'e4 c6 d4 d5 e5'.split(' ')), 2);
    const edges = graph.nodes.get(walk.keys[2]!)!.edges;
    expect(follow(walk, edges.find((e) => e.san === 'd4')!)).toMatchObject({ cursor: 3, sans: ['e4', 'c6', 'd4', 'd5', 'e5'] });
    expect(follow(walk, edges.find((e) => e.san === 'Nc3')!)).toMatchObject({ cursor: 3, sans: ['e4', 'c6', 'Nc3'] });
  });
});
