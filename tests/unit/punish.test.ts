import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { START_FEN, playMove, replayLine } from '../../src/chess/position';
import type { Score, SearchResult } from '../../src/engine/uci';
import { MIN_ADVANTAGE, buildSolution, finishLine, materialGain, playOut, settle, settledAt, type Search } from '../../src/punish/build';
import { pack, unpack, type PackedPuzzle, type Puzzle } from '../../src/punish/puzzles';
import data from '../../src/punish/puzzles.json';
import { estimateRating, naturalness } from '../../src/punish/rating';
import {
  answerPuzzle, choosePuzzles, describeGain, describePieces, describeSolution, hintPuzzle, mistakeShare, resultSoFar, showSolution, skipPuzzle, solvedPuzzles, solutionBalances, solutionMoves, solutionStart, sourceKeys, startPuzzle, whiteMoves,
  type PuzzleAttempt, type PuzzleChoice, type PuzzleRun,
} from '../../src/punish/session';
import { buildGraph } from '../../src/repertoire/graph';
import { repertoireSpec } from '../../src/repertoire/index';
import { at, seeded } from '../helpers';

const puzzles = (data.puzzles as unknown as PackedPuzzle[]).map(unpack);
const fenAfter = (line: string) => replayLine(line.split(' ')).at(-1)!.fen;

const puzzle: Puzzle = {
  id: 'p', line: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6'.split(' '), theory: 7, mistake: 'Bd3', better: 'Nxf6+', variation: 'classical',
  steps: [{ accept: ['Nxe4'], reply: 'Bxe4' }, { accept: ['Qxd4', 'g6'] }], gain: { won: 'np', lost: '' }, advantage: 400, cost: 420, rating: 1000,
};
const solving = whiteMoves(startPuzzle(puzzle));

describe('generated exercises', () => {
  const graph = buildGraph(repertoireSpec);

  it('are many, and spread over the ratings', () => {
    expect(puzzles.length).toBeGreaterThan(300);
    expect(new Set(puzzles.map((p) => p.id)).size).toBe(puzzles.length);
    for (const [from, to] of [[700, 1100], [1100, 1500], [1500, 1900]] as const) {
      expect(puzzles.filter((p) => p.rating >= from && p.rating < to).length, `${from}-${to}`).toBeGreaterThan(20);
    }
  });

  // One test per variation, because checking all of them takes several seconds.
  const variations = [...new Set(puzzles.map((p) => p.variation))];
  it.each(variations)('only contain legal moves, with Black to find them: %s', (variation) => {
    for (const p of puzzles.filter((q) => q.variation === variation)) {
      const chess = new Chess();
      for (const san of p.line) chess.move(san);
      expect(chess.turn(), p.id).toBe('w');
      expect(() => new Chess(chess.fen()).move(p.better), p.id).not.toThrow();
      expect(p.better).not.toBe(p.mistake);
      chess.move(p.mistake);
      for (const step of p.steps) {
        expect(step.accept.length, p.id).toBeGreaterThan(0);
        for (const san of step.accept) expect(chess.moves(), p.id).toContain(san);
        chess.move(step.accept[0]!);
        if (step.reply) chess.move(step.reply);
      }
      expect(p.steps.every((s, i) => !!s.reply === i < p.steps.length - 1), p.id).toBe(true);
      expect(p.gain === 'mate', p.id).toBe(chess.isCheckmate());
    }
  });

  it('win on the board what they claim, and end with the move that wins it', () => {
    for (const p of puzzles.filter((q) => q.gain !== 'mate')) {
      const before = replayLine(p.line).at(-1)!.fen;
      const end = replayLine([...p.line, p.mistake, ...solutionMoves(p)]).at(-1)!;
      expect(end.move!.san, p.id).toMatch(/[x=]/);
      // White may take something back right after the last move.
      const after = [end.fen, ...new Chess(end.fen).moves({ verbose: true }).filter((m) => m.captured).map((m) => m.after)];
      const seen = after.map((fen) => materialGain(before, fen)).filter((g) => g.value >= 1).map(({ won, lost }) => ({ won, lost }));
      expect(seen, p.id).toContainEqual(p.gain);
    }
  }, 30_000);

  it('start from the repertoire and leave it with a real mistake', () => {
    const keyOf = sourceKeys();
    for (const p of puzzles) {
      expect(p.advantage, p.id).toBeGreaterThanOrEqual(MIN_ADVANTAGE);
      expect(p.cost, p.id).toBeGreaterThan(0);
      expect(graph.nodes.has(keyOf({ ...p, line: p.line.slice(0, p.theory) })), p.id).toBe(true);
    }
  });

  it('survive packing', () => {
    for (const p of [puzzles[0]!, puzzles.at(-1)!]) expect(unpack(pack(p))).toEqual(p);
  });
});

describe('solving', () => {
  it('goes on until everything is won', () => {
    expect(solving.line.at(-1)).toBe('Bd3');
    let run = answerPuzzle(solving, 'Nxe4', 'once');
    expect(run).toMatchObject({ phase: 'reply', outcome: null });
    run = whiteMoves(run);
    expect(run).toMatchObject({ phase: 'solve', step: 1 });
    expect(run.line.at(-1)).toBe('Bxe4');
    run = answerPuzzle(run, 'Qxd4', 'once');
    expect(run).toMatchObject({ phase: 'done', outcome: 'unaided', alternative: null });
    expect(run.line).toEqual([...puzzle.line, 'Bd3', ...solutionMoves(puzzle)]);
  });

  it('accepts a second good move and any checkmate', () => {
    const second = whiteMoves(answerPuzzle(solving, 'Nxe4', 'once'));
    const run = answerPuzzle(second, 'g6', 'none');
    expect(run).toMatchObject({ outcome: 'unaided', alternative: 'g6' });
    expect(run.line.at(-1)).toBe('Qxd4');
    expect(answerPuzzle(solving, 'Qd1#', 'none')).toMatchObject({ outcome: 'unaided' });
  });

  it('goes on with the main line after another good move, so that the goal is reached', () => {
    const open = whiteMoves(startPuzzle({ ...puzzle, steps: [{ accept: ['Nxe4', 'Qxd4'], reply: 'Bxe4' }, { accept: ['Qxd4'] }] }));
    const run = answerPuzzle(open, 'Qxd4', 'none');
    expect(run).toMatchObject({ phase: 'reply', outcome: null, alternative: 'Qxd4' });
    expect(run.line.at(-1)).toBe('Nxe4');
    expect(answerPuzzle(whiteMoves(run), 'Qxd4', 'none')).toMatchObject({ phase: 'done', outcome: 'unaided', alternative: null });
  });

  it('keeps the move that was played in an exercise from an own game', () => {
    const own = { ...puzzle, steps: [{ accept: ['Nxe4', 'Qxd4'] }], own: { gameId: 'g', played: 'e6', opponent: 'x', url: null } };
    expect(answerPuzzle(whiteMoves(startPuzzle(own)), 'Qxd4', 'none').line.at(-1)).toBe('Qxd4');
  });

  it('never counts help or a second try as unaided', () => {
    const last = (run: PuzzleRun) => answerPuzzle(whiteMoves(answerPuzzle(run, 'Nxe4', 'once')), 'Qxd4', 'once').outcome;
    expect(last(hintPuzzle(solving, 3))).toBe('hinted');
    expect(last(answerPuzzle(solving, 'e6', 'once'))).toBe('retried');
    expect(last(answerPuzzle(hintPuzzle(solving, 3), 'e6', 'once'))).toBe('retried');
    expect(hintPuzzle(solving, 0)).toBe(solving);
  });

  it('shows the whole solution after the last try, from the open step on', () => {
    const run = answerPuzzle(answerPuzzle(solving, 'e6', 'once'), 'a6', 'once');
    expect(run).toMatchObject({ phase: 'done', outcome: 'failed', lastWrong: 'a6' });
    expect(run.line.at(solutionStart(run)! - 1)).toBe('Nxe4');
    expect(answerPuzzle(solving, 'e6', 'none').outcome).toBe('failed');
    expect(showSolution(solving).outcome).toBe('failed');
    expect(skipPuzzle(solving).outcome).toBe('skipped');
    expect(showSolution(run)).toBe(run);
  });

  it('is on record from the first wrong move or hint on', () => {
    expect(resultSoFar(solving)).toBeNull();
    expect(resultSoFar(hintPuzzle(solving, 3))).toBe('hinted');
    expect(resultSoFar(answerPuzzle(solving, 'e6', 'once'))).toBe('retried');
    expect(resultSoFar(showSolution(solving))).toBe('failed');
  });

  it('ignores moves while White is to move', () => {
    expect(answerPuzzle(startPuzzle(puzzle), 'Nxe4', 'once').phase).toBe('mistake');
  });

  it('shows the balance that belongs to the solution', () => {
    const known = solutionBalances(puzzle);
    expect(known.size).toBe(4);
    expect([...known.values()]).toContainEqual({ cp: 400 });
    expect(solutionBalances({ ...puzzle, gain: 'mate' }).size).toBe(0);
  });
});

describe('texts', () => {
  it('name what is won', () => {
    expect(describePieces('p')).toBe('a pawn');
    expect(describePieces('qnpp')).toBe('a queen, a knight and two pawns');
    expect(describeGain(puzzle)).toBe('wins a knight and a pawn');
    expect(describeGain({ ...puzzle, gain: { won: 'q', lost: 'r' } })).toBe('wins a queen for a rook');
    expect(describeGain({ ...puzzle, gain: 'mate' })).toBe('leads to checkmate');
  });

  it('do not promise an advantage in own games', () => {
    expect(describeSolution(puzzle)).toBe('5...Nxe4 6.Bxe4 Qxd4 wins a knight and a pawn.');
    const own = { ...puzzle, steps: [{ accept: ['Nxe4'] }], gain: 'position' as const, advantage: -80, cost: 210, own: { gameId: 'g', played: 'h6', opponent: 'Alpha', url: null } };
    expect(describeSolution(own)).toBe('5...Nxe4 is about 2.1 pawns better than 5...h6.');
    expect(describeSolution({ ...own, gain: 'mate' })).toBe('5...Nxe4 leads to checkmate.');
  });

  it('are complete for every exercise', () => {
    for (const p of puzzles) expect(describeGain(p), p.id).not.toMatch(/undefined|wins $|wins {2}| {2}/);
  });
});

describe('choice of exercises', () => {
  const now = 1e12;
  const DAY = 86_400_000;
  const keyOf = sourceKeys();
  const base: PuzzleChoice = { puzzles, attempts: [], statistics: null, keyOf, rating: 1600, variations: ['advance', 'classical', 'exchange'], count: 12, now };
  const attempt = (p: Puzzle, at: number, outcome: PuzzleAttempt['outcome']): PuzzleAttempt => ({ id: `${p.id}${at}`, sessionId: 's', puzzleId: p.id, at, outcome });
  const mean = (list: Puzzle[]) => list.reduce((sum, p) => sum + p.rating, 0) / list.length;

  it('follows the rating of the opponents', () => {
    const level = (rating: number) => mean(choosePuzzles({ ...base, rating, count: 25 }, seeded(1)));
    expect(level(1000)).toBeLessThan(1250);
    expect(level(1400)).toBeGreaterThan(level(1000) + 100);
    expect(level(1800)).toBeGreaterThan(level(1400) + 100);
  });

  it('keeps to the chosen variations without repeating anything', () => {
    const chosen = choosePuzzles({ ...base, variations: ['advance'], count: 20 }, seeded(2));
    expect(chosen).toHaveLength(20);
    expect(new Set(chosen).size).toBe(20);
    expect(chosen.every((p) => p.variation === 'advance')).toBe(true);
    expect(choosePuzzles({ ...base, variations: [] }, seeded(2))).toEqual([]);
  });

  it('brings missed ones back, and lets solved ones rest', () => {
    const [missed, solved, solvedLater, old] = choosePuzzles({ ...base, count: 4 }, seeded(3)) as [Puzzle, Puzzle, Puzzle, Puzzle];
    const attempts = [
      attempt(missed, now - DAY, 'failed'), attempt(solved, now - DAY, 'unaided'),
      attempt(solvedLater, now - 2 * DAY, 'failed'), attempt(solvedLater, now - DAY, 'unaided'), attempt(old, now - 60 * DAY, 'unaided'),
    ];
    const few = [missed, solved, solvedLater, old];
    const chosen = choosePuzzles({ ...base, puzzles: few, attempts, count: 6 }, seeded(4));
    expect(new Set(chosen)).toEqual(new Set([missed, old]));
  });

  it('does not take a move for solved that was shown on the same day', () => {
    const p = puzzles[0]!;
    const evening = at(5, 18);
    for (const help of ['failed', 'hinted', 'retried', 'skipped'] as const) {
      const shown = [attempt(p, evening, help), attempt(p, evening + 60_000, 'unaided')];
      expect(solvedPuzzles(shown), help).toEqual(new Set());
      expect(choosePuzzles({ ...base, puzzles: [p], variations: [p.variation], attempts: shown, count: 3, now: evening + 120_000 }, seeded(1)), help).toEqual([p]);
      expect(solvedPuzzles([...shown, attempt(p, at(6), 'unaided')])).toEqual(new Set([p.id]));
    }
    expect(solvedPuzzles([attempt(p, evening, 'unaided'), attempt(p, evening + 1, 'failed')])).toEqual(new Set([p.id]));
  });

  it('prefers mistakes that really happen, once there are enough games', () => {
    const source = puzzles.find((p) => puzzles.filter((q) => q.line.join() === p.line.join()).length >= 2)!;
    const same = puzzles.filter((q) => q.line.join() === source.line.join());
    const real = same[1]!;
    const stats = (total: number) => ({ key: 'k', positions: { [keyOf(source)]: { total, moves: { [real.mistake]: total / 10 }, fetchedAt: 0 } } });
    expect(mistakeShare(real, stats(1000), keyOf)).toBe(0.1);
    expect(mistakeShare(same[0]!, stats(1000), keyOf)).toBe(0);
    expect(mistakeShare(real, stats(50), keyOf)).toBeNull();
    const level = same.map((p) => ({ ...p, rating: 1600 }));
    let hits = 0;
    const random = seeded(5);
    for (let i = 0; i < 200; i++) if (choosePuzzles({ ...base, variations: [real.variation], puzzles: level, statistics: stats(1000), count: 1 }, random)[0]!.id === real.id) hits++;
    expect(hits).toBeGreaterThan(150);
  });
});

describe('building a solution', () => {
  const score = (fen: string, san: string, cp: number, ...rest: string[]): Score => {
    const pv = [];
    for (const s of [san, ...rest]) {
      const m = playMove(fen, s)!;
      pv.push(m.uci);
      fen = m.fen;
    }
    return { cp, depth: 12, pv };
  };
  /** `takeBack`: score of any single white move that is asked about, where 0 is the best one. */
  const searchWith = (answers: Record<string, (fen: string) => Score[]>, takeBack = -300): Search => async (fen, { only }) => {
    if (only) return { scores: [{ cp: takeBack, depth: 12, pv: [only] }], move: only, history: new Map() };
    const scores = answers[Object.keys(answers).find((line) => fenAfter(line) === fen)!]!(fen);
    return { scores, move: scores[0]!.pv[0]!, history: new Map([[1, new Map(scores.map((s) => [s.pv[0]!, s.cp!]))]]) } satisfies SearchResult;
  };
  // 5.Bd3 leaves the knight on e4 and the pawn on d4.
  const start = 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Bd3';
  const fair = fenAfter('e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Nxf6+ exf6');

  it('follows the best line until the material is won', async () => {
    const search = searchWith({
      [start]: (f) => [score(f, 'Nxe4', 110, 'Bxe4', 'Qxd4'), score(f, 'Qxd4', 20)],
      [`${start} Nxe4 Bxe4`]: (f) => [score(f, 'Qxd4', 115, 'Qe2'), score(f, 'e6', -10)],
      [`${start} Nxe4 Bxe4 Qxd4 Qe2`]: (f) => [score(f, 'Nd7', 110), score(f, 'e5', 105), score(f, 'Bg4', 104)],
    });
    expect(await buildSolution(search, fair, fenAfter(start))).toEqual({
      steps: [{ accept: ['Nxe4'], reply: 'Bxe4' }, { accept: ['Qxd4'] }], gain: { won: 'p', lost: '' }, advantage: 110, foundAt: 1,
    });
  });

  describe('played out', () => {
    // 7.Nc5 offers a pawn: 7...Nxc5 8.dxc5 Bxc5.
    const line = 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Qf3 e6 c3 Nd7 Nc5';
    const equal = fenAfter(line.slice(0, -4));
    const found = { steps: [{ accept: ['Nxc5'] }], gain: { won: 'p', lost: '' }, advantage: 250, foundAt: 1 };
    const rest = {
      [`${line} Nxc5 dxc5`]: (f: string) => [score(f, 'Nf6', 260, 'Be3'), score(f, 'Bxc5', 250, 'Ne2'), score(f, 'a6', 10)],
      [`${line} Nxc5 dxc5 Bxc5`]: (f: string) => [score(f, 'Ne2', 0, 'Nf6')],
    };
    const whole = { steps: [{ accept: ['Nxc5'], reply: 'dxc5' }, { accept: ['Bxc5', 'Nf6'] }], gain: { won: 'p', lost: '' } };

    it('goes on past a capture that White answers, until the pawn is off the board', async () => {
      const search = searchWith({ ...rest, [`${line} Nxc5`]: (f) => [score(f, 'dxc5', 0, 'Bxc5', 'Ne2')] });
      expect(await playOut(search, equal, equal, fenAfter(line), found)).toMatchObject(whole);
    });

    it('shows what happens if White takes back, unless that is a mistake of its own', async () => {
      const other = { ...rest, [`${line} Nxc5`]: (f: string) => [score(f, 'Ne2', 0, 'Nd7')] };
      expect(await playOut(searchWith(other, -50), equal, equal, fenAfter(line), found)).toMatchObject(whole);
      expect(await playOut(searchWith(other, -300), equal, equal, fenAfter(line), found)).toMatchObject({ steps: [{ accept: ['Nxc5'] }], gain: { won: 'n', lost: '' } });
    });

    it('goes on while White wins back a part of it and there is more to find', async () => {
      const search = searchWith({ ...rest, [`${line} Nxc5`]: (f) => [score(f, 'Ne2', 0, 'a6', 'dxc5')] });
      const two = { ...found, steps: [{ accept: ['Nxc5'], reply: 'dxc5' }, { accept: ['Bxc5'] }] };
      expect(await playOut(search, equal, equal, fenAfter(line), { ...two, gain: { won: 'p', lost: '' } })).toMatchObject({ steps: two.steps });
    });

    it('does not stop when White wins the piece back two moves later', async () => {
      const fork = 'e4 c6 c4 d5 exd5 cxd5 cxd5 Nf6 Nc3 Nxd5 Bc4 Nb6 d4';
      const before = fenAfter(fork.slice(0, -3));
      const search = searchWith({
        [`${fork} Nxc4`]: (f) => [score(f, 'Qa4+', 0, 'Nc6', 'Qxc4', 'Qxd4')],
        [`${fork} Nxc4 Qa4+`]: (f) => [score(f, 'Nc6', 200, 'Qxc4', 'Qxd4'), score(f, 'b5', 0)],
        [`${fork} Nxc4 Qa4+ Nc6`]: (f) => [score(f, 'Qxc4', 0, 'Qxd4', 'Qe2')],
        [`${fork} Nxc4 Qa4+ Nc6 Qxc4`]: (f) => [score(f, 'Qxd4', 200, 'Qe2'), score(f, 'e6', 0)],
        [`${fork} Nxc4 Qa4+ Nc6 Qxc4 Qxd4`]: (f) => [score(f, 'Qe2', 0, 'e6')],
      });
      const result = await playOut(search, before, before, fenAfter(fork), { ...found, steps: [{ accept: ['Nxc4'] }], advantage: 200 });
      expect(result!.steps.map((s) => s.accept[0])).toEqual(['Nxc4', 'Nc6', 'Qxd4']);
      expect(result!.gain).toEqual({ won: 'p', lost: '' });
    });

    it('ends with the capture and only claims what is taken on the board', () => {
      const moves = 'e4 c6 d4 d5 Nf3 dxe4 Ng5 Bf5 g4 Bg6';
      const line = [{ accept: ['Qxd4'], reply: 'c3' }, { accept: ['Qd5'], reply: 'Qb3' }, { accept: ['Nd7'] }];
      // Black has also won the pawn on e4, but before the exercise.
      expect(finishLine(fenAfter(moves), fenAfter(`${moves} Nd2`), line)).toEqual({ steps: [{ accept: ['Qxd4'] }], gain: { won: 'p', lost: '' } });
      expect(finishLine(fenAfter(moves), fenAfter(`${moves} Nd2`), [{ accept: ['Nf6'] }])).toBeNull();
    });

    it('gives up when nothing is won', async () => {
      const search = searchWith({
        [`${line} g6`]: (f) => [score(f, 'Ne2', 0, 'Bg7')],
        [`${line} g6 Ne2`]: (f) => [score(f, 'Bg7', 10)],
      });
      expect(await playOut(search, equal, equal, fenAfter(line), { ...found, steps: [{ accept: ['g6'] }], gain: 'position' })).toBeNull();
    });
  });

  it('gives up without a clear advantage or with too many good moves', async () => {
    const weak = searchWith({ [start]: (f) => [score(f, 'Nxe4', MIN_ADVANTAGE - 1)] });
    expect(await buildSolution(weak, fair, fenAfter(start))).toBeNull();
    const easy = searchWith({ [start]: (f) => ['Nxe4', 'Qxd4', 'e6'].map((san, i) => score(f, san, 300 - i)) });
    expect(await buildSolution(easy, fair, fenAfter(start))).toBeNull();
  });

  it('counts material once exchanges are over', () => {
    const before = fenAfter('e4 c6 d4 d5');
    const line = ['e4d5', 'c6d5', 'g1f3'];
    expect(settle(before, line)).toBe(fenAfter('e4 c6 d4 d5 exd5 cxd5'));
    expect(materialGain(before, settle(before, line)).value).toBe(0);
    expect(materialGain(START_FEN, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNB1KBNR b KQkq - 0 1')).toEqual({ won: 'q', lost: '', value: 9 });
  });

  it('measures how long the engine needs to settle', () => {
    const scores = (a: number, b: number) => new Map([['x', a], ['y', b]]);
    expect(settledAt(new Map([[1, scores(0, 5)], [2, scores(6, 5)], [3, scores(0, 5)], [4, scores(9, 5)]]), 'x')).toBe(4);
  });
});

describe('estimates', () => {
  it('see natural moves as more likely than odd ones', () => {
    const fen = fenAfter('e4 c6 d4 d5');
    for (const natural of ['Nc3', 'exd5', 'e5', 'Bd3']) for (const odd of ['Ke2', 'Bh6', 'h4']) expect(naturalness(fen, natural), `${natural} ${odd}`).toBeGreaterThan(naturalness(fen, odd));
    expect(naturalness(fen, 'Nc3')).toBeGreaterThan(naturalness(fen, 'Na3'));
  });

  it('rate a plain capture lower than a quiet move or a long line', () => {
    const fen = fenAfter('e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Bd3');
    const plain = { steps: [{ accept: ['Nxe4'] }], gain: { won: 'n', lost: '' }, advantage: 500, foundAt: 1 };
    const rating = estimateRating(fen, plain);
    expect(estimateRating(fen, { ...plain, steps: [{ accept: ['g6'] }] })).toBeGreaterThan(rating);
    expect(estimateRating(fen, { ...plain, steps: [{ accept: ['Nxe4'], reply: 'Bxe4' }, { accept: ['Qxd4'] }] })).toBeGreaterThan(rating);
    expect(estimateRating(fen, { ...plain, foundAt: 14 })).toBeGreaterThan(rating);
  });
});
