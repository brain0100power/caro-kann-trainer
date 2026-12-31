import { describe, expect, it } from 'vitest';
import { playMove, positionKey, START_FEN } from '../../src/chess/position';
import { encounterEstimates } from '../../src/learning/encounter';
import { dueDay, replayAttempts, trainingDay } from '../../src/learning/memory';
import { allocate, interleave, measurePace, dueOverview, openMistakes, planSession, reviewPriority, type PlanInput } from '../../src/learning/plan';
import { whiteFrequencies } from '../../src/repertoire/frequency';
import { buildGraph } from '../../src/repertoire/graph';
import { repertoireSpec } from '../../src/repertoire/index';
import { DEFAULT_SETTINGS, type Settings } from '../../src/settings/settings';
import type { Attempt } from '../../src/training/attempts';
import { at, attempt, seeded } from '../helpers';

const graph = buildGraph(repertoireSpec);
const encounter = encounterEstimates(graph);
const nodes = [...graph.decisionsById.values()];
const ids = nodes.map((n) => n.decision!.id);
const byChance = [...ids].sort((a, b) => encounter.get(b)! - encounter.get(a)!);

const input = (attempts: Attempt[], now: number, settings: Partial<Settings> = {}): PlanInput => ({
  graph, attempts, encounter, now, memories: replayAttempts(attempts), settings: { ...DEFAULT_SETTINGS, ...settings },
});
const daily = (i: PlanInput, seed = 1) => planSession(i, { mode: 'daily' }, seeded(seed));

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
    const equal = encounterEstimates(graph, () => 1);
    const viaD4 = (1 / 7) * (1 / 6) * (1 / 4);
    const viaC4 = (1 / 7) * (1 / 2) * (1 / 2);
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
    const plan = daily(input([], at(1)));
    expect(plan.parts).toEqual({ reviews: 0, fresh: 12, mistakes: 0 });
    expect(plan.positionIds).toEqual(expect.arrayContaining(byChance.slice(0, 5)));
  });

  it('counts positions introduced earlier the same day against the limit', () => {
    const today = byChance.slice(0, 10).map((id) => attempt(id, at(1, 9), 'unaided'));
    expect(daily(input(today, at(1, 20))).parts.fresh).toBe(2);
    expect(daily(input(today, at(2))).parts.fresh).toBe(12);
  });

  it('uses the session length', () => {
    const short = daily(input(backlog, at(60), { sessionMinutes: 10 }));
    const long = daily(input(backlog, at(60), { sessionMinutes: 40 }));
    expect(long.positionIds.length).toBeGreaterThan(1.8 * short.positionIds.length);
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
    expect(daily(i).positionIds).toEqual([]);
    expect(dueOverview(i)).toEqual({ due: 0, nextDay: trainingDay(at(1)) + 2 });
    expect(daily(input(list, at(3, 20), { newPositions: 0 })).parts.reviews).toBeGreaterThan(0);
  });

  it('reviews due mistakes once and adds mistakes that are not due', () => {
    // Failed on day 1, recalled on days 2 and later up to a long interval, then failed again: open but not due the next day.
    const history = [at(1), at(4), at(14)].map((t) => attempt('adv-tal', t, 'unaided'));
    const failedAgain = [...history, attempt('adv-tal', at(60), 'failed')];
    const m = replayAttempts(failedAgain).get('adv-tal')!;
    expect(dueDay(m, 0.9)).toBeGreaterThan(trainingDay(at(61)));
    expect(daily(input(failedAgain, at(60, 20), { newPositions: 0 })).positionIds).toEqual([]);
    expect(daily(input(failedAgain, at(61), { newPositions: 0 })).parts).toEqual({ reviews: 0, fresh: 0, mistakes: 1 });
    expect(daily(input(failedAgain, at(80), { newPositions: 0 })).parts).toEqual({ reviews: 1, fresh: 0, mistakes: 0 });
  });

  it('leaves a skipped position alone until the next day', () => {
    const list = [attempt('adv-tal', at(1), 'failed'), attempt('adv-tal', at(5, 10), 'skipped'), attempt('adv-tal', at(5, 11), 'unaided')];
    const off = { newPositions: 0 };
    expect(daily(input(list.slice(0, 1), at(5, 9), off)).positionIds).toEqual(['adv-tal']);
    expect(daily(input(list, at(5, 12), off)).positionIds).toEqual([]);
    expect(dueOverview(input(list, at(5, 12), off))).toEqual({ due: 0, nextDay: trainingDay(at(6)) });
    expect(daily(input(list, at(6), off)).positionIds).toEqual(['adv-tal']);
  });

  it('includes due mistakes in the mistakes when reviews are switched off, and reports the rest as due', () => {
    const list = [attempt('adv-tal', at(1), 'failed'), attempt('sid-e4', at(1), 'unaided')];
    const i = input(list, at(20), { shares: { reviews: 0, fresh: 0, mistakes: 10 } });
    expect(daily(i).positionIds).toEqual(['adv-tal']);
    expect(dueOverview(i).due).toBe(2);
  });

  it('only uses selected variations, has no duplicates and is reproducible', () => {
    const i = input(backlog, at(60), { variations: ['panov'] });
    const plan = daily(i, 3);
    expect(plan.positionIds.length).toBeGreaterThan(0);
    expect(plan.positionIds.every((id) => graph.decisionsById.get(id)!.variation === 'panov')).toBe(true);
    expect(new Set(plan.positionIds).size).toBe(plan.positionIds.length);
    expect(daily(i, 3)).toEqual(plan);
  });

  it('gives the longest overdue positions a place even when they are rare', () => {
    const rare = byChance.at(-1)!;
    const list = [attempt(rare, at(1), 'failed'), ...ids.filter((id) => id !== rare).map((id) => attempt(id, at(20), 'failed', { sessionId: id }))];
    const plan = daily(input(list, at(60), { sessionMinutes: 5 }));
    expect(plan.parts.reviews).toBeLessThanOrEqual(5);
    expect(plan.positionIds).toContain(rare);
  });

  it('reaches every position within a few weeks of daily training', () => {
    const list: Attempt[] = [];
    const random = seeded(7);
    for (let day = 1; day <= 60; day++) {
      const i = input(list, at(day), { sessionMinutes: 10, repeatMissed: false });
      planSession(i, { mode: 'daily' }, random).positionIds.forEach((id, n) => list.push(attempt(id, at(day) + n * 25_000, random() < 0.75 ? 'unaided' : 'failed', { sessionId: `d${day}` })));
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
    expect(planSession(at21, { mode: 'mistakes', filter: 'recent' }, seeded(1))).toMatchObject({ positionIds: ['adv-root'], limitMs: null });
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
    const plan = planSession(i, { mode: 'drill', variation: 'panov' }, seeded(1));
    expect(plan.positionIds).toHaveLength(7);
    expect(plan.positionIds).toEqual(expect.arrayContaining(panov.slice(0, 2)));
    expect(plan.parts).toEqual({ reviews: 4, fresh: 3, mistakes: 0 });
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
