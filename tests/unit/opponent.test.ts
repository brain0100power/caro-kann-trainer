import { describe, expect, it, vi } from 'vitest';
import { playMove, positionKey, START_FEN } from '../../src/chess/position';
import { encounterChances } from '../../src/learning/encounter';
import { MIN_GAMES, drawWeights, moveShares, type Style } from '../../src/opponent/frequencies';
import { downloadStatistics, explorerUrl, finishLogin, parseExplorer, revokeToken, startLogin, type DownloadOptions } from '../../src/opponent/lichess';
import { playedLine, prepareGames, type GameRules, type Opponent } from '../../src/opponent/simulation';
import { describeFilters, filterKey, typicalRating, whiteNodes, type Filters, type Statistics } from '../../src/opponent/statistics';
import { buildGraph } from '../../src/repertoire/graph';
import { repertoireSpec } from '../../src/repertoire/index';
import { seeded } from '../helpers';

const graph = buildGraph(repertoireSpec);
const nodeAfter = (line: string) => graph.nodes.get(positionKey(line.split(' ').reduce((f, san) => playMove(f, san)!.fen, START_FEN)))!;
const second = nodeAfter('e4 c6');
const filters: Filters = { database: 'lichess', ratingFrom: 1400, ratingTo: 1600, speeds: ['rapid', 'blitz'] };
const statistics = (moves: Record<string, number>, total = Object.values(moves).reduce((a, b) => a + b, 0)): Statistics => ({
  key: filterKey(filters), positions: { [second.key]: { total, moves, fetchedAt: 0 } },
});

describe('typical rating', () => {
  it('lies in the middle of the chosen groups', () => {
    const f = (ratingFrom: Filters['ratingFrom'], ratingTo: Filters['ratingTo']) => typicalRating({ ...filters, ratingFrom, ratingTo });
    expect(f(1400, 1600)).toBe(1600);
    expect(f(1000, 1000)).toBe(1100);
    expect(f(0, 0)).toBeLessThan(1000);
    expect(f(2500, 2500)).toBeGreaterThan(2400);
    expect(typicalRating({ ...filters, database: 'masters' })).toBeGreaterThan(2200);
  });
});

describe('move shares', () => {
  it('come from the games, including moves outside the repertoire in the total', () => {
    const { source, moves } = moveShares(second, statistics({ d4: 600, Nf3: 200, h4: 200 }));
    expect(source).toBe('games');
    expect(Object.fromEntries(moves.map((m) => [m.edge.san, m.share]))).toEqual({ ...Object.fromEntries(second.edges.map((e) => [e.san, 0])), d4: 0.6, Nf3: 0.2 });
  });

  it.each([['no data', null], ['too few games', statistics({ h4: MIN_GAMES - 1 })]])('are estimated with %s', (_, data) => {
    const { source, moves } = moveShares(second, data);
    expect(source).toBe('estimate');
    expect(moves.reduce((sum, m) => sum + m.share, 0)).toBeCloseTo(1);
    expect(moves.find((m) => m.edge.san === 'd4')!.share).toBeGreaterThan(0.5);
  });
});

const root = graph.nodes.get(graph.rootKey)!;
const free: GameRules = { allowed: () => true, goal: () => true };
const simulateGame = (g: typeof graph, start: typeof root, opponent: Opponent, random: () => number, rules: GameRules) => prepareGames(g, start, opponent, rules)?.(random) ?? null;

describe('drawing a move', () => {
  const data = statistics({ d4: 800, Nf3: 200 });
  const count = (style: Style, stats: Statistics | null = data, n = 4000) => {
    const random = seeded(3);
    const draw = prepareGames(graph, root, { statistics: stats, style }, free)!;
    const result: Record<string, number> = {};
    for (let i = 0; i < n; i++) {
      const san = draw(random)[1]!.line[2]!;
      result[san] = (result[san] ?? 0) + 1 / n;
    }
    return result;
  };

  it('follows the frequencies and never plays a move without games', () => {
    const r = count('realistic');
    expect(r.d4).toBeCloseTo(0.8, 1);
    expect(Object.keys(r).sort()).toEqual(['Nf3', 'd4']);
  });

  it('changes with the style', () => {
    expect(count('main').d4).toBeCloseTo(0.94, 1);
    expect(count('varied').d4).toBeCloseTo(0.67, 1);
    const even = count('even');
    expect(Object.keys(even)).toHaveLength(second.edges.length);
    for (const share of Object.values(even)) expect(share).toBeCloseTo(1 / second.edges.length, 1);
  });

  it('is reproducible and survives the edges of the random range', () => {
    expect(count('realistic')).toEqual(count('realistic'));
    for (const [value, san] of [[0, 'd4'], [1, 'Nf3']] as const) {
      expect(simulateGame(graph, root, { statistics: data, style: 'realistic' }, () => value, free)![1]!.line[2]).toBe(san);
    }
  });

  it('gives moves without games no weight', () => {
    expect(drawWeights(second, data, 'main').filter((w) => w.weight > 0).map((w) => w.edge.san)).toEqual(['d4', 'Nf3']);
  });
});

describe('simulated game', () => {
  it('consists of legal moves and ends with the repertoire', () => {
    const random = seeded(1);
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const game = simulateGame(graph, root, { statistics: null, style: 'varied' }, random, free)!;
      const last = game.at(-1)!;
      seen.add(last.key);
      const reply = graph.nodes.get(last.edges[0]!.to)!;
      expect(reply.edges).toEqual([]);
      for (const node of game) {
        expect(node.decision).toBeDefined();
        expect(playMove(node.fen, node.decision!.play)).not.toBeNull();
      }
    }
    expect(seen.size).toBeGreaterThan(20);
  });

  it('ends when no game continued with a covered move', () => {
    const game = simulateGame(graph, root, { statistics: statistics({ h4: 5000 }), style: 'realistic' }, seeded(1), free)!;
    expect(game.map((n) => n.decision!.id)).toEqual(['sid-e4']);
  });
});

describe('games with a goal', () => {
  const opponent = { statistics: null, style: 'realistic' as const };
  const play = (rules: Partial<GameRules>, random = seeded(1), stats: Statistics | null = null) => simulateGame(graph, root, { ...opponent, statistics: stats }, random, { ...free, ...rules });

  it('always reach it, with the same proportions as drawing freely and discarding the rest', () => {
    const goal = (n: { variation: string }) => n.variation === 'fantasy' || n.variation === 'panov';
    const count = (rules: Partial<GameRules>, random: () => number) => {
      const draw = prepareGames(graph, root, opponent, { ...free, ...rules })!;
      let fantasy = 0;
      let all = 0;
      while (all < 6000) {
        const last = draw(random).at(-1)!;
        if (!goal(last)) continue;
        all++;
        if (last.variation === 'fantasy') fantasy++;
      }
      return fantasy / all;
    };
    const [a, b] = [seeded(1), seeded(2)];
    for (let i = 0; i < 50; i++) expect(goal(play({ goal }, a)!.at(-1)!)).toBe(true);
    expect(Math.abs(count({ goal }, a) - count({}, b))).toBeLessThan(0.03);
  });

  it('do not exist when White never plays the moves that lead there', () => {
    expect(play({ goal: (n) => n.variation === 'two-knights' }, seeded(1), statistics({ d4: 5000 }))).toBeNull();
    expect(play({ goal: (n) => n.variation === 'panov' }, seeded(1), statistics({ d4: 5000 }))).not.toBeNull();
  });

  it('stop before a decision that is not allowed', () => {
    expect(play({ allowed: (n) => n.line.length < 5 })!.length).toBe(2);
    expect(play({ allowed: () => false })).toBeNull();
  });
});

it('shows the moves in the order in which they were played', () => {
  const panov = nodeAfter('e4 c6 d4 d5 exd5 cxd5 c4').decision!.id;
  expect(playedLine(graph, [panov]).join(' ')).toBe('e4 c6 d4 d5 exd5 cxd5 c4');
  const viaC4 = ['e4', 'e4 c6 c4', 'e4 c6 c4 d5 exd5', 'e4 c6 c4 d5 exd5 cxd5 d4'].map((l) => nodeAfter(l).decision!.id);
  expect(viaC4.at(-1)).toBe(panov);
  expect(playedLine(graph, viaC4).join(' ')).toBe('e4 c6 c4 d5 exd5 cxd5 d4');
});

describe('chance of meeting a position', () => {
  it('uses conditional shares from games along the line', () => {
    const chances = encounterChances(graph, statistics({ d4: 500, Nf3: 100, h4: 400 }));
    expect(chances.get('sid-e4')).toBe(1);
    expect(chances.get('sid-d4')).toBeCloseTo(0.5);
    expect(chances.get('sid-nf3')).toBeCloseTo(0.1);
    // Never played in these games, but still trainable.
    expect(chances.get('sid-bc4')).toBeGreaterThan(0);
    expect(chances.get('sid-bc4')).toBeLessThan(0.001);
  });
});

describe('filters', () => {
  it('decide what is requested', () => {
    const query = new URL(explorerUrl(second.fen, filters));
    expect(query.origin + query.pathname).toBe('https://explorer.lichess.org/lichess');
    expect(query.searchParams.get('fen')).toBe(second.fen);
    expect(query.searchParams.get('ratings')).toBe('1400,1600');
    expect(query.searchParams.get('speeds')).toBe('blitz,rapid');
    const open = new URL(explorerUrl(second.fen, { ...filters, ratingFrom: 2200, ratingTo: 2500, speeds: ['classical'] })).searchParams;
    expect([open.get('ratings'), open.get('speeds')]).toEqual(['2200,2500', 'classical']);
    const masters = new URL(explorerUrl(second.fen, { ...filters, database: 'masters' }));
    expect(masters.pathname).toBe('/masters');
    expect(masters.searchParams.has('ratings')).toBe(false);
  });

  it('separate the stored data, except where they do not apply', () => {
    expect(filterKey(filters)).toBe(filterKey({ ...filters, speeds: ['blitz', 'rapid'] }));
    expect(filterKey(filters)).not.toBe(filterKey({ ...filters, ratingTo: 1800 }));
    expect(filterKey({ ...filters, database: 'masters' })).toBe(filterKey({ ...filters, database: 'masters', ratingTo: 1800 }));
  });

  it.each([
    [filters, 'games of Lichess players rated 1400 to 1800 (blitz, rapid)'],
    [{ ...filters, ratingFrom: 0, ratingTo: 1000 }, 'games of Lichess players below 1200 (blitz, rapid)'],
    [{ ...filters, ratingTo: 2500 }, 'games of Lichess players rated 1400 or more (blitz, rapid)'],
    [{ ...filters, ratingFrom: 0, ratingTo: 2500 }, 'games of Lichess players of all ratings (blitz, rapid)'],
    [{ ...filters, database: 'masters' }, 'master games'],
  ] as [Filters, string][])('are described in words', (f, text) => expect(describeFilters(f)).toBe(text));
});

describe('explorer response', () => {
  it('counts games of every result', () => {
    const data = { white: 5, draws: 1, black: 4, moves: [{ san: 'd4', white: 3, draws: 1, black: 2 }], opening: null };
    expect(parseExplorer(data, 7)).toEqual({ total: 10, moves: { d4: 6 }, fetchedAt: 7 });
    expect(parseExplorer({ white: 0, draws: 0, black: 0, moves: [] }, 7)).toEqual({ total: 0, moves: {}, fetchedAt: 7 });
  });
  it.each([null, 'x', {}, { white: 1, draws: 1, black: 1 }, { white: -1, draws: 0, black: 0, moves: [] }, { white: 1, draws: 0, black: 0, moves: [{ san: 'd4' }] }, { white: 1, draws: 0, black: 0, moves: [null] }])('rejects %j', (data) => {
    expect(parseExplorer(data, 0)).toBeNull();
  });
});

describe('download', () => {
  const nodes = whiteNodes(graph).slice(0, 5);
  const ok = () => Response.json({ white: 100, draws: 0, black: 100, moves: [{ san: 'd4', white: 100, draws: 0, black: 100 }] });
  const run = async (request: () => Response | Promise<Response>, extra: Partial<DownloadOptions> = {}) => {
    const waits: number[] = [];
    const fetcher = vi.fn<typeof fetch>(async () => request());
    const result = await downloadStatistics({
      nodes, filters, token: 'secret', previous: null, refreshBefore: 1, request: fetcher, now: () => 1000,
      wait: async (ms) => void waits.push(ms), signal: new AbortController().signal, onProgress: () => {}, ...extra,
    });
    return { ...result, fetcher, waits, stored: Object.keys(result.statistics.positions).length };
  };
  /** Answers with the given statuses first, then normally. */
  const after = (...statuses: number[]) => () => {
    const status = statuses.shift();
    if (status === 0) throw new TypeError('Failed to fetch');
    return status ? new Response(null, { status }) : ok();
  };

  it('leaves out the first move and covers every position in which White chooses', () => {
    expect(whiteNodes(graph).every((n) => n.line.length > 0 && n.line.length % 2 === 0)).toBe(true);
  });

  it('asks once per position, one after another, with the token only in the header', async () => {
    let open = 0;
    const r = await run(async () => {
      expect(++open).toBe(1);
      await Promise.resolve();
      open--;
      return ok();
    });
    expect(r).toMatchObject({ stopped: null, stored: 5 });
    expect(r.fetcher).toHaveBeenCalledTimes(5);
    for (const [url, init] of r.fetcher.mock.calls) {
      expect(url as string).not.toContain('secret');
      expect(new Headers(init!.headers).get('Authorization')).toBe('Bearer secret');
    }
  });

  it('waits a full minute after a 429, then goes on', async () => {
    const r = await run(after(429));
    expect(r).toMatchObject({ stopped: null, stored: 5 });
    expect(r.waits.filter((ms) => ms >= 60_000)).toHaveLength(1);
  });

  it.each([
    ['rate-limit', [429, 429, 429], 3],
    ['network', [0, 500, 0], 3],
    ['signed-out', [401], 1],
    ['unusable', [400, 400, 400], 3],
  ] as const)('stops with "%s" instead of trying forever', async (stopped, statuses, calls) => {
    const r = await run(after(...statuses));
    expect(r).toMatchObject({ stopped, stored: 0 });
    expect(r.fetcher).toHaveBeenCalledTimes(calls);
  });

  it('needs no token for master games', async () => {
    const r = await run(ok, { token: null, filters: { ...filters, database: 'masters' } });
    expect(r.stored).toBe(5);
    expect(new Headers(r.fetcher.mock.calls[0]![1]!.headers).has('Authorization')).toBe(false);
  });

  it('remembers what an unfinished update still has to replace', async () => {
    const full = (await run(ok)).statistics;
    expect(full).not.toHaveProperty('refreshBefore');
    let n = 0;
    const partial = await run(() => (++n <= 2 ? ok() : new Response(null, { status: 401 })), { previous: full, refreshBefore: 1500, now: () => 2000 });
    expect(partial).toMatchObject({ stored: 5, statistics: { refreshBefore: 1500 } });
    const rest = await run(ok, { previous: partial.statistics, refreshBefore: partial.statistics.refreshBefore, now: () => 2000 });
    expect(rest.fetcher).toHaveBeenCalledTimes(3);
    expect(rest.statistics).not.toHaveProperty('refreshBefore');
  });

  it('offers the data for saving along the way', async () => {
    const sizes: number[] = [];
    await run(ok, { onProgress: (_, __, s) => sizes.push(Object.keys(s.positions).length) });
    expect(sizes).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('keeps what it has and continues there', async () => {
    let n = 0;
    const partial = await run(() => (++n <= 3 ? ok() : new Response(null, { status: 401 })));
    expect(partial).toMatchObject({ stopped: 'signed-out', stored: 3 });
    const rest = await run(ok, { previous: partial.statistics });
    expect(rest.stored).toBe(5);
    expect(rest.fetcher).toHaveBeenCalledTimes(2);
  });

  it('refreshes old positions', async () => {
    const full = (await run(ok)).statistics;
    expect((await run(ok, { previous: full, refreshBefore: 1000 })).fetcher).not.toHaveBeenCalled();
    expect((await run(ok, { previous: full, refreshBefore: 1001 })).fetcher).toHaveBeenCalledTimes(5);
  });

  it('can be cancelled', async () => {
    const controller = new AbortController();
    const r = await run(() => {
      controller.abort();
      throw new DOMException('aborted', 'AbortError');
    }, { signal: controller.signal });
    expect(r).toMatchObject({ stopped: 'cancelled', stored: 0 });
    expect(r.fetcher).toHaveBeenCalledTimes(1);
  });
});

describe('sign-in', () => {
  const redirect = 'http://localhost/app/';
  const pending = { verifier: 'v', state: 's' };
  const finish = (query: string, response: () => Response, secrets: typeof pending | null = pending) => {
    const request = vi.fn<typeof fetch>(async () => response());
    return finishLogin(new URLSearchParams(query), secrets, redirect, 1000, request).then((result) => ({ result, request }));
  };
  const token = () => Response.json({ token_type: 'Bearer', access_token: 't', expires_in: 60 });

  it('asks for no permissions and sends only the hash of the secret', async () => {
    const { url, pending: p } = await startLogin(redirect);
    const query = new URL(url).searchParams;
    expect(query.has('scope')).toBe(false);
    expect(query.get('redirect_uri')).toBe(redirect);
    expect(query.get('state')).toBe(p.state);
    expect(url).not.toContain(p.verifier);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(p.verifier));
    expect(query.get('code_challenge')).toBe(Buffer.from(digest).toString('base64url'));
    expect((await startLogin(redirect)).pending.verifier).not.toBe(p.verifier);
  });

  it('exchanges the code for a token', async () => {
    const { result, request } = await finish('code=c&state=s', token);
    expect(result).toEqual({ kind: 'success', account: { token: 't', expiresAt: 61_000 } });
    const body = request.mock.calls[0]![1]!.body as URLSearchParams;
    expect(Object.fromEntries(body)).toMatchObject({ code: 'c', code_verifier: 'v', redirect_uri: redirect, grant_type: 'authorization_code' });
  });

  it.each([['another state', 'code=c&state=x', pending], ['no sign-in under way', 'code=c&state=s', null]])('refuses an answer with %s without asking Lichess', async (_, query, secrets) => {
    const { result, request } = await finish(query, token, secrets);
    expect(result.kind).toBe('failed');
    expect(request).not.toHaveBeenCalled();
  });

  it('reports refusal and failures', async () => {
    expect((await finish('error=access_denied&state=s', token)).result.kind).toBe('denied');
    expect((await finish('error=server_error&state=s', token)).result.kind).toBe('failed');
    expect((await finish('code=c&state=s', () => new Response('{}', { status: 400 }))).result.kind).toBe('failed');
    expect((await finish('code=c&state=s', () => { throw new TypeError(); })).result.kind).toBe('failed');
    expect((await finish('', token)).result.kind).toBe('none');
  });

  it('cancels the token when signing out', async () => {
    const request = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    expect(await revokeToken('t', request)).toBe(true);
    expect(request.mock.calls[0]![1]!.method).toBe('DELETE');
    expect(await revokeToken('t', async () => { throw new TypeError(); })).toBe(false);
  });
});
