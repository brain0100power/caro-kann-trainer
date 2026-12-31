import { describe, expect, it } from 'vitest';
import type { Score, SearchOptions, SearchResult } from '../../src/engine/uci';
import { playMove } from '../../src/chess/position';
import { downloadChessCom, downloadLichess, type DownloadOptions } from '../../src/games/download';
import { identify, parsePgn, playersIn, splitPgn, type Game, type RawGame } from '../../src/games/game';
import { findMistakes, isOneOf, openGameMisses, reviewGame, selectGames } from '../../src/games/review';
import { buildGraph } from '../../src/repertoire/graph';
import { repertoireSpec } from '../../src/repertoire/index';
import { DEFAULT_SETTINGS } from '../../src/settings/settings';
import { readBackup, writeBackup } from '../../src/storage/backup';
import { attempt } from '../helpers';

const graph = buildGraph(repertoireSpec);
const moves = (line: string) => line.split(' ');
const pgn = (headers: Record<string, string>, line: string) => `${Object.entries({ White: 'Alpha', Black: 'Me', Result: '0-1', ...headers }).map(([k, v]) => `[${k} "${v}"]`).join('\n')}\n\n${line}\n`;
const read = (text: string) => parsePgn(text) as RawGame;
const game = (line: string, extra: Partial<Game> = {}): Game => ({
  id: `g:${line}`, site: 'file', url: null, white: 'Alpha', black: 'Me', whiteRating: null, blackRating: null, result: '0-1', playedAt: 1000, speed: null, moves: moves(line), importedAt: 5000, ...extra,
});

describe('PGN', () => {
  const chessCom = pgn({ Link: 'https://www.chess.com/game/live/123', Site: 'Chess.com', WhiteElo: '1500', Date: '2026.12.20', UTCDate: '2026.12.21', UTCTime: '08:30:00' }, '1. e4 {[%clk 0:09:58.1]} 1... c6 {[%clk 0:09:57]} 2. d4 (2. Nc3 d5) 2... d5 $1 0-1');

  it('reads moves without clocks, variations and marks', () => {
    expect(read(chessCom)).toEqual({
      id: 'chess.com:123', site: 'chess.com', url: 'https://www.chess.com/game/live/123', white: 'Alpha', black: 'Me', whiteRating: 1500, blackRating: null, result: '0-1',
      playedAt: Date.UTC(2026, 11, 21, 8, 30), speed: null, moves: ['e4', 'c6', 'd4', 'd5'],
    });
  });

  it('splits files with any line ends, blank lines and comments that look like headers', () => {
    const second = pgn({ White: 'Beta' }, '1. e4 c6\n{ [White "x"] is no header here }\n2. d4 0-1');
    const file = `\uFEFF${chessCom}\n\n${second}`.replaceAll('\n', '\r\n');
    const games = splitPgn(file).map(read);
    expect(games.map((g) => g.white)).toEqual(['Alpha', 'Beta']);
    expect(splitPgn('')).toEqual([]);
    expect(splitPgn('hello')).toHaveLength(1);
  });

  it.each([
    ['text', 'hello', 'unreadable'],
    ['an illegal move', pgn({}, '1. e4 c6 2. Ke4 1-0'), 'unreadable'],
    ['no moves', pgn({}, '0-1'), 'unreadable'],
    ['no names', '[Event "x"]\n\n1. e4 c6 *', 'unreadable'],
    ['a variant', pgn({ Variant: 'Chess960' }, '1. e4 c6 *'), 'variant'],
    ['a special start', pgn({ SetUp: '1', FEN: '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1' }, '1. e4 *'), 'variant'],
  ])('refuses %s', (_, text, reason) => {
    expect(parsePgn(text)).toBe(reason);
  });

  it('gives the same game the same id, and different games different ones', () => {
    const line = '1. e4 c6 2. d4 d5 0-1';
    expect(read(pgn({ Date: '2026.01.01' }, line)).id).toBe(read(pgn({ Date: '2026.01.01', Annotator: 'x' }, line)).id);
    expect(read(pgn({ Date: '2026.01.01' }, line)).id).not.toBe(read(pgn({ Date: '2026.01.02' }, line)).id);
  });

  it('only accepts addresses of the two sites', () => {
    expect(identify('https://lichess.org/abcdEFGH/black#12')).toMatchObject({ id: 'lichess:abcdEFGH', url: 'https://lichess.org/abcdEFGH/black' });
    expect(identify('https://www.chess.com/live/game/77')).toMatchObject({ id: 'chess.com:77' });
    expect(identify('https://lichess.org/abcdEFGHijkl')).toMatchObject({ id: 'lichess:abcdEFGH' });
    expect(identify('https://lichess.org/broadcast/some-event/round-1/xyz')).toBeNull();
    expect(identify('https://lichess.org/training/12345')).toBeNull();
    expect(identify('javascript:alert(1)')).toBeNull();
    expect(identify('https://evil.example/lichess')).toBeNull();
  });

  it('names the most frequent player first', () => {
    const raw = ['Alpha', 'Beta', 'Gamma'].map((White) => read(pgn({ White, Black: White === 'Beta' ? 'me' : 'Me' }, '1. e4 c6 *')));
    expect(playersIn(raw)[0]).toBe('Me');
  });
});

describe('comparison with the repertoire', () => {
  const review = (line: string) => reviewGame(graph, moves(line));

  it('finds the first deviation of the user', () => {
    const r = review('e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 h6 O-O')!;
    expect(r).toMatchObject({ variation: 'advance', end: { by: 'user', deviation: { ply: 9, san: 'h6' } } });
    expect(r.known).toHaveLength(4);
    expect(r.deviations).toHaveLength(1);
  });

  it('tells a mistake from a sound move outside the repertoire', () => {
    const kinds = new Set<string>();
    for (const node of graph.decisionsById.values()) {
      if (node.line.length < 3) continue;
      const d = node.decision!;
      for (const [list, kind] of [[d.mistakes, 'mistake'], [d.outside, 'outside']] as const) {
        for (const m of list ?? []) {
          const r = reviewGame(graph, [...node.line, m.move])!;
          expect(r.end, `${node.line.join(' ')} ${m.move}`).toMatchObject({ by: 'user', deviation: { verdict: { kind } } });
          kinds.add(kind);
        }
      }
    }
    expect(kinds).toEqual(new Set(['mistake', 'outside']));
  });

  it('counts accepted alternatives as right', () => {
    for (const node of graph.decisionsById.values()) {
      for (const m of node.decision!.also ?? []) {
        const r = reviewGame(graph, [...node.line, m.move]);
        if (r) expect(r.deviations, `${node.line.join(' ')} ${m.move}`).toEqual([]);
      }
    }
  });

  it('notices when White leaves first', () => {
    expect(review('e4 c6 d4 d5 a3 e6')).toMatchObject({ end: { by: 'white', ply: 4, san: 'a3' }, deviations: [] });
  });

  it('does not mind another move order', () => {
    const direct = review('e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 a3 e6')!;
    const other = review('d4 c6 e4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 a3 e6')!;
    expect(other.variation).toBe('classical');
    expect(other.end).toEqual(direct.end);
    expect(other.deviations).toEqual([]);
  });

  it('ignores other openings', () => {
    expect(review('e4 e5 Nf3 Nc6')).toBeNull();
    expect(review('d4 d5 c4 c6')).toBeNull();
    expect(review('e4')).toBeNull();
  });
});

describe('selection', () => {
  const raw = (line: string, extra: Partial<RawGame> = {}): RawGame => {
    const g: Partial<Game> = game(line, extra);
    delete g.importedAt;
    return g as RawGame;
  };

  it('keeps Caro-Kann games as Black and counts the others by reason', () => {
    const list = [raw('e4 c6 d4 d5'), raw('e4 c6 d4 d5', { black: 'Alpha', white: 'Me' }), raw('e4 e5'), 'variant' as const, 'unreadable' as const, 'unreadable' as const];
    const { games, skipped } = selectGames(graph, list, isOneOf(['ME ']), 7);
    expect(games).toEqual([{ ...raw('e4 c6 d4 d5'), importedAt: 7 }]);
    expect(skipped).toEqual({ unreadable: 2, variant: 1, 'not-black': 1, 'other-opening': 1 });
  });

  it('keeps a game once, and nobody matches an empty name', () => {
    expect(selectGames(graph, [raw('e4 c6'), raw('e4 c6')], isOneOf(['Me']), 7).games).toHaveLength(1);
    expect(isOneOf(['', ' '])('')).toBe(false);
  });
});

describe('positions missed in games', () => {
  const entry = (line: string, playedAt: number) => ({ game: game(line, { playedAt }), review: reviewGame(graph, moves(line))! });
  const list = [entry('e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 h6', 10), entry('e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 a6', 20), entry('e4 c6 d4 d5 exd5 cxd5 Bd3 a6', 30)];
  const [often, once] = [list[0]!.review.deviations[0]!.positionId, list[2]!.review.deviations[0]!.positionId];

  it('come with the most frequent first', () => {
    expect(openGameMisses(list, []).map((m) => [m.positionId, m.games])).toEqual([[often, 2], [once, 1]]);
  });

  it('can be settled right after the import, even if the file only has a date', () => {
    const late = [{ ...list[0]!, game: { ...list[0]!.game, playedAt: 9000, importedAt: 5000 } }];
    expect(openGameMisses(late, [attempt(often, 5001, 'unaided')])).toEqual([]);
  });

  it('are settled by a later unaided answer only', () => {
    const open = (...a: ReturnType<typeof attempt>[]) => openGameMisses(list, a).map((m) => m.positionId);
    expect(open(attempt(often, 21, 'unaided'))).toEqual([once]);
    expect(open(attempt(often, 15, 'unaided'))).toEqual([often, once]);
    expect(open(attempt(often, 21, 'hinted'), attempt(once, 31, 'unaided', { repeat: true }))).toEqual([often, once]);
  });
});

describe('mistakes after the opening', () => {
  const line = 'e4 c6 d4 d5 a3 dxe4 Nc3 Nf6 Bg5 h6 Bh4 g5';
  const g = game(line);
  const review = reviewGame(graph, g.moves)!;
  const run = (score: (fen: string, options: SearchOptions) => Score[], signal = new AbortController().signal) =>
    findMistakes(graph, g, review, async (fen, o) => ({ scores: score(fen, o), move: null, history: new Map() }) satisfies SearchResult, { signal, onProgress: () => {} });
  const cp = (fen: string, san: string, value: number): Score => ({ cp: value, depth: 9, pv: [playMove(fen, san)!.uci] });

  it('become exercises with the better move', async () => {
    const found = await run((fen, { only }) => (only ? [{ cp: only === 'h7h6' ? -150 : 45, depth: 9, pv: [only] }] : [cp(fen, 'e6', 50)]));
    expect(found.mistakes).toEqual([{ ply: 9, san: 'h6', loss: 200, better: 'e6', refutation: null }]);
    expect(found.exercises).toHaveLength(1);
    expect(found.exercises[0]).toMatchObject({ mistake: 'Bg5', steps: [{ accept: ['e6'] }], cost: 200, own: { played: 'h6', opponent: 'Alpha' } });
    expect(found.exercises[0]!.line).toEqual(moves('e4 c6 d4 d5 a3 dxe4 Nc3 Nf6'));
    // The result survives a backup.
    const checked = { ...g, ...found };
    const text = writeBackup({ attempts: [], sessions: [], puzzleAttempts: [], games: [checked] }, DEFAULT_SETTINGS, 1);
    expect(readBackup(text)).toMatchObject({ games: [checked], unreadable: 0, uncheckedGames: 0 });
  });

  it('are listed without an exercise when many moves were good', async () => {
    const found = await run((fen, { only }) => (only ? [{ cp: only === 'h7h6' ? -850 : 45, depth: 9, pv: only === 'h7h6' ? [only, 'g5f6'] : [only] }] : ['e6', 'a5', 'b6'].map((san, i) => cp(fen, san, 50 - i))));
    expect(found.exercises).toEqual([]);
    expect(found.mistakes).toEqual([{ ply: 9, san: 'h6', loss: 900, better: 'e6', refutation: 'Bxf6' }]);
  });

  it('are not reported in lost or won positions', async () => {
    const nothing = { mistakes: [], exercises: [] };
    expect(await run((_, { only }) => (only ? [{ cp: -900, depth: 9, pv: [only] }] : [{ cp: -400, depth: 9, pv: ['e7e6'] }]))).toEqual(nothing);
    expect(await run((_, { only }) => (only ? [{ cp: 600, depth: 9, pv: [only] }] : [{ cp: 900, depth: 9, pv: ['e7e6'] }]))).toEqual(nothing);
  });
});

describe('downloads', () => {
  const caro = (id: number) => pgn({ Link: `https://www.chess.com/game/live/${id}` }, '1. e4 c6 2. d4 d5 0-1');
  const setup = (answers: Record<string, () => Response>, extra: Partial<DownloadOptions> = {}) => {
    const asked: { url: string; headers: Headers }[] = [];
    const waits: number[] = [];
    const options: DownloadOptions = {
      player: 'Some_One', max: 100, signal: new AbortController().signal, onProgress: () => {},
      wait: async (ms) => void waits.push(ms),
      request: async (url, init) => {
        asked.push({ url: String(url), headers: new Headers(init?.headers) });
        const answer = Object.entries(answers).find(([part]) => String(url).includes(part));
        if (!answer) throw new TypeError('Failed to fetch');
        return answer[1]();
      },
      ...extra,
    };
    return { asked, waits, options };
  };
  const json = (data: unknown, status = 200) => () => new Response(JSON.stringify(data), { status });
  const archives = { archives: ['2026/10', '2026/11', '2026/12'].map((m) => `https://api.chess.com/pub/player/some_one/games/${m}`) };
  const entry = (id: number, extra = {}) => ({ pgn: caro(id), rules: 'chess', time_class: 'blitz', end_time: 1000 + id, ...extra });

  it('reads chess.com months from the newest back until there are enough games', async () => {
    const { asked, options } = setup({ archives: json(archives), '2026/12': json({ games: [entry(1), entry(2), entry(3, { rules: 'bughouse' })] }), '2026/11': json({ games: [entry(4)] }), '2026/10': json({ games: [entry(5)] }) }, { max: 4 });
    const { games, problem } = await downloadChessCom(options);
    expect(problem).toBeNull();
    expect(games.map((g) => (typeof g === 'string' ? g : g.id))).toEqual(['variant', 'chess.com:2', 'chess.com:1', 'chess.com:4']);
    expect(games[1]).toMatchObject({ speed: 'blitz', playedAt: 1_002_000 });
    expect(asked.map((a) => a.url)).toEqual(['archives', '2026/12', '2026/11'].map((p) => `https://api.chess.com/pub/player/some_one/games/${p}`));
  });

  it('explains what went wrong, and keeps what was loaded before', async () => {
    const problem = async (answers: Parameters<typeof setup>[0], extra = {}) => (await downloadChessCom(setup(answers, extra).options)).problem;
    expect(await problem({})).toBe('blocked');
    expect(await problem({ archives: json({}, 403) })).toBe('blocked');
    expect(await problem({ archives: json({}, 404) })).toBe('unknown-player');
    expect(await problem({ archives: json({ x: 1 }) })).toBe('unusable');
    const partly = setup({ archives: json(archives), '2026/12': json({ games: [entry(1)] }), '2026/11': json({}, 500) });
    expect(await downloadChessCom(partly.options)).toMatchObject({ problem: 'blocked', games: [{ id: 'chess.com:1' }] });
  });

  it('waits when asked to, but not forever', async () => {
    let left = 1;
    const once = setup({ archives: () => (left-- > 0 ? json({}, 429)() : json({ archives: [] })()) });
    expect((await downloadChessCom(once.options)).problem).toBeNull();
    expect(once.waits).toEqual([20_000]);
    expect((await downloadChessCom(setup({ archives: json({}, 429) }).options)).problem).toBe('rate-limit');
  });

  it('never puts anything but a plain name into the address', async () => {
    const { asked, options } = setup({}, { player: '../me?x=1' });
    expect((await downloadChessCom(options)).problem).toBe('unknown-player');
    expect((await downloadLichess({ ...options, token: 't' })).problem).toBe('unknown-player');
    expect(asked).toEqual([]);
  });

  const ndjson = (...games: object[]) => () => new Response(games.map((g) => JSON.stringify(g)).join('\n') + '\n');
  const lichess = { variant: 'standard', speed: 'rapid', createdAt: 5, pgn: pgn({ Site: 'https://lichess.org/abcdEFGH' }, '1. e4 c6 0-1') };

  it('reads Lichess games as Black, with the sign-in only in the header', async () => {
    const { asked, options } = setup({ 'lichess.org': ndjson(lichess, { ...lichess, variant: 'atomic' }) });
    const { games, problem } = await downloadLichess({ ...options, token: 'secret' });
    expect(problem).toBeNull();
    expect(games).toEqual([expect.objectContaining({ id: 'lichess:abcdEFGH', speed: 'rapid', playedAt: 5 }), 'variant']);
    expect(asked[0]!.url).toContain('/api/games/user/Some_One?color=black&max=100');
    expect(asked[0]!.url).not.toContain('secret');
    expect(asked[0]!.headers.get('Authorization')).toBe('Bearer secret');
  });

  it('asks for a sign-in when Lichess hides the player', async () => {
    const { asked, options } = setup({ 'lichess.org': json({ error: 'Not found' }, 404) });
    expect((await downloadLichess({ ...options, token: null })).problem).toBe('signed-out');
    expect(asked[0]!.headers.has('Authorization')).toBe(false);
    expect((await downloadLichess({ ...options, token: 't' })).problem).toBe('unknown-player');
    expect((await downloadLichess({ ...setup({ 'lichess.org': () => new Response('<html>') }).options, token: 't' })).problem).toBe('unusable');
  });

  it('stops when it is cancelled', async () => {
    const controller = new AbortController();
    const { options } = setup({}, { signal: controller.signal });
    controller.abort();
    await expect(downloadChessCom(options)).rejects.toThrow();
    await expect(downloadLichess({ ...options, token: null })).rejects.toThrow();
  });
});
