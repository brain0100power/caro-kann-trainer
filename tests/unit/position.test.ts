import { describe, expect, it } from 'vitest';
import { remember, type KnownMoves } from '../../src/chess/known-moves';
import { START_FEN, describePosition, formatLine, legalTargets, playMove, positionKey } from '../../src/chess/position';
import { buildGraph } from '../../src/repertoire/graph';
import { repertoireSpec } from '../../src/repertoire/index';

const after = (line: string): string => line.split(' ').reduce((fen, san) => playMove(fen, san)!.fen, START_FEN);

describe('positionKey', () => {
  it('ignores move counters', () => {
    expect(positionKey(after('Nf3 Nf6 Ng1 Ng8'))).toBe(positionKey(START_FEN));
  });

  it('keeps side to move and castling rights', () => {
    expect(positionKey(after('e4 e5 Ke2 Ke7 Ke1 Ke8'))).not.toBe(positionKey(after('e4 e5')));
    expect(positionKey('4k3/8/8/8/8/8/8/4K3 w - - 0 1')).not.toBe(positionKey('4k3/8/8/8/8/8/8/4K3 b - - 0 1'));
  });

  it('keeps an en passant square only when the capture is legal', () => {
    expect(positionKey(after('e4 c6 e5 d5'))).toMatch(/ d6$/);
    expect(positionKey(after('e4'))).toMatch(/ -$/);
    expect(positionKey('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1')).toBe(positionKey(after('e4')));
  });

  it('drops an en passant square when the capturing pawn is pinned', () => {
    const fen = '4r1k1/8/8/3pP3/8/8/8/4K3 w - d6 0 1';
    // exd6 would expose the king on the e-file.
    expect(playMove(fen, { from: 'e5', to: 'd6' })).toBeNull();
    expect(positionKey(fen)).toMatch(/ -$/);
  });
});

describe('moves', () => {
  it('rejects illegal moves and lists legal targets', () => {
    expect(playMove(START_FEN, 'e5')).toBeNull();
    expect(playMove(START_FEN, { from: 'e2', to: 'e5' })).toBeNull();
    expect(legalTargets(START_FEN, 'g1').sort()).toEqual(['f3', 'h3']);
  });

  it('formats a line', () => {
    expect(formatLine(['e4', 'c6', 'd4'])).toBe('1.e4 c6 2.d4');
  });
});

describe('remembered moves', () => {
  it('build the same repertoire without calculating a move', () => {
    const first = remember();
    const graph = buildGraph(repertoireSpec, {}, first.play);
    // Passed on as JSON, like in the app.
    const second = remember(JSON.parse(JSON.stringify(first.all())) as KnownMoves);
    expect(buildGraph(repertoireSpec, {}, second.play)).toEqual(graph);
    expect(second.all()).toEqual(first.all());
    for (const node of graph.nodes.values()) expect(positionKey(node.fen)).toBe(node.key);
  });

  it('are completed by moves that were not known', () => {
    const { play, all } = remember();
    expect(play(START_FEN, 'e4')).toMatchObject({ san: 'e4', uci: 'e2e4' });
    expect(play(START_FEN, 'e5')).toBeNull();
    expect(all().moves).toEqual([[0, 'e4', 'e2e4', 1]]);
  });
});

it('describes a position in words', () => {
  expect(describePosition('4k3/8/8/8/8/8/4P3/R3K2R b KQ - 0 1')).toBe('White: king e1, rooks a1 h1, pawn e2. Black: king e8. Black to move.');
});
