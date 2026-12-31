import { describe, expect, it } from 'vitest';
import type { Outcome } from '../../src/training/exercise';
import { pieceSound, rewardSound } from '../../src/components/sound';
import { bestCombo, countPoints, currentCombo, dayStreak, heatOf, isLucky, levelOf, pointsToday } from '../../src/training/rewards';
import type { Session } from '../../src/training/session';
import { at, attempt } from '../helpers';

const session = (...outcomes: (Outcome | 'repeat')[]) =>
  ({ results: outcomes.map((o) => (o === 'repeat' ? { item: { positionId: 'p', repeat: true }, outcome: 'failed' } : { item: { positionId: 'p', repeat: false }, outcome: o })) }) as unknown as Session;

describe('runs of correct answers', () => {
  it.each([
    [0, []],
    [2, ['unaided', 'unaided']],
    [1, ['unaided', 'failed', 'unaided']],
    [0, ['unaided', 'hinted']],
    [2, ['unaided', 'skipped', 'repeat', 'unaided']],
  ] as const)('is %i after %j', (n, outcomes) => expect(currentCombo(session(...outcomes))).toBe(n));

  it('has a record that never spans two sessions', () => {
    const list = [
      ...[1, 2, 3].map((m) => attempt('p', at(1, 10) + m, 'unaided', { sessionId: 'a' })),
      attempt('p', at(1, 10) + 4, 'failed', { sessionId: 'a' }),
      ...[1, 2].map((m) => attempt('p', at(1, 12) + m, 'unaided', { sessionId: 'b' })),
      attempt('p', at(1, 12) + 3, 'unaided', { sessionId: 'b', repeat: true }),
    ];
    expect(bestCombo(list)).toBe(3);
    expect(bestCombo([])).toBe(0);
  });
});

describe('training days in a row', () => {
  const days = (...list: number[]) => list.map((d) => attempt('p', at(d), 'unaided'));
  it('counts up to today, or up to yesterday before the first exercise', () => {
    expect(dayStreak(days(1, 2, 3), at(3, 20))).toBe(3);
    expect(dayStreak(days(1, 2, 3), at(4, 8))).toBe(3);
    expect(dayStreak(days(1, 2, 3), at(5))).toBe(0);
    expect(dayStreak(days(1, 3, 4), at(4))).toBe(2);
    expect(dayStreak([], at(1))).toBe(0);
  });
});

/** Ids decide about luck, so these tests choose them. */
const ids = (lucky: boolean) => Array.from({ length: 2000 }, (_, i) => `id${i}`).filter((id) => isLucky(id) === lucky);
const plain = ids(false);
let used = 0;
const look = (position: string, when: number, outcome: Outcome, extra: Parameters<typeof attempt>[3] = {}) => attempt(position, when, outcome, { id: plain[used++]!, ...extra });
const last = (list: ReturnType<typeof look>[]) => countPoints(list, []).rewards.get(list.at(-1)!.id)!;

describe('points', () => {
  it('grow with the run and stop growing at a limit', () => {
    const list = Array.from({ length: 13 }, (_, i) => look(`p${i}`, at(1) + i, 'unaided'));
    const { rewards, total } = countPoints(list, []);
    const points = list.map((a) => rewards.get(a.id)!.points);
    expect(points).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 20, 20]);
    expect(total).toBe(205);
  });

  it('are small with help and after a wrong move, and none for a shown answer or a skip', () => {
    const list = (['hinted', 'retried', 'failed', 'skipped'] as const).map((o, i) => look(`q${i}`, at(1) + i, o));
    const { rewards } = countPoints(list, []);
    expect(list.map((a) => rewards.get(a.id)!.points)).toEqual([3, 3, 0, 0]);
  });

  it('cannot be collected by answering the same position again on the same day', () => {
    const first = look('p', at(1), 'unaided');
    expect(last([first, look('p', at(1) + 1, 'unaided', { sessionId: 'b' })]).points).toBe(3);
    expect(last([first, look('p', at(1) + 1, 'unaided', { repeat: true })])).toMatchObject({ points: 3, run: 1, highlights: [] });
    expect(last([first, look('p', at(1) + 1, 'hinted')]).points).toBe(0);
    expect(last([look('p', at(1), 'skipped'), look('p', at(1) + 1, 'unaided')]).points).toBe(3);
    expect(last([first, look('p', at(2), 'unaided', { sessionId: 'b' })]).points).toBe(10);
  });

  it('are tripled for a lucky answer, about one in ten', () => {
    const a = look('p', at(1), 'unaided', { id: ids(true)[0]! });
    expect(last([a])).toMatchObject({ points: 30, highlights: ['lucky'] });
    expect(last([{ ...a, outcome: 'hinted' }])).toMatchObject({ points: 3, highlights: [] });
    expect(ids(true).length).toBeGreaterThan(140);
    expect(ids(true).length).toBeLessThan(260);
  });

  it('include Punish, with a run of its own', () => {
    const move = look('p', at(1), 'unaided');
    const puzzle = { id: plain[used++]!, sessionId: 'x', puzzleId: 'z', at: at(1) + 1, outcome: 'unaided' as const };
    const { rewards, total } = countPoints([move], [puzzle]);
    expect(rewards.get(puzzle.id)).toMatchObject({ points: 15, run: 1 });
    expect(total).toBe(25);
  });

  it('do not depend on the order in which attempts were stored', () => {
    const list = Array.from({ length: 8 }, (_, i) => look(`p${i % 5}`, at(1 + (i % 3)) + i, i % 4 === 3 ? 'failed' : 'unaided'));
    expect(countPoints([...list].reverse(), []).total).toBe(countPoints(list, []).total);
  });

  it('are summed up per training day', () => {
    const list = [look('p', at(1), 'unaided'), look('p', at(2), 'unaided', { sessionId: 'b' }), look('q', at(2) + 1, 'unaided', { sessionId: 'b' })];
    expect(pointsToday(countPoints(list, []), at(2, 20))).toEqual({ points: 21, best: true });
    expect(pointsToday(countPoints(list, []), at(3))).toEqual({ points: 0, best: false });
    expect(pointsToday(countPoints(list.slice(0, 1), []), at(1, 20))).toEqual({ points: 10, best: false });
  });
});

describe('special moments', () => {
  it('a fixed mistake', () => {
    const list = [look('p', at(1), 'failed'), look('p', at(2), 'unaided', { sessionId: 'b' })];
    expect(last(list)).toMatchObject({ points: 20, highlights: ['fixed'] });
    expect(last([...list, look('p', at(6), 'unaided', { sessionId: 'c' })]).highlights).not.toContain('fixed');
  });

  it('a mastered position, only once', () => {
    const list = [1, 4, 16, 60, 200].map((d, i) => look('p', at(d), 'unaided', { sessionId: `s${i}` }));
    const { rewards } = countPoints(list, []);
    expect(list.filter((a) => rewards.get(a.id)!.highlights.includes('mastered'))).toHaveLength(1);
  });

  it('every fifth move of a run, or a new record', () => {
    const run = (session: string, day: number, n: number) => Array.from({ length: n }, (_, i) => look(`p${i}`, at(day) + i, 'unaided', { sessionId: session }));
    const list = [...run('a', 1, 6), ...run('b', 2, 8)];
    const { rewards } = countPoints(list, []);
    const seen = list.map((a) => rewards.get(a.id)!.highlights.find((h) => h === 'record' || h === 'run') ?? '');
    expect(seen).toEqual(['', '', '', '', 'record', '', '', '', '', '', 'run', '', 'record', '']);
  });

  it('a new level', () => {
    expect([0, 99, 100, 299, 300, 600, 1000].map((n) => levelOf(n).level)).toEqual([1, 1, 2, 2, 3, 4, 5]);
    expect(levelOf(150)).toEqual({ level: 2, rank: 'Pawn', into: 50, size: 200 });
    expect(levelOf(1000).rank).toBe('Knight');
    const list = Array.from({ length: 9 }, (_, i) => look(`p${i}`, at(1) + i, 'unaided'));
    const { rewards } = countPoints(list, []);
    expect(list.filter((a) => rewards.get(a.id)!.highlights[0] === 'level').map((a) => rewards.get(a.id)!.total)).toEqual([108]);
  });

  it('heat up the run', () => expect([0, 2, 3, 5, 9, 10, 30].map(heatOf)).toEqual([0, 0, 1, 2, 2, 3, 3]));
});

describe('sounds', () => {
  it('follow the most important moment', () => {
    expect(rewardSound(undefined)).toEqual(['correct', 0]);
    expect(rewardSound({ run: 4, highlights: [] })).toEqual(['correct', 3]);
    expect(rewardSound({ run: 10, highlights: ['run', 'lucky'] })).toEqual(['special', 0]);
    expect(rewardSound({ run: 10, highlights: ['run'] })).toEqual(['milestone', 1]);
    expect(rewardSound({ run: 5, highlights: ['level', 'record'] })).toEqual(['levelup', 0]);
  });

  it('differ for moves, captures and checks', () => {
    expect(['e4', 'O-O', 'Nxe4', 'exd5', 'Qa5+', 'Bxf2+', 'Qh4#'].map(pieceSound)).toEqual(['move', 'move', 'capture', 'capture', 'check', 'check', 'check']);
  });
});
