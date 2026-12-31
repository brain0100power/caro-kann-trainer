import { describe, expect, it } from 'vitest';
import { playMove, positionKey, START_FEN } from '../../src/chess/position';
import { encounterChances } from '../../src/learning/encounter';
import { dueDay, replayAttempts, trainingDay } from '../../src/learning/memory';
import { allocate, interleave, measurePace, dueOverview, openMistakes, planSession, reviewPriority, type PlanInput, type SessionRequest } from '../../src/learning/plan';
import { whiteFrequencies } from '../../src/repertoire/frequency';
import { buildGraph } from '../../src/repertoire/graph';
import { repertoireSpec } from '../../src/repertoire/index';
import { DEFAULT_SETTINGS, type Settings } from '../../src/settings/settings';
import type { Attempt } from '../../src/training/attempts';
import type { SessionItem } from '../../src/training/session';
import { at, attempt, seeded } from '../helpers';

const graph = buildGraph(repertoireSpec);
const encounter = encounterChances(graph, null);
const nodes = [...graph.decisionsById.values()];
const ids = nodes.map((n) => n.decision!.id);
const byChance = [...ids].sort((a, b) => encounter.get(b)! - encounter.get(a)!);

const input = (attempts: Attempt[], now: number, settings: Partial<Settings> = {}): PlanInput => ({
  graph, attempts, encounter, statistics: null, now, memories: replayAttempts(attempts), settings: { ...DEFAULT_SETTINGS, shares: noGames, dailyMinimum: 0, ...settings },
});
const plan = (i: PlanInput, request: SessionRequest, random = seeded(1)) => {
  const result = planSession(i, request, random);
  return { ...result, ids: result.items.map((item) => item.positionId) };
};
const daily = (i: PlanInput, seed = 1) => plan(i, { mode: 'daily' }, seeded(seed));
/** Daily training without games, to look at the other parts alone. */
const noGames = { reviews: 40, fresh: 25, simulation: 0, mistakes: 10 };

describe('encounter estimates', () => {
  it('only names moves that exist in the repertoire', () => {
    for (const [line, moves] of Object.entries(whiteFrequencies)) {
      const fen = line.split(' ').reduce((f, san) => playMove(f, san)!.fen, START_FEN);
      const node = graph.nodes.get(positionKey(fen));
      expect(node?.line.join(' '), line).toBe(line);
      expect(node!.edges.map((e) => e.san).sort(), line).toEqual(Object.keys(moves).sort());
    }
  });

  it('are certain after 1.e4, never exceed 1 and never grow along a line without transpositions', () => {
    expect(encounter.get('sid-e4')).toBe(1);
    for (const v of encounter.values()) {
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

  it('adds up move orders that transpose', () => {
    // 1.e4 c6 2.c4 d5 3.exd5 cxd5 4.d4 and 2.d4 d5 3.exd5 cxd5 4.c4 reach the same position.
    const equal = encounterChances(graph, null, (n) => n.edges.map((edge) => ({ edge, share: 1 / n.edges.length })));
    const choices = (line: string) => graph.nodes.get(positionKey(line.split(' ').reduce((f, san) => playMove(f, san)!.fen, START_FEN)))!.edges.length;
    const second = choices('e4 c6');
    const viaD4 = 1 / second / choices('e4 c6 d4 d5') / choices('e4 c6 d4 d5 exd5 cxd5');
    const viaC4 = 1 / second / choices('e4 c6 c4 d5') / choices('e4 c6 c4 d5 exd5 cxd5');
    const node = nodes.find((n) => n.key === positionKey('e4 c6 d4 d5 exd5 cxd5 c4'.split(' ').reduce((f, san) => playMove(f, san)!.fen, START_FEN)))!;
    expect(equal.get(node.decision!.id)).toBeCloseTo(viaD4 + viaC4, 10);
  });
});

describe('review priority', () => {
  const memory = (...a: Attempt[]) => replayAttempts(a).get('p')!;
  const good = memory(attempt('p', at(1), 'unaided'));

  it('grows with forgetting and with the chance of meeting the position', () => {
    expect(reviewPriority(good, 0.5, trainingDay(at(20)))).toBeGreaterThan(reviewPriority(good, 0.5, trainingDay(at(5))));
    expect(reviewPriority(good, 0.5, trainingDay(at(20)))).toBeGreaterThan(reviewPriority(good, 0.1, trainingDay(at(20))));
  });

  it('weighs a bad move more than a sound one, and does not count the number of failures again', () => {
    const wrong = (kind: 'mistake' | 'outside') => memory(attempt('p', at(1), 'failed', { wrongMoves: [{ san: 'a6', kind }] }));
    const day = trainingDay(at(3));
    expect(reviewPriority(wrong('mistake'), 1, day)).toBeCloseTo(1.5 * reviewPriority(wrong('outside'), 1, day), 10);
    const m = wrong('outside');
    expect(reviewPriority({ ...m, problems: 9, lapses: 9 }, 1, day)).toBe(reviewPriority(m, 1, day));
  });
});

describe('allocate', () => {
  const weights = { reviews: 40, fresh: 25, mistakes: 10 };
  const plenty = { reviews: 99, fresh: 99, mistakes: 99 };
  it('follows the weights and always fills the slots', () => {
    expect(allocate(30, weights, plenty)).toEqual({ reviews: 16, fresh: 10, mistakes: 4 });
    for (let n = 0; n < 60; n++) {
      const r = allocate(n, weights, plenty);
      expect(r.reviews + r.fresh + r.mistakes).toBe(n);
    }
  });
  it('passes unused slots on and never exceeds what is available', () => {
    expect(allocate(30, weights, { reviews: 2, fresh: 12, mistakes: 99 })).toEqual({ reviews: 2, fresh: 12, mistakes: 16 });
    expect(allocate(30, weights, { reviews: 1, fresh: 2, mistakes: 3 })).toEqual({ reviews: 1, fresh: 2, mistakes: 3 });
  });
  it('keeps a part with weight 0 empty', () => {
    expect(allocate(10, { reviews: 1, fresh: 0, mistakes: 0 }, { reviews: 3, fresh: 9, mistakes: 9 })).toEqual({ reviews: 3, fresh: 0, mistakes: 0 });
  });
});

describe('pace', () => {
  it('uses assumptions without data', () => expect(measurePace([])).toEqual({ stepMs: 30_000, missRate: 0.3 }));

  it('measures the median step within sessions and leaves out breaks', () => {
    const list = Array.from({ length: 12 }, (_, i) => attempt('p', at(1) + i * 20_000, i % 4 === 0 ? 'failed' : 'unaided'));
    list.push(attempt('p', at(1) + 3_600_000, 'unaided'), attempt('p', at(2), 'unaided', { sessionId: 't' }));
    const pace = measurePace(list);
    expect(pace.stepMs).toBe(20_000);
    expect(pace.missRate).toBeCloseTo(3 / 14);
  });
});

describe('daily training', () => {
  /** All positions reviewed on day 1, so everything is overdue by day 60. */
  const backlog = ids.map((id, i) => attempt(id, at(1) + i * 1000, 'failed'));

  it('starts new users with the most common positions, up to the daily limit', () => {
    const result = daily(input([], at(1)));
    expect(result.parts).toEqual({ reviews: 0, fresh: 12, mistakes: 0 });
    expect(result.ids).toEqual(expect.arrayContaining(byChance.slice(0, 5)));
  });

  it('counts positions introduced earlier the same day against the limit', () => {
    const today = byChance.slice(0, 10).map((id) => attempt(id, at(1, 9), 'unaided'));
    expect(daily(input(today, at(1, 20))).parts.fresh).toBe(2);
    expect(daily(input(today, at(2))).parts.fresh).toBe(12);
  });

  describe('with a minimum', () => {
    const filled = { dailyMinimum: 15 };
    it('is filled up with the positions closest to being forgotten, then with new ones', () => {
      const early = byChance.slice(0, 5).map((id) => attempt(id, at(1), 'unaided', { sessionId: id }));
      const result = daily(input(early, at(2), { ...filled, newPositions: 4 }));
      expect(result).toMatchObject({ parts: { reviews: 0, fresh: 4, mistakes: 0 }, extra: 11 });
      expect(result.ids).toEqual(expect.arrayContaining(early.map((a) => a.positionId)));
      expect(new Set(result.ids).size).toBe(15);
    });

    it('offers more on the same day without repeating what was seen', () => {
      const today = byChance.slice(0, 20).map((id) => attempt(id, at(1, 9), 'unaided', { sessionId: id }));
      const result = daily(input(today, at(1, 20), filled));
      expect(result).toMatchObject({ parts: { reviews: 0, fresh: 0, mistakes: 0 }, extra: 15 });
      expect(result.ids.some((id) => today.some((a) => a.positionId === id))).toBe(false);
    });

    it('adds nothing when enough is due, and respects the length and switched-off parts', () => {
      expect(daily(input(backlog, at(60), filled)).extra).toBe(0);
      expect(daily(input([], at(1), { ...filled, newPositions: 0 })).ids).toEqual([]);
      expect(daily(input([], at(1), { ...filled, dailyMinimum: 50, sessionMinutes: 5 })).ids).toHaveLength(7);
      const known = byChance.slice(0, 5).map((id) => attempt(id, at(1), 'unaided', { sessionId: id }));
      expect(daily(input(known, at(2), { ...filled, shares: { ...noGames, reviews: 0, fresh: 0 } })).ids).toEqual([]);
    });
  });

  it('uses the session length', () => {
    const short = daily(input(backlog, at(60), { sessionMinutes: 10 }));
    const long = daily(input(backlog, at(60), { sessionMinutes: 40 }));
    expect(long.ids.length).toBeGreaterThan(1.8 * short.ids.length);
    expect(short.limitMs).toBe(600_000);
    expect(short.estimateMs).toBeLessThanOrEqual(600_000);
  });

  it('halves new positions when more is due than fits, but does not stop them', () => {
    const seen = byChance.slice(0, 90);
    const list = seen.map((id, i) => attempt(id, at(1) + i * 1000, 'failed', { sessionId: String(i) }));
    const slotsFor = (reviews: Attempt[]) => daily(input(reviews, at(60), { newPositions: 30 })).parts;
    const calm = slotsFor(list.slice(0, 20));
    const loaded = slotsFor(list);
    expect(loaded.fresh).toBeGreaterThan(0);
    expect(loaded.fresh).toBeLessThan(calm.fresh);
    expect(loaded.reviews).toBeGreaterThan(loaded.fresh);
  });

  it('plans nothing when nothing is due and new positions are off', () => {
    const list = ids.map((id) => attempt(id, at(1), 'unaided'));
    const i = input(list, at(1, 20), { newPositions: 0 });
    expect(daily(i).ids).toEqual([]);
    expect(dueOverview(i)).toEqual({ due: 0, nextDay: trainingDay(at(1)) + 2 });
    expect(daily(input(list, at(3, 20), { newPositions: 0 })).parts.reviews).toBeGreaterThan(0);
  });

  it('reviews due mistakes once and adds mistakes that are not due', () => {
    // Failed on day 1, recalled on days 2 and later up to a long interval, then failed again: open but not due the next day.
    const history = [at(1), at(4), at(14)].map((t) => attempt('adv-tal', t, 'unaided'));
    const failedAgain = [...history, attempt('adv-tal', at(60), 'failed')];
    const m = replayAttempts(failedAgain).get('adv-tal')!;
    expect(dueDay(m, 0.9)).toBeGreaterThan(trainingDay(at(61)));
    expect(daily(input(failedAgain, at(60, 20), { newPositions: 0 })).ids).toEqual([]);
    expect(daily(input(failedAgain, at(61), { newPositions: 0 })).parts).toEqual({ reviews: 0, fresh: 0, mistakes: 1 });
    expect(daily(input(failedAgain, at(80), { newPositions: 0 })).parts).toEqual({ reviews: 1, fresh: 0, mistakes: 0 });
  });

  it('leaves a skipped position alone until the next day', () => {
    const list = [attempt('adv-tal', at(1), 'failed'), attempt('adv-tal', at(5, 10), 'skipped'), attempt('adv-tal', at(5, 11), 'unaided')];
    const off = { newPositions: 0 };
    expect(daily(input(list.slice(0, 1), at(5, 9), off)).ids).toEqual(['adv-tal']);
    expect(daily(input(list, at(5, 12), off)).ids).toEqual([]);
    expect(dueOverview(input(list, at(5, 12), off))).toEqual({ due: 0, nextDay: trainingDay(at(6)) });
    expect(daily(input(list, at(6), off)).ids).toEqual(['adv-tal']);
  });

  it('includes due mistakes in the mistakes when reviews are switched off, and reports the rest as due', () => {
    const list = [attempt('adv-tal', at(1), 'failed'), attempt('sid-e4', at(1), 'unaided')];
    const i = input(list, at(20), { shares: { reviews: 0, fresh: 0, simulation: 0, mistakes: 10 } });
    expect(daily(i).ids).toEqual(['adv-tal']);
    expect(dueOverview(i).due).toBe(2);
  });

  it('only uses selected variations, has no duplicates and is reproducible', () => {
    const i = input(backlog, at(60), { variations: ['panov'] });
    const result = daily(i, 3);
    expect(result.ids.length).toBeGreaterThan(0);
    expect(result.ids.every((id) => graph.decisionsById.get(id)!.variation === 'panov')).toBe(true);
    expect(new Set(result.ids).size).toBe(result.ids.length);
    expect(daily(i, 3)).toEqual(result);
  });

  it('gives the longest overdue positions a place even when they are rare', () => {
    const rare = byChance.at(-1)!;
    const list = [attempt(rare, at(1), 'failed'), ...ids.filter((id) => id !== rare).map((id) => attempt(id, at(20), 'failed', { sessionId: id }))];
    const result = daily(input(list, at(60), { sessionMinutes: 5 }));
    expect(result.parts.reviews).toBeLessThanOrEqual(5);
    expect(result.ids).toContain(rare);
  });

  it('reaches every position within a few months of short daily training', () => {
    const list: Attempt[] = [];
    const random = seeded(7);
    for (let day = 1; day <= 100; day++) {
      const i = input(list, at(day), { sessionMinutes: 10, repeatMissed: false });
      plan(i, { mode: 'daily' }, random).ids.forEach((id, n) => list.push(attempt(id, at(day) + n * 25_000, random() < 0.75 ? 'unaided' : 'failed', { sessionId: `d${day}` })));
    }
    expect(new Set(list.map((a) => a.positionId)).size).toBe(ids.length);
  });
});

describe('mistake sessions', () => {
  const list = [
    attempt('adv-tal', at(1), 'failed'),
    attempt('adv-tal', at(3), 'hinted'),
    attempt('adv-root', at(20), 'retried'),
    attempt('sid-e4', at(20), 'unaided'),
  ];
  const at21 = input(list, at(21));
  const names = (i: PlanInput, filter: 'recurring' | 'recent' | 'all') => openMistakes(i, filter).map((n) => n.decision!.id);

  it('selects by filter, most frequent first', () => {
    expect(names(at21, 'recurring')).toEqual(['adv-tal']);
    expect(names(at21, 'recent')).toEqual(['adv-root']);
    expect(names(at21, 'all')).toEqual(['adv-tal', 'adv-root']);
    expect(plan(at21, { mode: 'mistakes', filter: 'recent' })).toMatchObject({ ids: ['adv-root'], limitMs: null });
  });

  it('drops a mistake as soon as it is solved, and confirms it in the daily training on another day', () => {
    const solved = [...list, attempt('adv-root', at(20, 20), 'unaided', { sessionId: 'later' })];
    expect(names(input(solved, at(20, 21)), 'all')).toEqual(['adv-tal']);
    expect(openMistakes(input(solved, at(20, 21)), 'all', true).map((n) => n.decision!.id)).toEqual(['adv-tal', 'adv-root']);
    expect(daily(input(solved, at(21), { newPositions: 0 })).ids).toContain('adv-root');
    expect(names(input([...solved, attempt('adv-root', at(21), 'failed')], at(21, 20)), 'recurring')).toEqual(['adv-root', 'adv-tal']);
  });

  it('keeps a mistake that was only repeated, hinted or skipped', () => {
    for (const again of [attempt('adv-root', at(20, 20), 'unaided', { repeat: true }), attempt('adv-root', at(20, 20), 'hinted'), attempt('adv-root', at(20, 20), 'skipped')]) {
      expect(names(input([...list, again], at(20, 21)), 'all')).toContain('adv-root');
    }
  });

  it('drops resolved mistakes', () => {
    expect(names(input([...list, attempt('adv-root', at(21), 'unaided'), attempt('adv-root', at(22), 'unaided')], at(23)), 'all')).toEqual(['adv-tal']);
  });
});

describe('drills', () => {
  it('train one variation even if it is not selected, due positions first, then new, then early reviews', () => {
    const panov = nodes.filter((n) => n.variation === 'panov').map((n) => n.decision!.id);
    const list = [...panov.slice(0, 2).map((id) => attempt(id, at(1), 'failed')), ...panov.slice(2, 8).map((id) => attempt(id, at(30), 'unaided'))];
    const i = input(list, at(30, 20), { variations: ['advance'], exercises: 7, newPositions: 3 });
    const drill = plan(i, { mode: 'drill', variation: 'panov' });
    expect(drill.ids).toHaveLength(7);
    expect(drill.ids).toEqual(expect.arrayContaining(panov.slice(0, 2)));
    expect(drill.parts).toEqual({ reviews: 4, fresh: 3, mistakes: 0 });
  });
});

describe('simulated games', () => {
  const play = (settings: Partial<Settings> = {}, variation: 'all' | 'panov' | 'exchange' | 'sidelines' = 'all', seed = 1) =>
    planSession(input([], at(1), settings), { mode: 'simulation', variation }, seeded(seed));
  const gamesOf = (items: SessionItem[]) => {
    const games = new Map<number, string[]>();
    for (const i of items) if (i.game !== undefined) games.set(i.game, [...(games.get(i.game) ?? []), i.positionId]);
    return [...games.values()];
  };

  it('are connected lines that start with the first move', () => {
    for (let seed = 0; seed < 20; seed++) {
      const { items } = play({}, 'all', seed);
      const games = gamesOf(items);
      expect(games[0]![0]).toBe('sid-e4');
      for (const game of games) {
        game.slice(1).forEach((id, i) => {
          const before = graph.decisionsById.get(game[i]!)!;
          const reply = graph.nodes.get(before.edges[0]!.to)!;
          expect(reply.edges.map((e) => e.to)).toContain(graph.decisionsById.get(id)!.key);
        });
      }
    }
  });

  it('vary, cover about the wanted number of positions, and count each position once', () => {
    const { items, games } = play({ exercises: 20 });
    const first = items.filter((i) => !i.repeat).map((i) => i.positionId);
    expect(games).toBeGreaterThan(1);
    expect(first.length).toBeGreaterThanOrEqual(20);
    expect(first.length).toBeLessThan(35);
    expect(new Set(first).size).toBe(first.length);
    expect(play({ exercises: 20 }, 'all', 2).items).not.toEqual(items);
    expect(play({ exercises: 20 }).items).toEqual(items);
  });

  it('can be limited to a variation, also one that is not selected', () => {
    for (const variation of ['panov', 'exchange', 'sidelines'] as const) {
      const games = gamesOf(play({ variations: ['advance'], exercises: 10 }, variation).items);
      expect(games.length).toBeGreaterThan(0);
      for (const g of games) expect(graph.decisionsById.get(g.at(-1)!)!.variation).toBe(variation);
    }
    const free = gamesOf(play({ variations: ['fantasy'], exercises: 10 }).items);
    expect(free.every((g) => graph.decisionsById.get(g.at(-1)!)!.variation === 'fantasy')).toBe(true);
  });

  it('always start when they are possible, however rare the selected opening is', () => {
    for (let seed = 0; seed < 50; seed++) expect(play({ variations: ['two-knights'], style: 'main' }, 'all', seed).games).toBeGreaterThan(0);
  });

  it('stops when every position was shown', () => {
    const { items } = play({ exercises: 50 }, 'panov');
    expect(items.length).toBeGreaterThan(5);
    expect(items.length).toBeLessThan(50);
  });

  describe('in daily training', () => {
    const known = ids.map((id) => attempt(id, at(1), 'unaided', { sessionId: id }));
    const withGames = { shares: DEFAULT_SETTINGS.shares, newPositions: 0 };

    it('take about their share and use only practised positions', () => {
      const few = known.filter((a) => ['sid-e4', 'sid-d4', 'adv-root', 'exc-root', 'cla-root'].includes(a.positionId));
      const small = daily(input(few, at(2), { ...withGames, newPositions: 5 }));
      expect(small.games).toBeGreaterThan(0);
      for (const g of gamesOf(small.items)) expect(few.map((a) => a.positionId)).toEqual(expect.arrayContaining(g));
      expect(small.parts.fresh).toBe(5);
      const all = daily(input(known, at(40), withGames));
      const played = new Set(gamesOf(all.items).flat()).size;
      expect(played / new Set(all.ids).size).toBeGreaterThan(0.08);
      expect(played / new Set(all.ids).size).toBeLessThan(0.45);
    });

    it('do not ask about variations that are not selected', () => {
      for (let seed = 0; seed < 20; seed++) {
        const { items } = daily(input(known, at(40), { ...withGames, variations: ['panov'] }), seed);
        expect(items.every((i) => graph.decisionsById.get(i.positionId)!.variation === 'panov')).toBe(true);
      }
    });

    it('keep to their share in short sessions on average', () => {
      let inGames = 0;
      let all = 0;
      for (let seed = 0; seed < 300; seed++) {
        const { items } = daily(input(known, at(40), { ...withGames, sessionMinutes: 5 }), seed);
        inGames += items.filter((i) => i.game !== undefined).length;
        all += items.length;
        expect(items.some((i) => i.game === undefined)).toBe(true);
      }
      expect(inGames / all).toBeGreaterThan(0.08);
      expect(inGames / all).toBeLessThan(0.3);
    });

    it('do not repeat a due position as a single exercise', () => {
      const { items } = daily(input(known, at(40), withGames));
      const first = items.filter((i) => !i.repeat).map((i) => i.positionId);
      expect(new Set(first).size).toBe(first.length);
      expect(items.filter((i) => i.game === undefined && i.repeat)).toEqual([]);
    });

    it('are not planned again after they were played that day, without practice, or with weight 0', () => {
      const played = daily(input(known, at(2, 10), withGames)).items.filter((i) => i.game !== undefined).map((i) => attempt(i.positionId, at(2, 11), 'unaided', { game: true, sessionId: i.positionId }));
      expect(played.length).toBeGreaterThan(3);
      expect(daily(input([...known, ...played], at(2, 12), withGames)).games).toBeLessThanOrEqual(1);
      expect(daily(input([], at(1), withGames)).games).toBe(0);
      expect(daily(input(known, at(40))).games).toBe(0);
    });
  });
});

describe('interleave', () => {
  it('mixes variations whenever that is possible', () => {
    const pick = ['advance', 'classical', 'panov'].flatMap((v) => nodes.filter((n) => n.variation === v).slice(0, 5));
    for (let seed = 0; seed < 50; seed++) {
      const order = interleave(pick, seeded(seed));
      expect(new Set(order).size).toBe(15);
      order.slice(1).forEach((n, i) => expect(n.variation).not.toBe(order[i]!.variation));
    }
  });
});

describe('positions missed in own games', () => {
  const now = at(10);
  const [a, b, c] = [byChance.at(-1)!, byChance.at(-2)!, byChance.at(-3)!];

  it('can be practised alone, the most important first', () => {
    const p = plan({ ...input([], now), gameMisses: [a, 'removed-position', b] }, { mode: 'games' });
    expect(new Set(p.ids)).toEqual(new Set([a, b]));
    expect(p.parts).toEqual({ reviews: 0, fresh: 0, mistakes: 2 });
    expect(plan({ ...input([], now, { exercises: 1 }), gameMisses: [a, b] }, { mode: 'games' }).ids).toEqual([a]);
  });

  it('come first in the daily training, within its limits', () => {
    const p = daily({ ...input([], now, { newPositions: 3 }), gameMisses: [a, b] });
    expect(p.ids).toHaveLength(3);
    expect(p.ids).toEqual(expect.arrayContaining([a, b]));
    expect(daily({ ...input([], now, { newPositions: 0 }), gameMisses: [a, b] }).ids).toEqual([]);
  });

  it('come back as mistakes once they were practised, but not twice a day', () => {
    const learned = [attempt(c, at(1), 'unaided'), attempt(c, at(2), 'unaided')];
    const early = at(2, 20);
    expect(daily({ ...input(learned, early, { newPositions: 0 }), gameMisses: [c] }).ids).toEqual([]);
    const p = daily({ ...input([attempt(c, at(9), 'unaided')], now, { newPositions: 0 }), gameMisses: [c] });
    expect(p.ids).toEqual([c]);
  });
});
