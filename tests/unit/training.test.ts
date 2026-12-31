import { describe, expect, it } from 'vitest';
import { playMove } from '../../src/chess/position';
import { buildGraph } from '../../src/repertoire/graph';
import { repertoireSpec } from '../../src/repertoire/index';
import { ALL_VARIATIONS } from '../../src/settings/settings';
import { summarizeHistory, type Attempt } from '../../src/training/attempts';
import { answerExercise, namesAnswer, showAnswer, skipExercise, startExercise, takeHint, type Exercise, type Outcome, type Retries } from '../../src/training/exercise';
import { interleave, planSession } from '../../src/training/plan';
import { isFinished, nextExercise, sessionSummary, startSession, toAttempt, updateExercise, type Session } from '../../src/training/session';
import { seeded } from '../helpers';

const graph = buildGraph(repertoireSpec);
const decisions = [...graph.decisionsById.values()];
const tal = graph.decisionsById.get('adv-tal')!; // play h5, mistake e6
const root = graph.decisionsById.get('adv-root')!; // play Bf5, also c5, outside e6
const answer = (ex: Exercise, node: typeof tal, san: string, retries: Retries = 'once') => answerExercise(ex, node, playMove(node.fen, san)!, retries);

const attempt = (positionId: string, at: number, outcome: Outcome, extra: Partial<Attempt> = {}): Attempt => ({
  id: `${positionId}-${at}`, sessionId: 's', positionId, at, outcome, hints: 0, wrongMoves: [], answer: null, durationMs: 1, repeat: false, repertoireVersion: '1', ...extra,
});

describe('exercise', () => {
  const fresh = startExercise('adv-tal', 0);

  it('counts a first correct move without help as unaided', () => {
    expect(answer(fresh, tal, 'h5').outcome).toBe('unaided');
    expect(answer(startExercise('adv-root', 0), root, 'c5').outcome).toBe('unaided');
  });

  it('never counts a hinted answer as unaided', () => {
    expect(answer(takeHint(fresh, 3), tal, 'h5').outcome).toBe('hinted');
  });

  it('keeps the first failure after a correct retry, with or without hints', () => {
    const wrong = answer(fresh, tal, 'e6');
    expect(wrong.outcome).toBeNull();
    const solved = answer(wrong, tal, 'h5');
    expect(solved).toMatchObject({ outcome: 'retried', wrongMoves: [{ san: 'e6', kind: 'mistake' }] });
    expect(answer(takeHint(wrong, 3), tal, 'h5').outcome).toBe('retried');
  });

  it.each([['none', 1], ['once', 2]] as const)('fails after the allowed attempts (%s)', (retries, attempts) => {
    let ex = fresh;
    for (let i = 0; i < attempts; i++) {
      expect(ex.outcome).toBeNull();
      ex = answer(ex, tal, 'a6', retries);
    }
    expect(ex.outcome).toBe('failed');
  });

  it('allows any number of attempts when unlimited', () => {
    let ex = fresh;
    for (let i = 0; i < 20; i++) ex = answer(ex, tal, 'a6', 'unlimited');
    expect(ex.outcome).toBeNull();
  });

  it('separates sound moves outside the repertoire from mistakes', () => {
    expect(answer(startExercise('adv-root', 0), root, 'e6').wrongMoves).toEqual([{ san: 'e6', kind: 'outside' }]);
  });

  it('treats a shown answer as failed and ignores input afterwards', () => {
    const shown = showAnswer(fresh);
    expect(shown.outcome).toBe('failed');
    expect(answer(shown, tal, 'h5')).toBe(shown);
    expect(takeHint(shown, 3)).toBe(shown);
    expect(skipExercise(shown)).toBe(shown);
  });

  it('limits hints to the configured level', () => {
    expect(takeHint(fresh, 0).hints).toBe(0);
    expect(takeHint(takeHint(takeHint(fresh, 2), 2), 2).hints).toBe(2);
  });
});

describe('answer disclosure', () => {
  it('recognizes the answer but not White moves with the same name', () => {
    expect(namesAnswer('Prepare ...h5 now', tal.decision!)).toBe(true);
    expect(namesAnswer('5.g4 Be4 6.f3 Bg6 7.h5', tal.decision!)).toBe(false);
  });

  it('never happens in notes shown while the user may still retry', () => {
    for (const { decision: d } of decisions) {
      for (const n of [...(d!.outside ?? []), ...(d!.mistakes ?? [])]) expect(namesAnswer(n.note, d!), `${d!.id} ${n.move}`).toBe(false);
    }
  });
});

describe('session', () => {
  const finish = (s: Session, outcome: Outcome, repeatMissed = true) => updateExercise(s, { ...s.exercise, outcome }, repeatMissed);
  const session = startSession('s', ['adv-tal', 'adv-root'], 1000)!;

  it('does not start without exercises', () => expect(startSession('s', [], 0)).toBeNull());

  it('repeats a missed position once and leaves repeats out of the result', () => {
    let s = nextExercise(finish(session, 'failed'), 2000);
    s = nextExercise(finish(s, 'unaided'), 3000);
    expect(s.queue[s.index]).toEqual({ positionId: 'adv-tal', repeat: true });
    s = finish(s, 'failed');
    expect(s.queue).toHaveLength(3);
    s = nextExercise(s, 4000);
    expect(isFinished(s)).toBe(true);
    expect(sessionSummary(s)).toMatchObject({ total: 2, counts: { unaided: 1, failed: 1 }, missed: ['adv-tal'] });
  });

  it('does not repeat when disabled, and does not repeat skipped positions', () => {
    expect(finish(session, 'failed', false).queue).toHaveLength(2);
    expect(finish(session, 'skipped').queue).toHaveLength(2);
  });

  it('records a result only once and waits for the outcome before moving on', () => {
    const done = finish(session, 'hinted');
    expect(finish(done, 'hinted').results).toHaveLength(1);
    expect(nextExercise(session, 0)).toBe(session);
  });

  it('creates an attempt with the first failure and the elapsed time', () => {
    const ex = answer(answer(startExercise('adv-tal', 1000), tal, 'e6'), tal, 'h5');
    const s = updateExercise(session, ex, true);
    expect(toAttempt(s, 'a', 4500, '1')).toMatchObject({ outcome: 'retried', answer: 'h5', durationMs: 3500, repeat: false, wrongMoves: [{ san: 'e6', kind: 'mistake' }] });
    expect(() => toAttempt(session, 'a', 0, '1')).toThrow();
  });
});

describe('history', () => {
  it('ignores repeats and skips and does not depend on record order', () => {
    const h = summarizeHistory([
      attempt('a', 3, 'unaided', { repeat: true }),
      attempt('a', 2, 'failed'),
      attempt('a', 1, 'unaided'),
      attempt('b', 1, 'skipped'),
    ]);
    expect(h.get('a')).toEqual({ reviews: 2, unaided: 1, lastOutcome: 'failed', lastAt: 2 });
    expect(h.has('b')).toBe(false);
  });
});

describe('planning', () => {
  const options = { exercises: 10, newPositions: 4, variations: ALL_VARIATIONS };

  it('starts new users with the earliest positions, up to the limit', () => {
    const plan = planSession(decisions, [], options, seeded(1));
    expect(plan).toMatchObject({ newCount: 4, reviewCount: 0 });
    const longest = Math.max(...plan.positionIds.map((id) => graph.decisionsById.get(id)!.line.length));
    const lengths = decisions.map((n) => n.line.length).sort((a, b) => a - b);
    expect(longest).toBe(lengths[3]);
  });

  it('prefers missed positions, then the longest unseen, and has no duplicates', () => {
    const ids = decisions.slice(0, 20).map((n) => n.decision!.id);
    const history = ids.map((id, i) => attempt(id, 100 + i, i >= 18 ? 'failed' : 'unaided'));
    const plan = planSession(decisions, history, { ...options, exercises: 6, newPositions: 1 }, seeded(2));
    expect(plan).toMatchObject({ newCount: 1, reviewCount: 5 });
    expect(new Set(plan.positionIds).size).toBe(6);
    expect(plan.positionIds).toEqual(expect.arrayContaining([ids[18], ids[19], ids[0], ids[1], ids[2]]));
  });

  it('respects the variation filter and is reproducible', () => {
    const only = { exercises: 30, newPositions: 30, variations: ['panov'] as const };
    const plan = planSession(decisions, [], only, seeded(3));
    expect(plan.positionIds.every((id) => graph.decisionsById.get(id)!.variation === 'panov')).toBe(true);
    expect(planSession(decisions, [], only, seeded(3))).toEqual(plan);
  });

  it('mixes variations whenever that is possible', () => {
    const pick = ['advance', 'classical', 'panov'].flatMap((v) => decisions.filter((n) => n.variation === v).slice(0, 5));
    for (let seed = 0; seed < 50; seed++) {
      const order = interleave(pick, seeded(seed));
      expect(new Set(order).size).toBe(15);
      order.slice(1).forEach((n, i) => expect(n.variation).not.toBe(order[i]!.variation));
    }
  });
});
