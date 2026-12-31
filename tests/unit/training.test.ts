import { describe, expect, it } from 'vitest';
import { playMove } from '../../src/chess/position';
import { buildGraph } from '../../src/repertoire/graph';
import { repertoireSpec } from '../../src/repertoire/index';
import { withoutFuture } from '../../src/training/attempts';
import { answerExercise, lookUp, namesAnswer, showAnswer, skipExercise, startExercise, takeHint, type Exercise, type Outcome, type Retries } from '../../src/training/exercise';
import { MAX_STEP_MS, gameContinues, isFinished, nextExercise, sessionSummary, startSession, stopSession, toAttempt, updateExercise, type Session } from '../../src/training/session';
import { at, attempt } from '../helpers';

const graph = buildGraph(repertoireSpec);
const decisions = [...graph.decisionsById.values()];
const tal = graph.decisionsById.get('adv-tal')!; // play h5, mistake e6
const root = graph.decisionsById.get('adv-root')!; // play Bf5, also c5, outside e6
const answer = (ex: Exercise, node: typeof tal, san: string, retries: Retries = 'once') => answerExercise(ex, node, playMove(node.fen, san)!, retries);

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
  const single = (...ids: string[]) => ids.map((positionId) => ({ positionId, repeat: false }));
  const untimed = { mode: 'drill', limitMs: null } as const;
  const session = startSession('s', single('adv-tal', 'adv-root'), 1000, untimed)!;

  it('does not start without exercises', () => expect(startSession('s', [], 0, untimed)).toBeNull());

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

  it('stops planned positions when the time is up, but keeps repeats', () => {
    const timed = startSession('s', single('adv-tal', 'adv-root', 'sid-e4'), 0, { mode: 'daily', limitMs: 60_000 })!;
    expect(nextExercise(finish(timed, 'unaided'), 59_000).queue).toHaveLength(3);
    const late = nextExercise(finish(timed, 'failed'), 60_000);
    expect(late.queue.map((q) => q.positionId)).toEqual(['adv-tal', 'adv-tal']);
    expect(late.dropped).toBe(2);
    expect(isFinished(nextExercise(finish(late, 'unaided'), 61_000))).toBe(true);
  });

  it('cuts games short when the time is up, including positions already shown', () => {
    const items = [{ positionId: 'sid-e4', repeat: false, game: 1 }, { positionId: 'sid-d4', repeat: true, game: 1 }, { positionId: 'adv-root', repeat: false, game: 2 }];
    const timed = startSession('s', items, 0, { mode: 'daily', limitMs: 1000 })!;
    expect(gameContinues(timed)).toBe(true);
    expect(gameContinues({ ...timed, index: 1 })).toBe(false);
    expect(gameContinues(session)).toBe(false);
    const late = nextExercise(finish(timed, 'unaided'), 2000);
    expect(isFinished(late)).toBe(true);
    // The second item was a repeat, so only one position is really left out.
    expect(late.dropped).toBe(1);
    expect(toAttempt(finish(timed, 'unaided'), 'a', 1, '1').game).toBe(true);
    expect(toAttempt(finish(session, 'unaided'), 'a', 1, '1')).not.toHaveProperty('game');
  });

  it('counts a long pause as a break and ignores a clock that runs backwards', () => {
    expect(nextExercise(finish(session, 'unaided'), 1000 + 3_600_000).activeMs).toBe(MAX_STEP_MS);
    expect(nextExercise(finish(session, 'unaided'), 0).activeMs).toBe(0);
  });

  it('can be stopped before or after answering', () => {
    const before = stopSession(session);
    expect(isFinished(before)).toBe(true);
    expect(before).toMatchObject({ dropped: 2, results: [] });
    const after = stopSession(finish(session, 'failed'));
    expect(isFinished(after)).toBe(true);
    expect(after.dropped).toBe(1);
    expect(sessionSummary(after).total).toBe(1);
  });

  it.each([
    ['a wrong move', (ex: Exercise) => answer(ex, tal, 'e6')],
    ['a hint', (ex: Exercise) => takeHint(ex, 3)],
    ['Learn mode', lookUp],
  ])('records a failure when it is stopped after %s', (_, act) => {
    const stopped = stopSession({ ...session, exercise: act(session.exercise) });
    expect(stopped.results).toEqual([{ item: { positionId: 'adv-tal', repeat: false }, outcome: 'failed' }]);
    expect(isFinished(stopped)).toBe(true);
    expect(stopped.queue).toHaveLength(1);
    expect(stopped.dropped).toBe(1);
  });

  it('counts an answer after opening Learn mode as helped', () => {
    const ex = answer(lookUp(startExercise('adv-tal', 0)), tal, 'h5');
    expect(ex.outcome).toBe('hinted');
    expect(toAttempt(updateExercise(session, ex, true), 'a', 0, '1').hints).toBe(3);
  });

  it('creates an attempt with the first failure and the elapsed time', () => {
    const ex = answer(answer(startExercise('adv-tal', 1000), tal, 'e6'), tal, 'h5');
    const s = updateExercise(session, ex, true);
    expect(toAttempt(s, 'a', 4500, '1')).toMatchObject({ outcome: 'retried', answer: 'h5', durationMs: 3500, repeat: false, wrongMoves: [{ san: 'e6', kind: 'mistake' }] });
    expect(() => toAttempt(session, 'a', 0, '1')).toThrow();
  });
});

it('sets attempts dated in the future aside', () => {
  const now = at(10);
  const list = [attempt('p', at(1), 'failed'), attempt('p', now + 60_000, 'failed'), attempt('p', at(11), 'unaided')];
  expect(withoutFuture(list, now)).toEqual(list.slice(0, 2));
});
