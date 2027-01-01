import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { playedLine } from '../../opponent/simulation';
import type { Source } from '../../opponent/statistics';
import { formatLine, playMove, type PlayedMove } from '../../chess/position';
import { GameBoard, MoveList } from '../../components/GameBoard';
import { MoveInput } from '../../components/MoveInput';
import { useReplay } from '../../components/replay';
import { useBalance } from '../../components/useBalance';
import { Hit, Miss, PhraseBar, buzz, kindOf } from '../../components/Hit';
import { RepertoireMap } from '../../components/RepertoireMap';
import { SessionReplay, SessionStrip } from '../../components/SessionStrip';
import { IMPACT_MS, pieceSound, tierSound, type PlaySound } from '../../components/sound';
import type { Balance } from '../../engine/balance';
import type { UciEngine } from '../../engine/uci';
import { Explanation } from '../../components/Explanation';
import { plural } from '../../components/format';
import type { PlanInput, SessionRequest } from '../../learning/plan';
import type { MiddlegameStart } from '../../middlegame/positions';
import type { PuzzleAttempt } from '../../punish/session';
import type { GraphNode, RepertoireGraph, VariationId } from '../../repertoire/types';
import type { Settings } from '../../settings/settings';
import type { Attempt } from '../../training/attempts';
import { answerExercise, namesAnswer, showAnswer, skipExercise, takeHint, type Exercise } from '../../training/exercise';
import { MILESTONE, bestCombo, currentCombo, markOf, markOfOutcome, movedUp, type Grade, type Mark, type Tier } from '../../training/rewards';
import { currentGame, gameContinues, isFinished, nextExercise, sessionSummary, toAttempt, updateExercise, type Session } from '../../training/session';
import { OtherModes } from './OtherModes';
import { StartScreen } from './StartScreen';

/** Everything non-deterministic the trainer needs. */
export interface Environment {
  now: () => number;
  random: () => number;
  newId: () => string;
  playSound: PlaySound;
  /** Loads Stockfish when it is needed for the first time. */
  engine: () => UciEngine;
}

interface Props {
  graph: RepertoireGraph;
  settings: Settings;
  balances: ReadonlyMap<string, Balance>;
  attempts: readonly Attempt[];
  planInput: PlanInput;
  /** Games that the simulated opponent follows. Null: author's estimates. */
  source: Source | null;
  seed: number;
  session: Session | null;
  env: Environment;
  onSession: (session: Session | null) => void;
  onAttempt: (attempt: Attempt) => Grade;
  onStart: (request: SessionRequest) => void;
  onFinish: (session: Session) => void;
  onStop: () => void;
  onStudy: (positionId: string) => void;
  /** Typical rating of the opponents that the user chose. */
  rating: number;
  /** How much each answer proved, by id of the attempt. */
  grades: ReadonlyMap<string, Grade>;
  puzzleAttempts: readonly PuzzleAttempt[];
  puzzlesProblem: 'failed' | 'none' | null;
  onPunish: (variation: VariationId | 'all') => void;
  onMiddlegame: (start: MiddlegameStart | 'random') => void;
  onSettings: (settings: Settings) => void;
}

export function TrainView(props: Props) {
  const { session } = props;
  if (!session) return <StartScreen input={props.planInput} source={props.source} seed={props.seed} onStart={props.onStart} puzzleAttempts={props.puzzleAttempts}><OtherModes {...props} /></StartScreen>;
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

/** Pause after a correct move in a simulated game, before White replies. Longer when there is more to see. */
const REPLY_MS = 700;
const replyDelay = (tier: Tier, phrase: boolean): number => (tier === 'mastered' || tier === 'fixed' ? 1400 : phrase ? 1200 : tier === 'hard' ? 900 : REPLY_MS);

/** Marks for the strip: the results of the session with the grades of its attempts, which are stored in the same order. */
function marksOf(session: Session, attempts: readonly Attempt[], grades: ReadonlyMap<string, Grade>): Mark[] {
  const own = attempts.filter((a) => a.sessionId === session.id);
  return session.results.map((r, i) => {
    const grade = own[i]?.positionId === r.item.positionId ? grades.get(own[i].id) : undefined;
    return grade ? markOf(grade.tier) : markOfOutcome(r.outcome);
  });
}

function praise(grade: Grade | undefined): string {
  if (grade?.tier === 'mastered') return ' Mastered: you will probably still know this in three weeks.';
  if (grade?.tier === 'fixed') return ' Mistake fixed.';
  if (!grade?.reason) return '';
  return grade.reason === 'trouble' ? ' This one gave you trouble before.' : ` From memory after ${plural(grade.reason.days, 'day')}.`;
}

const PIECES: Record<string, string> = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', O: 'king' };

function Drill({ graph, settings, balances, attempts, grades, session, env, onSession, onAttempt, onFinish, onStop }: Props & { session: Session }) {
  const [flipped, setFlipped] = useState(false);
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
  const replay = useReplay(shown ? [...line, shown.san] : line, (move) => env.playSound(move ? pieceSound(move.san) : 'move', settings.sound));
  const balance = useBalance(replay.positions[replay.ply]!.fen, { enabled: settings.showBalance, known: balances, engine: env.engine });
  const isNew = !item.repeat && !attempts.some((a) => a.positionId === d.id && a.sessionId !== session.id && a.outcome !== 'skipped');
  const orientation = flipped ? (settings.orientation === 'black' ? 'white' : 'black') : settings.orientation;

  // The attempt that ended this exercise is always the latest one.
  const grade = settings.celebrate && ex.outcome ? grades.get(attempts.at(-1)?.id ?? '') : undefined;
  const before = currentCombo({ results: session.results.slice(0, session.index) });
  const counted = ex.outcome === 'unaided' && !item.repeat;
  const phrase = counted && (before + 1) % MILESTONE === 0;
  const missed = !item.repeat && (ex.outcome === 'failed' || ex.hints > 0 || ex.lookedUp || ex.wrongMoves.length > 0);
  const wrong = ex.wrongMoves.length > 0 && ex.last && !ex.answer ? playMove(node.fen, ex.last.san) : null;

  /** Returns the grade of the answer, if it ended the exercise. */
  const update = (exercise: Exercise): Grade | undefined => {
    const next = updateExercise(session, exercise, settings.repeatMissed);
    onSession(next);
    return exercise.outcome && !ex.outcome ? onAttempt(toAttempt(next, env.newId(), env.now(), graph.version)) : undefined;
  };
  const play = (move: PlayedMove): boolean => {
    const next = answerExercise(ex, node, move, settings.retries);
    const graded = update(next);
    if (!next.answer) env.playSound('wrong', settings.sound);
    else {
      const tier = graded?.tier ?? 'clean';
      env.playSound(pieceSound(move.san), settings.sound, { at: IMPACT_MS });
      env.playSound(tierSound(tier, next.outcome === 'unaided' && !item.repeat ? before + 1 : 0), settings.sound, { at: IMPACT_MS, run: item.repeat ? 1 : before + 1 });
      if (settings.celebrate) buzz(kindOf(tier));
    }
    return next.answer !== null;
  };
  const continues = gameContinues(session);
  const proceed = () => {
    const next = nextExercise(session, env.now());
    if (isFinished(next)) {
      onFinish(next);
    } else if (continues) {
      env.playSound(pieceSound(playedLine(graph, currentGame(next)).at(-1)!), settings.sound);
    }
    onSession(next);
  };

  // A game flows on by itself while everything is right.
  const flows = settings.autoContinue && continues && ex.outcome === 'unaided' && ex.last?.verdict.kind === 'preferred';
  const lineEnds = graph.nodes.get(node.edges[0]!.to)!.edges.length === 0;
  const delay = grade ? replyDelay(grade.tier, phrase) : REPLY_MS;
  const reply = useEffectEvent(proceed);
  useEffect(() => {
    if (!flows) return;
    const timer = setTimeout(reply, delay);
    return () => clearTimeout(timer);
  }, [flows, delay]);

  return (
    <main className="learn">
      <GameBoard
        replay={replay}
        orientation={orientation}
        balance={balance}
        arrow={shown === solution && ex.answer?.san !== d.play}
        highlight={!ex.outcome && ex.hints >= 3 ? solution.from : undefined}
        disabled={ex.outcome !== null}
        onMove={play}
        controls={<><button onClick={() => setFlipped(!flipped)}>Flip board</button><button onClick={onStop}>End session</button></>}
      >
        {settings.celebrate && <PhraseBar before={before} state={counted ? 'hit' : missed ? 'broken' : 'open'} />}
        {settings.celebrate && wrong && <Miss key={ex.wrongMoves.length} square={wrong.to} orientation={orientation} />}
        {grade && ex.answer && shown?.san === ex.answer.san && (
          <Hit move={ex.answer} orientation={orientation} kind={kindOf(grade.tier)} phrase={phrase} label={grade.tier === 'mastered' ? 'Mastered' : grade.tier === 'fixed' ? 'Fixed' : undefined} />
        )}
      </GameBoard>

      <section className="panel">
        <div>
          <p className="status">
            <span data-testid="progress">Exercise {session.index + 1} of {session.queue.length}</span>
            {item.game !== undefined && <span data-testid="game">Game {item.game}</span>}
            {item.repeat ? <span>Repeat</span> : isNew && <span>New position</span>}
          </p>
          <progress className={settings.celebrate ? 'visually-hidden' : undefined} value={session.results.length} max={session.queue.length} aria-label="Session progress" />
          {settings.celebrate && <SessionStrip marks={marksOf(session, attempts, grades)} total={session.queue.length} />}
        </div>
        <h2 ref={heading} tabIndex={-1}>{ex.outcome && !flows ? 'Result' : 'Black to move'}</h2>
        <MoveList replay={replay} />

        {ex.lookedUp && !ex.outcome && <p className="note">You opened Learn mode during this exercise, so it counts as answered with help.</p>}

        <div role="status" data-testid="feedback">
          <Feedback exercise={ex} node={node} praise={praise(grade)} />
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
            <MoveInput fen={node.fen} disabled={flows} onMove={play} />
          </>
        )}
      </section>
    </main>
  );
}

function Feedback({ exercise: ex, node, praise }: { exercise: Exercise; node: GraphNode; praise: string }) {
  const d = node.decision!;
  if (ex.outcome === 'skipped') return <p className="note">Skipped. The repertoire move is <strong>{d.play}</strong>.</p>;

  const verdict = ex.last?.verdict;
  if (ex.answer && verdict) {
    const how = ex.outcome === 'unaided' ? 'Correct.' : ex.outcome === 'hinted' ? 'Correct with help.' : 'Correct, but not on the first try.';
    return (
      <p className={ex.outcome === 'unaided' ? 'note good' : 'note'}>
        <strong>{ex.answer.san}</strong>: {how}{praise}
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

function Summary({ graph, settings, attempts, planInput, grades, env, session, onSession, onStudy }: Props & { session: Session }) {
  const { total, counts, missed } = sessionSummary(session);
  const best = bestCombo(attempts.filter((a) => a.sessionId === session.id));
  const record = best >= MILESTONE && best > bestCombo(attempts.filter((a) => a.sessionId !== session.id));
  const tiers = attempts.filter((a) => a.sessionId === session.id).map((a) => grades.get(a.id)?.tier);
  const [fixed, mastered] = (['fixed', 'mastered'] as const).map((t) => tiers.filter((x) => x === t).length) as [number, number];
  const rows = [
    ['Unaided', counts.unaided],
    ['With help', counts.hinted],
    ['After a wrong move', counts.retried],
    ['Not solved', counts.failed],
    ['Skipped', counts.skipped],
  ] as const;
  return (
    <main className="page">
      <h2>{settings.celebrate && total > 0 && counts.unaided === total ? 'Every move from memory' : 'Session finished'}</h2>
      <p data-testid="result">{total === 0 ? 'No exercise was finished.' : `${counts.unaided} of ${total} answered unaided.`}</p>
      {settings.celebrate && total > 0 && (
        <SessionReplay id={session.id} marks={marksOf(session, attempts, grades)} play={(name, cue) => env.playSound(name, settings.sound, cue)}>
          <ul className="facts" data-testid="rewards">
            <li><strong>{best}</strong> in a row{record && ', your best yet'}</li>
            {fixed > 0 && <li><strong>{fixed}</strong> {fixed === 1 ? 'mistake' : 'mistakes'} fixed</li>}
            {mastered > 0 && <li><strong>{mastered}</strong> mastered</li>}
          </ul>
        </SessionReplay>
      )}
      {session.dropped > 0 && <p data-testid="dropped">{plural(session.dropped, 'planned position was', 'planned positions were')} left out. They will come up again.</p>}
      <div className="controls start">
        <button className="primary" autoFocus onClick={() => onSession(null)}>Done</button>
      </div>
      {settings.celebrate && total > 0 && <RepertoireMap graph={graph} memories={planInput.memories} moved={movedUp(attempts, session.id)} />}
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
      <details className="wide">
        <summary>Details</summary>
        <dl className="counts">
          {rows.map(([label, n]) => <div key={label}><dt>{label}</dt><dd>{n}</dd></div>)}
        </dl>
        {session.queue.some((q) => q.repeat) && <p className="hint">Repeated positions are not counted.</p>}
      </details>
    </main>
  );
}
