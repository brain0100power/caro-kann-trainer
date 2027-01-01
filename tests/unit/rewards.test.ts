import { describe, expect, it } from 'vitest';
import type { Outcome } from '../../src/training/exercise';
import { pieceSound, tierSound } from '../../src/components/sound';
import { bestCombo, currentCombo, daysTrained, gradeAnswers, markOf, movedUp, phraseOf, strengthOf } from '../../src/training/rewards';
import { replayAttempts } from '../../src/learning/memory';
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

it('training days only ever grow', () => {
  expect(daysTrained([])).toBe(0);
  expect(daysTrained([1, 1, 2, 9].map((d) => ({ at: at(d) })))).toBe(3);
});

describe('grades', () => {
  const graded = (...list: ReturnType<typeof attempt>[]) => {
    const grades = gradeAnswers(list);
    return list.map((a) => grades.get(a.id)!);
  };
  const tiers = (...list: ReturnType<typeof attempt>[]) => graded(...list).map((g) => g.tier);

  it('depend on help', () => {
    expect(tiers(...(['unaided', 'hinted', 'retried', 'failed', 'skipped'] as const).map((o, i) => attempt(`p${i}`, at(1) + i, o)))).toEqual(['clean', 'helped', 'helped', 'none', 'none']);
  });

  it('are lowest for what was seen earlier the same day', () => {
    expect(tiers(attempt('p', at(1), 'unaided'), attempt('p', at(1) + 1, 'unaided'), attempt('p', at(2), 'unaided'))).toEqual(['clean', 'echo', 'clean']);
    expect(tiers(attempt('p', at(1), 'failed'), attempt('p', at(1) + 1, 'unaided', { repeat: true }))).toEqual(['none', 'echo']);
    expect(tiers(attempt('p', at(1), 'skipped'), attempt('p', at(1) + 1, 'unaided'))).toEqual(['none', 'echo']);
  });

  it('praise a fixed mistake once, and then remember the trouble', () => {
    const list = graded(attempt('p', at(1), 'failed'), attempt('p', at(2), 'unaided'), attempt('p', at(3), 'unaided'));
    expect(list.map((g) => g.tier)).toEqual(['none', 'fixed', 'hard']);
    expect(list[2]!.reason).toBe('trouble');
  });

  it('call a recall after a long time hard, and say how long it was', () => {
    expect(graded(...[1, 4, 16, 76].map((d) => attempt('p', at(d), 'unaided'))).at(-1)).toEqual({ tier: 'hard', reason: { days: 60 } });
  });

  it('notice the moment a position is mastered, only once', () => {
    const list = tiers(...[1, 4, 16, 60, 200].map((d) => attempt('p', at(d), 'unaided')));
    expect(list.filter((x) => x === 'mastered')).toHaveLength(1);
  });

  it('do not depend on the order in which attempts were stored', () => {
    const list = [1, 2, 5, 30].map((d, i) => attempt('p', at(d), i === 1 ? 'failed' : 'unaided'));
    const [a, b] = [gradeAnswers(list), gradeAnswers([...list].reverse())];
    for (const { id } of list) expect(b.get(id)).toEqual(a.get(id));
  });
});

describe('the repertoire map', () => {
  it('lights up with the memory and never dims by itself', () => {
    const days = [1, 4, 16];
    const states = days.map((_, i) => strengthOf(replayAttempts(days.slice(0, i + 1).map((d) => attempt('p', at(d), 'unaided'))).get('p')));
    expect(strengthOf(undefined)).toBe('new');
    expect(states[0]).toBe('seen');
    expect(states[2]).toBe('mastered');
  });

  it('shows what a session has improved', () => {
    const list = [attempt('p', at(1), 'unaided', { sessionId: 'a' }), attempt('q', at(2), 'unaided', { sessionId: 'b' }), attempt('r', at(2), 'failed', { sessionId: 'b' }), attempt('p', at(2) + 1, 'failed', { sessionId: 'b' })];
    expect([...movedUp(list, 'b')]).toEqual(['q']);
  });
});

describe('a run', () => {
  it('fills five segments and starts again one round higher', () => {
    expect([0, 4, 5, 12].map(phraseOf)).toEqual([{ filled: 0, round: 0 }, { filled: 4, round: 0 }, { filled: 0, round: 1 }, { filled: 2, round: 2 }]);
  });

  it('ends a phrase with a chord, unless something rarer happens', () => {
    expect(tierSound('clean', 4)).toBe('clean');
    expect(tierSound('clean', 5)).toBe('phrase');
    expect(tierSound('hard', 10)).toBe('phrase');
    expect(tierSound('fixed', 5)).toBe('big');
    expect(tierSound('echo', 5)).toBe('echo');
    expect(tierSound('helped', 0)).toBe('helped');
  });

  it('is marked by what the answers proved', () => expect((['mastered', 'fixed', 'hard', 'clean', 'echo', 'helped', 'none'] as const).map(markOf)).toEqual(['big', 'big', 'hard', 'clean', 'clean', 'helped', 'none']));
});

describe('sounds', () => {

  it('differ for moves, captures and checks', () => {
    expect(['e4', 'O-O', 'Nxe4', 'exd5', 'Qa5+', 'Bxf2+', 'Qh4#'].map(pieceSound)).toEqual(['move', 'move', 'capture', 'capture', 'check', 'check', 'check']);
  });
});
