import { describe, expect, it } from 'vitest';
import type { Outcome } from '../../src/training/exercise';
import { pieceSound } from '../../src/components/sound';
import { bestCombo, currentCombo, dayStreak } from '../../src/training/rewards';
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

describe('sounds', () => {
  it('differ for moves, captures and checks', () => {
    expect(['e4', 'O-O', 'Nxe4', 'exd5', 'Qa5+', 'Bxf2+', 'Qh4#'].map(pieceSound)).toEqual(['move', 'move', 'capture', 'capture', 'check', 'check', 'check']);
  });
});
