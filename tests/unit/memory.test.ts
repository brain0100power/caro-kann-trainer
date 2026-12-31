import { Rating } from 'ts-fsrs';
import { describe, expect, it } from 'vitest';
import { dueDay, gradeOf, isMastered, isOpenMistake, replayAttempts, retrievability, trainingDay } from '../../src/learning/memory';
import type { Attempt } from '../../src/training/attempts';
import { at, attempt } from '../helpers';

const day = (d: number) => trainingDay(at(d));
const after = (...attempts: Attempt[]) => replayAttempts(attempts).get('p')!;
const p = (when: number, outcome: Attempt['outcome'], extra?: Partial<Attempt>) => attempt('p', when, outcome, extra);

describe('training day', () => {
  it('starts at 4:00 local time', () => {
    expect(trainingDay(at(5, 3, 59))).toBe(day(4));
    expect(trainingDay(at(5, 4))).toBe(day(5));
    expect(trainingDay(at(5, 23, 59))).toBe(day(5));
  });

  it('starts at 4:00 on every day of the year, also when the clocks change', () => {
    for (let i = 1; i < 366; i++) {
      expect(trainingDay(at(i, 3, 30))).toBe(trainingDay(at(i, 12)) - 1);
      expect(trainingDay(at(i, 4, 30))).toBe(trainingDay(at(i, 12)));
    }
  });

  it('increases by one per calendar day through the whole year, including clock changes', () => {
    for (let i = 1; i < 366; i++) expect(trainingDay(at(i + 1, 12)) - trainingDay(at(i, 12))).toBe(1);
  });
});

describe('outcome mapping', () => {
  it.each([
    ['unaided', 0, Rating.Good],
    ['hinted', 1, Rating.Hard],
    ['hinted', 2, Rating.Again],
    ['hinted', 3, Rating.Again],
    ['retried', 0, Rating.Again],
    ['failed', 0, Rating.Again],
  ] as const)('%s with %i hints', (outcome, hints, grade) => expect(gradeOf(outcome, hints)).toBe(grade));
});

describe('scheduling', () => {
  it('extends the interval after successes and shortens it after a failure', () => {
    const one = after(p(at(1), 'unaided'));
    const two = after(p(at(1), 'unaided'), p(at(4), 'unaided'));
    const lapsed = after(p(at(1), 'unaided'), p(at(4), 'unaided'), p(at(14), 'failed'));
    expect(two.stability).toBeGreaterThan(one.stability);
    expect(lapsed.stability).toBeLessThan(two.stability);
    expect(lapsed).toMatchObject({ lapses: 1, problems: 1, streak: 0 });
    expect(dueDay(lapsed, 0.9)).toBeLessThan(day(14) + 7);
  });

  it('is never due again on the same day', () => {
    for (const outcome of ['unaided', 'hinted', 'retried', 'failed'] as const) expect(dueDay(after(p(at(1), outcome)), 0.95)).toBeGreaterThan(day(1));
  });

  it('reviews earlier with a higher target retention, without changing the memory', () => {
    const m = after(p(at(1), 'unaided'), p(at(4), 'unaided'), p(at(14), 'unaided'));
    expect(dueDay(m, 0.95)).toBeLessThan(dueDay(m, 0.9));
    expect(dueDay(m, 0.9)).toBeLessThan(dueDay(m, 0.8));
    expect(retrievability(m, dueDay(m, 0.9))).toBeCloseTo(0.9, 1);
  });

  it('estimates falling recall over time and tolerates a clock that was set back', () => {
    const m = after(p(at(10), 'unaided'));
    expect(retrievability(m, day(10))).toBe(1);
    expect(retrievability(m, day(20))).toBeLessThan(retrievability(m, day(12)));
    expect(retrievability(m, day(5))).toBe(1);
  });

  it('does not depend on the order of the records', () => {
    const list = [p(at(1), 'failed'), p(at(3), 'unaided'), p(at(8), 'hinted'), p(at(20), 'unaided')];
    expect(replayAttempts([...list].reverse())).toEqual(replayAttempts(list));
  });
});

describe('practice that must not inflate mastery', () => {
  const failed = p(at(1), 'failed');

  it('ignores repeats and skips', () => {
    expect(after(failed, p(at(1, 19), 'unaided', { repeat: true }), p(at(2), 'skipped'))).toEqual(after(failed));
    expect(replayAttempts([p(at(1), 'skipped')]).size).toBe(0);
  });

  it('gives no credit for correct answers later on the same day', () => {
    const m = after(failed, p(at(1, 19), 'unaided'), p(at(1, 20), 'unaided'), p(at(1, 21), 'unaided'));
    expect(m).toMatchObject({ stability: after(failed).stability, lastDay: day(1), streak: 0, looks: 4, problems: 1 });
    expect(isOpenMistake(m)).toBe(true);
  });

  it('gives no credit for an answer after a skip that revealed the move', () => {
    const m = after(p(at(1), 'skipped'), p(at(1, 19), 'unaided'));
    expect(m.streak).toBe(0);
    expect(m.stability).toBe(after(failed).stability);
  });

  it('counts a failure after a success on the same day, but only once', () => {
    const good = p(at(1), 'unaided');
    const bad = after(good, p(at(1, 19), 'failed'));
    expect(bad.stability).toBeLessThan(after(good).stability);
    expect(after(good, p(at(1, 19), 'failed'), p(at(1, 20), 'failed')).stability).toBe(bad.stability);
  });
});

describe('open mistakes and mastery', () => {
  it('closes a mistake after unaided recall on two separate days', () => {
    const history = [p(at(1), 'retried'), p(at(2), 'unaided')];
    expect(isOpenMistake(after(...history))).toBe(true);
    expect(isOpenMistake(after(...history, p(at(5), 'unaided')))).toBe(false);
    expect(isOpenMistake(after(...history, p(at(5), 'hinted', { hints: 1 })))).toBe(true);
  });

  it('counts days with problems, not failures, and starts again after the mistake is resolved', () => {
    const wrong = { wrongMoves: [{ san: 'a6', kind: 'mistake' as const }] };
    expect(after(p(at(1), 'failed'), p(at(1, 19), 'failed'), p(at(1, 20), 'hinted')).problems).toBe(1);
    const resolved = [p(at(1), 'failed', wrong), p(at(2), 'failed', wrong), p(at(3), 'unaided'), p(at(5), 'unaided')];
    expect(after(...resolved)).toMatchObject({ problems: 0, wrongMoves: [] });
    expect(after(...resolved, p(at(20), 'failed', wrong))).toMatchObject({ problems: 1, wrongMoves: wrong.wrongMoves });
  });

  it('is never open when every answer was unaided', () => expect(isOpenMistake(after(p(at(1), 'unaided')))).toBe(false));

  it('needs lasting, repeated, unaided recall to count as mastered', () => {
    const steady = [p(at(1), 'unaided'), p(at(4), 'unaided'), p(at(14), 'unaided')];
    expect(isMastered(after(steady[0]!), 0.9, day(1))).toBe(false);
    expect(isMastered(after(...steady), 0.9, day(14))).toBe(true);
    expect(isMastered(after(...steady), 0.9, day(300))).toBe(false);
    expect(isMastered(after(...steady, p(at(60), 'hinted', { hints: 1 })), 0.9, day(60))).toBe(false);
  });
});
