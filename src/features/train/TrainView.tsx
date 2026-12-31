import { useEffect, useRef, useState } from 'react';
import { START_FEN, formatLine, playMove, type PlayedMove } from '../../chess/position';
import { Board } from '../../components/Board';
import { Explanation } from '../../components/Explanation';
import type { GraphNode, RepertoireGraph } from '../../repertoire/types';
import type { Settings } from '../../settings/settings';
import { summarizeHistory, type Attempt } from '../../training/attempts';
import { answerExercise, namesAnswer, showAnswer, skipExercise, takeHint, type Exercise } from '../../training/exercise';
import { planSession } from '../../training/plan';
import { isFinished, nextExercise, sessionSummary, startSession, toAttempt, updateExercise, type Session, type SessionRecord } from '../../training/session';

/** Everything non-deterministic the trainer needs. */
export interface Environment {
  now: () => number;
  random: () => number;
  newId: () => string;
}

interface Props {
  graph: RepertoireGraph;
  settings: Settings;
  attempts: readonly Attempt[];
  session: Session | null;
  env: Environment;
  onSession: (session: Session | null) => void;
  onAttempt: (attempt: Attempt) => void;
  onSaveSession: (record: SessionRecord) => void;
  onStudy: (positionId: string) => void;
}

export function TrainView(props: Props) {
  const { graph, settings, attempts, session, env, onSession, onSaveSession } = props;

  const start = () => {
    const plan = planSession(graph.decisionsById.values(), attempts, settings, env.random);
    const next = startSession(env.newId(), plan.positionIds, env.now());
    if (next) onSaveSession({ id: next.id, startedAt: next.startedAt, finishedAt: null, planned: plan.positionIds.length });
    onSession(next);
  };

  if (!session) return <StartScreen {...props} onStart={start} />;
  if (isFinished(session)) return <Summary {...props} session={session} onStart={start} />;
  return <Drill key={session.index} {...props} session={session} />;
}

function StartScreen({ graph, settings, attempts, onStart }: Props & { onStart: () => void }) {
  // The counts do not depend on the random order.
  const plan = planSession(graph.decisionsById.values(), attempts, settings, () => 0);
  const practised = [...summarizeHistory(attempts).keys()].filter((id) => graph.decisionsById.has(id)).length;
  const total = plan.reviewCount + plan.newCount;
  return (
    <main className="page">
      <h2>Train</h2>
      <p>You get a position from the repertoire and play Black's move from memory.</p>
      {total > 0 ? (
        <>
          <p data-testid="plan">Next session: {total} {total === 1 ? 'exercise' : 'exercises'} ({plan.reviewCount} to review, {plan.newCount} new).</p>
          <button className="primary" onClick={onStart}>Start training</button>
        </>
      ) : (
        <p data-testid="plan">Nothing to train: you have not practised any of the selected variations, and new positions are set to 0. Change either one in the settings.</p>
      )}
      <p className="hint" data-testid="practised">{practised === 0 ? 'You have not practised any positions yet.' : `Practised so far: ${practised} of ${graph.decisionsById.size} positions.`}</p>
    </main>
  );
}

const PIECES: Record<string, string> = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', O: 'king' };

function Drill({ graph, settings, attempts, session, env, onSession, onAttempt, onSaveSession }: Props & { session: Session }) {
  const [flipped, setFlipped] = useState(false);
  const [typed, setTyped] = useState('');
  const [typedError, setTypedError] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);

  const item = session.queue[session.index]!;
  const ex = session.exercise;
  const node = graph.decisionsById.get(item.positionId)!;
  const d = node.decision!;
  const solution = playMove(node.fen, d.play)!;
  const shown = ex.answer ?? (ex.outcome ? solution : null);
  const lastWhite = lastMoveOf(node);
  const isNew = !item.repeat && !attempts.some((a) => a.positionId === d.id && a.sessionId !== session.id && a.outcome !== 'skipped');
  const orientation = flipped ? (settings.orientation === 'black' ? 'white' : 'black') : settings.orientation;

  const update = (exercise: Exercise) => {
    const next = updateExercise(session, exercise, settings.repeatMissed);
    if (exercise.outcome && !ex.outcome) onAttempt(toAttempt(next, env.newId(), env.now(), graph.version));
    onSession(next);
  };
  const play = (move: PlayedMove): boolean => {
    const next = answerExercise(ex, node, move, settings.retries);
    update(next);
    return next.answer !== null;
  };
  const proceed = () => {
    const next = nextExercise(session, env.now());
    if (isFinished(next)) {
      onSaveSession({ id: next.id, startedAt: next.startedAt, finishedAt: env.now(), planned: next.queue.filter((q) => !q.repeat).length });
    }
    onSession(next);
  };

  return (
    <main className="learn">
      <section className="board-column" aria-label="Chessboard">
        <div className="board">
          <Board
            fen={shown?.fen ?? node.fen}
            orientation={orientation}
            lastMove={shown ?? lastWhite ?? undefined}
            highlight={!ex.outcome && ex.hints >= 3 ? solution.from : undefined}
            disabled={ex.outcome !== null}
            onMove={play}
          />
        </div>
        <div className="controls">
          <button onClick={() => setFlipped(!flipped)}>Flip board</button>
        </div>
      </section>

      <section className="panel">
        <div>
          <p className="status">
            <span data-testid="progress">Exercise {session.index + 1} of {session.queue.length}</span>
            {item.repeat ? <span>Repeat</span> : isNew && <span>New position</span>}
          </p>
          <progress value={session.results.length} max={session.queue.length} aria-label="Session progress" />
        </div>
        <h2 ref={heading} tabIndex={-1}>{ex.outcome ? 'Result' : 'Black to move'}</h2>
        <p data-testid="line">{formatLine(node.line)}</p>

        <div role="status" data-testid="feedback">
          <Feedback exercise={ex} node={node} />
        </div>

        {ex.outcome ? (
          <>
            <button className="primary" autoFocus onClick={proceed}>Continue</button>
            {/* Long explanations only when something went wrong; otherwise on request. */}
            <details open={ex.outcome !== 'unaided'}>
              <summary>Why {d.play}?</summary>
              <Explanation position={d} />
            </details>
          </>
        ) : (
          <>
            <Hints exercise={ex} node={node} />
            <div className="controls start">
              {settings.maxHint > 0 && <button onClick={() => update(takeHint(ex, settings.maxHint))} disabled={ex.hints >= settings.maxHint}>Hint</button>}
              <button onClick={() => update(showAnswer(ex))}>Show answer</button>
              <button onClick={() => update(skipExercise(ex))}>Skip</button>
            </div>
            <form
              className="field"
              onSubmit={(e) => {
                e.preventDefault();
                const move = playMove(node.fen, typed.trim());
                setTypedError(!move);
                if (move) {
                  setTyped('');
                  play(move);
                }
              }}
            >
              <label htmlFor="typed-move">Or type a move, for example Nf6</label>
              <div className="row">
                <input id="typed-move" value={typed} autoComplete="off" autoCapitalize="off" spellCheck={false} aria-invalid={typedError} aria-describedby="typed-error" onChange={(e) => { setTyped(e.target.value); setTypedError(false); }} />
                <button disabled={!typed.trim()}>Play</button>
              </div>
              <span id="typed-error" className="error">{typedError && 'That is not a legal move here. It does not count as an answer.'}</span>
            </form>
          </>
        )}
      </section>
    </main>
  );
}

function lastMoveOf(node: GraphNode): PlayedMove | null {
  let fen: string | undefined;
  let last: PlayedMove | null = null;
  for (const san of node.line) {
    last = playMove(fen ?? START_FEN, san);
    fen = last?.fen;
  }
  return last;
}

function Feedback({ exercise: ex, node }: { exercise: Exercise; node: GraphNode }) {
  const d = node.decision!;
  if (ex.outcome === 'skipped') return <p className="note">Skipped. The repertoire move is <strong>{d.play}</strong>.</p>;

  const verdict = ex.last?.verdict;
  if (ex.answer && verdict) {
    const how = ex.outcome === 'unaided' ? 'Correct.' : ex.outcome === 'hinted' ? 'Correct with a hint.' : 'Correct, but not on the first try.';
    return (
      <p className={ex.outcome === 'unaided' ? 'note good' : 'note'}>
        <strong>{ex.answer.san}</strong>: {how}
        {verdict.kind === 'accepted' && ` The main repertoire move is ${d.play}. ${verdict.note}`}
      </p>
    );
  }
  return (
    <>
      {ex.last && verdict && (
        <p className={verdict.kind === 'mistake' ? 'note bad' : 'note'}>
          <strong>{ex.last.san}</strong>{' '}
          {verdict.kind === 'mistake' ? 'is a typical mistake.' : 'is legal, but not the repertoire move.'}{' '}
          {'note' in verdict && verdict.note ? verdict.note : 'The trainer has not evaluated this move.'}
          {!ex.outcome && ' Try again.'}
        </p>
      )}
      {ex.outcome === 'failed' && <p className="note">The repertoire move is <strong>{d.play}</strong>.</p>}
    </>
  );
}

function Hints({ exercise, node }: { exercise: Exercise; node: GraphNode }) {
  if (exercise.hints === 0) return null;
  const d = node.decision!;
  const themes = (d.themes ?? []).filter((t) => !namesAnswer(t, d));
  const piece = PIECES[d.play[0]!] ?? 'pawn';
  return (
    <ul className="hints" aria-label="Hints" aria-live="polite">
      <li>{themes.length > 0 ? `Think about: ${themes.join(', ')}.` : 'Think about the centre and your next developing move.'}</li>
      {exercise.hints >= 2 && <li>Move a {piece}.</li>}
      {exercise.hints >= 3 && <li>It stands on {playMove(node.fen, d.play)!.from}.</li>}
    </ul>
  );
}

function Summary({ graph, session, onStart, onSession, onStudy }: Props & { session: Session; onStart: () => void }) {
  const { total, counts, missed } = sessionSummary(session);
  const rows = [
    ['From memory', counts.unaided],
    ['With a hint', counts.hinted],
    ['After a wrong move', counts.retried],
    ['Not solved', counts.failed],
    ['Skipped', counts.skipped],
  ] as const;
  return (
    <main className="page">
      <h2>Session finished</h2>
      <p data-testid="result">{counts.unaided} of {total} recalled from memory.</p>
      <dl className="counts">
        {rows.map(([label, n]) => <div key={label}><dt>{label}</dt><dd>{n}</dd></div>)}
      </dl>
      {session.queue.some((q) => q.repeat) && <p className="hint">Repeated positions are not counted.</p>}
      {missed.length > 0 && (
        <>
          <h3>Worth another look</h3>
          <ul className="study">
            {missed.map((id) => {
              const node = graph.decisionsById.get(id)!;
              return <li key={id}><button onClick={() => onStudy(id)}>{formatLine(node.line)}</button></li>;
            })}
          </ul>
        </>
      )}
      <div className="controls start">
        <button className="primary" onClick={onStart}>Train again</button>
        <button onClick={() => onSession(null)}>Done</button>
      </div>
    </main>
  );
}
