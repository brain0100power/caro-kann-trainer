import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { playedLine } from '../../opponent/simulation';
import type { Source } from '../../opponent/statistics';
import { START_FEN, formatLine, playMove, type PlayedMove } from '../../chess/position';
import { Board } from '../../components/Board';
import { Celebration } from '../../components/Celebration';
import type { PlaySound } from '../../components/sound';
import { Explanation } from '../../components/Explanation';
import { plural } from '../../components/format';
import type { PlanInput, SessionRequest } from '../../learning/plan';
import type { GraphNode, RepertoireGraph } from '../../repertoire/types';
import type { Settings } from '../../settings/settings';
import type { Attempt } from '../../training/attempts';
import { answerExercise, namesAnswer, showAnswer, skipExercise, takeHint, type Exercise } from '../../training/exercise';
import { MILESTONE, bestCombo, currentCombo, dayStreak } from '../../training/rewards';
import { currentGame, gameContinues, isFinished, nextExercise, sessionSummary, toAttempt, updateExercise, type Session } from '../../training/session';
import { StartScreen } from './StartScreen';

/** Everything non-deterministic the trainer needs. */
export interface Environment {
  now: () => number;
  random: () => number;
  newId: () => string;
  playSound: PlaySound;
}

interface Props {
  graph: RepertoireGraph;
  settings: Settings;
  attempts: readonly Attempt[];
  planInput: PlanInput;
  /** Games that the simulated opponent follows. Null: author's estimates. */
  source: Source | null;
  seed: number;
  session: Session | null;
  env: Environment;
  onSession: (session: Session | null) => void;
  onAttempt: (attempt: Attempt) => void;
  onStart: (request: SessionRequest) => void;
  onFinish: (session: Session) => void;
  onStop: () => void;
  onStudy: (positionId: string) => void;
}

export function TrainView(props: Props) {
  const { session } = props;
  if (!session) return <StartScreen input={props.planInput} source={props.source} seed={props.seed} onStart={props.onStart} />;
  if (isFinished(session)) return <Summary {...props} session={session} />;
  return (
    <>
      <p className="visually-hidden" role="status" data-testid="announcement">{announceReply(props.graph, session)}</p>
      <Drill key={session.index} {...props} session={session} />
    </>
  );
}

/** In a game the screen changes by itself, so screen readers hear the result and White's reply. */
function announceReply(graph: RepertoireGraph, session: Session): string {
  const [before, now] = [session.queue[session.index - 1], session.queue[session.index]!];
  if (now.game === undefined || before?.game !== now.game) return '';
  const correct = session.results[session.index - 1]?.outcome === 'unaided' ? 'Correct. ' : '';
  return `${correct}White plays ${playedLine(graph, currentGame(session)).at(-1)}.`;
}

/** Pause after a correct move in a simulated game, before White replies. */
const REPLY_MS = 700;
/** Longer after a milestone, so that the celebration is not cut off. */
const MILESTONE_REPLY_MS = 1300;

const PIECES: Record<string, string> = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', O: 'king' };

function Drill({ graph, settings, attempts, session, env, onSession, onAttempt, onFinish, onStop }: Props & { session: Session }) {
  const [flipped, setFlipped] = useState(false);
  const [typed, setTyped] = useState('');
  const [typedError, setTypedError] = useState(false);
  const [whyOpen, setWhyOpen] = useState<boolean | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);

  const item = session.queue[session.index]!;
  const ex = session.exercise;
  const node = graph.decisionsById.get(item.positionId)!;
  const d = node.decision!;
  const solution = playMove(node.fen, d.play)!;
  // The explanation is about the repertoire move, so that move is on the board while an alternative is explained.
  const alternative = ex.answer !== null && ex.answer.san !== d.play;
  const explaining = ex.outcome !== null && (whyOpen ?? (ex.outcome !== 'unaided' && !alternative));
  const shown = ex.outcome && (!ex.answer || explaining) ? solution : ex.answer;
  const line = playedLine(graph, currentGame(session));
  const lastWhite = lastMoveOf(line);
  const isNew = !item.repeat && !attempts.some((a) => a.positionId === d.id && a.sessionId !== session.id && a.outcome !== 'skipped');
  const orientation = flipped ? (settings.orientation === 'black' ? 'white' : 'black') : settings.orientation;

  const combo = currentCombo(session);
  const milestone = combo > 0 && combo % MILESTONE === 0;

  const update = (exercise: Exercise): Session => {
    const next = updateExercise(session, exercise, settings.repeatMissed);
    if (exercise.outcome && !ex.outcome) onAttempt(toAttempt(next, env.newId(), env.now(), graph.version));
    onSession(next);
    return next;
  };
  const play = (move: PlayedMove): boolean => {
    const next = answerExercise(ex, node, move, settings.retries);
    const run = currentCombo(update(next));
    if (!next.answer) env.playSound('wrong', settings.sound);
    else if (next.outcome === 'unaided' && !item.repeat && run % MILESTONE === 0) env.playSound('milestone', settings.sound);
    else if (next.outcome === 'unaided') env.playSound('correct', settings.sound, Math.max(run - 1, 0) % MILESTONE);
    else env.playSound(move.san.includes('x') ? 'capture' : 'move', settings.sound);
    return next.answer !== null;
  };
  const continues = gameContinues(session);
  const proceed = () => {
    const next = nextExercise(session, env.now());
    if (isFinished(next)) {
      onFinish(next);
      env.playSound('finish', settings.sound);
    } else if (continues) {
      env.playSound(playedLine(graph, currentGame(next)).at(-1)!.includes('x') ? 'capture' : 'move', settings.sound);
    }
    onSession(next);
  };

  // A game flows on by itself while everything is right.
  const flows = settings.autoContinue && continues && ex.outcome === 'unaided' && ex.last?.verdict.kind === 'preferred';
  const lineEnds = graph.nodes.get(node.edges[0]!.to)!.edges.length === 0;
  const delay = milestone && settings.celebrate ? MILESTONE_REPLY_MS : REPLY_MS;
  const reply = useEffectEvent(proceed);
  useEffect(() => {
    if (!flows) return;
    const timer = setTimeout(reply, delay);
    return () => clearTimeout(timer);
  }, [flows, delay]);

  return (
    <main className="learn">
      <section className="board-column" aria-label="Chessboard">
        <div className="board">
          <Board
            fen={shown?.fen ?? node.fen}
            orientation={orientation}
            lastMove={shown ?? lastWhite ?? undefined}
            arrow={shown === solution && ex.answer?.san !== d.play}
            highlight={!ex.outcome && ex.hints >= 3 ? solution.from : undefined}
            disabled={ex.outcome !== null}
            onMove={play}
          />
          {settings.celebrate && ex.outcome === 'unaided' && ex.answer && <Celebration square={ex.answer.to} orientation={orientation} big={milestone && !item.repeat} />}
        </div>
        <div className="controls">
          <button onClick={() => setFlipped(!flipped)}>Flip board</button>
          <button onClick={onStop}>End session</button>
        </div>
      </section>

      <section className="panel">
        <div>
          <p className="status">
            <span data-testid="progress">Exercise {session.index + 1} of {session.queue.length}</span>
            {item.game !== undefined && <span data-testid="game">Game {item.game}</span>}
            {settings.celebrate && combo >= 2 && <span className={milestone ? 'combo milestone' : 'combo'} key={combo} data-testid="combo">{combo} in a row{milestone && '!'}</span>}
            {item.repeat ? <span>Repeat</span> : isNew && <span>New position</span>}
          </p>
          <progress value={session.results.length} max={session.queue.length} aria-label="Session progress" />
        </div>
        <h2 ref={heading} tabIndex={-1}>{ex.outcome && !flows ? 'Result' : 'Black to move'}</h2>
        <p data-testid="line">{formatLine(line)}</p>

        {ex.lookedUp && !ex.outcome && <p className="note">You opened Learn mode during this exercise, so it counts as answered with help.</p>}

        <div role="status" data-testid="feedback">
          <Feedback exercise={ex} node={node} />
        </div>

        {ex.outcome && item.game !== undefined && !flows && (
          <p className="hint" data-testid="game-status">{continues ? `The game goes on with ${d.play}.` : `End of this game.${lineEnds ? ' The repertoire line stops here.' : ''}`}</p>
        )}
        {/* While a game goes on by itself, the panel keeps its layout, so nothing flashes up. */}
        {ex.outcome && !flows ? (
          <>
            <button className="primary" autoFocus onClick={proceed}>Continue</button>
            {/* Long explanations only when something went wrong; otherwise on request. */}
            <details open={explaining} onToggle={(e) => setWhyOpen(e.currentTarget.open)}>
              <summary>Why {d.play}?</summary>
              {alternative && <p className="hint">The board now shows {d.play}, the main repertoire move.</p>}
              <Explanation position={d} compact />
            </details>
          </>
        ) : (
          <>
            <Hints exercise={ex} node={node} />
            <div className="controls start">
              {settings.maxHint > 0 && <button onClick={() => update(takeHint(ex, settings.maxHint))} disabled={flows || ex.hints >= settings.maxHint}>Hint</button>}
              <button disabled={flows} onClick={() => update(showAnswer(ex))}>Show answer</button>
              <button disabled={flows} onClick={() => update(skipExercise(ex))}>Skip</button>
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
                <button disabled={flows || !typed.trim()}>Play</button>
              </div>
              <span id="typed-error" className="error">{typedError && 'That is not a legal move here. It does not count as an answer.'}</span>
            </form>
          </>
        )}
      </section>
    </main>
  );
}

function lastMoveOf(line: readonly string[]): PlayedMove | null {
  let fen: string | undefined;
  let last: PlayedMove | null = null;
  for (const san of line) {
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
    const how = ex.outcome === 'unaided' ? 'Correct.' : ex.outcome === 'hinted' ? 'Correct with help.' : 'Correct, but not on the first try.';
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
          {verdict.kind === 'mistake' ? `is a ${verdict.byEngine ? '' : 'typical '}mistake.` : 'is not the repertoire move.'}{' '}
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
  const themes = (d.themes ?? []).filter((t) => t !== 'Transposition' && !namesAnswer(t, d));
  const piece = PIECES[d.play[0]!] ?? 'pawn';
  return (
    <ul className="hints" aria-label="Hints" aria-live="polite">
      <li>{themes.length > 0 ? `Think about: ${themes.join(', ')}.` : 'Think about the centre and your next developing move.'}</li>
      {exercise.hints >= 2 && <li>Move a {piece}.</li>}
      {exercise.hints >= 3 && <li>It stands on {playMove(node.fen, d.play)!.from}.</li>}
    </ul>
  );
}

function Summary({ graph, settings, attempts, env, session, onSession, onStudy }: Props & { session: Session }) {
  const { total, counts, missed } = sessionSummary(session);
  const best = bestCombo(attempts.filter((a) => a.sessionId === session.id));
  const record = best >= MILESTONE && best > bestCombo(attempts.filter((a) => a.sessionId !== session.id));
  const days = dayStreak(attempts, env.now());
  const praise = total === 0 ? 'Session finished' : counts.unaided === total ? 'Perfect session!' : counts.unaided / total >= 0.8 ? 'Great session!' : 'Session finished';
  const rows = [
    ['Unaided', counts.unaided],
    ['With help', counts.hinted],
    ['After a wrong move', counts.retried],
    ['Not solved', counts.failed],
    ['Skipped', counts.skipped],
  ] as const;
  return (
    <main className="page">
      <h2>{settings.celebrate ? praise : 'Session finished'}</h2>
      <p data-testid="result">{total === 0 ? 'No exercise was finished.' : `${counts.unaided} of ${total} answered unaided.`}</p>
      {settings.celebrate && total > 0 && (
        <ul className="rewards" data-testid="rewards">
          <li><strong>{best}</strong> in a row{record && <em> New record!</em>}</li>
          <li><strong>{days}</strong> {days === 1 ? 'training day' : 'training days in a row'}</li>
        </ul>
      )}
      {session.dropped > 0 && <p data-testid="dropped">{plural(session.dropped, 'planned position was', 'planned positions were')} left out. They will come up again.</p>}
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
        <button className="primary" onClick={() => onSession(null)}>Done</button>
      </div>
    </main>
  );
}
