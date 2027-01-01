import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { formatLine, playMove, type PlayedMove } from '../../chess/position';
import { Hit, Miss, PhraseBar, buzz } from '../../components/Hit';
import { SessionReplay, SessionStrip } from '../../components/SessionStrip';
import { GameBoard, MoveList } from '../../components/GameBoard';
import { MoveInput } from '../../components/MoveInput';
import { useReplay } from '../../components/replay';
import { IMPACT_MS, pieceSound } from '../../components/sound';
import { useBalance } from '../../components/useBalance';
import { percent } from '../../components/format';
import type { Balance } from '../../engine/balance';
import type { Puzzle } from '../../punish/puzzles';
import { answerPuzzle, describeGain, describeSolution, hintPuzzle, resultSoFar, showSolution, skipPuzzle, solutionBalances, solutionStart, startPuzzle, whiteMoves, type PuzzleRun } from '../../punish/session';
import type { Settings } from '../../settings/settings';
import type { Outcome } from '../../training/exercise';
import { MILESTONE, markOfOutcome } from '../../training/rewards';
import type { Environment } from '../train/TrainView';

/** A series of puzzles. Kept by the app, so that it survives a look at another tab. */
export interface PuzzleSession {
  id: string;
  title: string;
  puzzles: Puzzle[];
  run: PuzzleRun;
  results: Outcome[];
}

export const startPuzzles = (id: string, title: string, puzzles: Puzzle[]): PuzzleSession | null => (puzzles[0] ? { id, title, puzzles, run: startPuzzle(puzzles[0]), results: [] } : null);

interface Props {
  session: PuzzleSession;
  settings: Settings;
  balances: ReadonlyMap<string, Balance>;
  /** How often White makes this mistake in the downloaded games, and whose games they are. */
  shareOf: (p: Puzzle) => { share: number; games: string } | null;
  env: Environment;
  onSession: (session: PuzzleSession | null) => void;
  onResult: (puzzleId: string, outcome: Outcome) => void;
  /** Starts a game against the computer from the current position. */
  onPlayOn: (line: string[]) => void;
}

const PIECES: Record<string, string> = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', O: 'king' };
/** Time to look at the position before White errs, and before White answers. */
const PAUSE_MS = { mistake: 1000, reply: 700 };

/** Unaided answers in a row, up to now. Skipped ones do not count. */
const comboOf = (results: readonly Outcome[]): number => {
  const answers = results.filter((o) => o !== 'skipped');
  return answers.length - (answers.findLastIndex((o) => o !== 'unaided') + 1);
};

/** Square of the last wrong move, while it is the latest thing that happened. */
const solveSquare = (run: PuzzleRun, fen: string): string | null => (run.phase === 'solve' && run.lastWrong ? (playMove(fen, run.lastWrong)?.to ?? null) : null);
const whiteKing = (fen: string): string | undefined => new Chess(fen).findPiece({ type: 'k', color: 'w' })[0];

export function PunishView(props: Props) {
  const { session } = props;
  if (session.results.length === session.puzzles.length) return <PunishSummary {...props} />;
  return <Exercise key={session.run.puzzle.id} {...props} />;
}

function Exercise({ session, settings, balances, shareOf, env, onSession, onResult, onPlayOn }: Props) {
  const { run, puzzles } = session;
  const { puzzle } = run;
  const [flipped, setFlipped] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);

  const index = puzzles.indexOf(puzzle);
  const done = run.phase === 'done';
  const known = useMemo(() => new Map([...balances, ...solutionBalances(puzzle)]), [balances, puzzle]);
  const replay = useReplay(run.line, (move) => env.playSound(move ? pieceSound(move.san) : 'move', settings.sound), solutionStart(run));
  const balance = useBalance(replay.positions[replay.ply]!.fen, { enabled: settings.showBalance, known, engine: env.engine });
  const orientation = flipped ? (settings.orientation === 'black' ? 'white' : 'black') : settings.orientation;
  const last = replay.positions.at(-1)!;
  const shown = done ? [...session.results, run.outcome!] : session.results;
  const before = comboOf(session.results);
  const clean = run.wrong.length === 0 && run.hints === 0;
  /** A correct move that White still has to answer, or the last one. */
  const hit = (phase: PuzzleRun['phase'], outcome: Outcome | null): 'step' | 'blow' | null => (outcome === 'unaided' ? 'blow' : phase === 'reply' || outcome === 'hinted' || outcome === 'retried' ? 'step' : null);
  const shownHit = hit(run.phase, run.outcome);
  const wrongSquare = solveSquare(run, last.fen);

  const update = (next: PuzzleRun) => {
    const result = resultSoFar(next);
    if (result && result !== resultSoFar(run)) onResult(puzzle.id, result);
    onSession({ ...session, run: next });
  };
  const play = (move: PlayedMove): boolean => {
    const next = answerPuzzle(run, move.san, settings.retries);
    if (next.wrong.length > run.wrong.length) {
      env.playSound('wrong', settings.sound);
      update(next);
      return false;
    }
    update(next);
    const blow = hit(next.phase, next.outcome) === 'blow';
    env.playSound(pieceSound(next.line.at(-1)!), settings.sound, { at: IMPACT_MS });
    // The moves before the final blow climb: first, third and fourth note of a phrase.
    env.playSound(blow ? 'blow' : clean ? 'clean' : 'helped', settings.sound, { at: IMPACT_MS, run: [1, 3, 4][Math.min(run.step, 2)] });
    if (settings.celebrate) buzz(blow ? 'blow' : clean ? 'clean' : 'helped');
    return true;
  };
  const proceed = () => {
    const results = [...session.results, run.outcome!];
    const next = puzzles[index + 1];
    onSession({ ...session, results, run: next ? startPuzzle(next) : run });
  };

  const { phase } = run;
  const white = useEffectEvent(() => {
    const next = whiteMoves(run);
    env.playSound(pieceSound(next.line.at(-1)!), settings.sound);
    onSession({ ...session, run: next });
  });
  useEffect(() => {
    if (phase !== 'mistake' && phase !== 'reply') return;
    const timer = setTimeout(white, PAUSE_MS[phase]);
    return () => clearTimeout(timer);
  }, [phase]);

  const solve = phase === 'solve';
  const step = puzzle.steps[run.step]!;
  const target = solve ? playMove(last.fen, step.accept[0]!) : null;
  const share = done && !puzzle.own ? shareOf(puzzle) : null;
  const ply = puzzle.line.length;

  return (
    <main className="learn">
      <GameBoard
        replay={replay}
        orientation={orientation}
        balance={balance}
        highlight={solve && run.hints >= 3 ? target?.from : undefined}
        disabled={!solve}
        onMove={play}
        controls={<><button onClick={() => setFlipped(!flipped)}>Flip board</button><button onClick={() => onSession(null)}>End session</button></>}
      >
        {settings.celebrate && <PhraseBar before={before} state={run.outcome === 'unaided' ? 'hit' : run.outcome === 'skipped' || clean && !run.outcome ? 'open' : 'broken'} />}
        {settings.celebrate && wrongSquare && <Miss key={run.wrong.length} square={wrongSquare} orientation={orientation} />}
        {settings.celebrate && shownHit && last.move && (
          <Hit
            key={run.step}
            move={last.move}
            orientation={orientation}
            kind={shownHit === 'blow' ? 'blow' : clean ? 'clean' : 'helped'}
            phrase={shownHit === 'blow' && (before + 1) % MILESTONE === 0}
            power={shownHit === 'blow' ? undefined : Math.min(0.9, 0.5 + 0.2 * run.step)}
            label={shownHit !== 'blow' ? undefined : last.move.san.endsWith('#') ? 'Checkmate' : puzzle.own ? 'Found it' : 'Punished'}
            source={last.move.san.endsWith('#') ? whiteKing(last.fen) : undefined}
          />
        )}
      </GameBoard>

      <section className="panel">
        <div>
          <p className="status">
            <span data-testid="progress">{session.title} {index + 1} of {puzzles.length}</span>
          </p>
          <progress className={settings.celebrate ? 'visually-hidden' : undefined} value={shown.length} max={puzzles.length} aria-label="Session progress" />
          {settings.celebrate && <SessionStrip marks={shown.map(markOfOutcome)} total={puzzles.length} />}
        </div>
        <h2 ref={heading} tabIndex={-1}>{done ? 'Result' : phase === 'mistake' ? 'White to move' : puzzle.own ? 'Find a better move' : 'Punish the mistake'}</h2>
        <MoveList replay={replay} />

        <div role="status" data-testid="feedback">
          {done ? <Outcome run={run} /> : (
            <p className={run.lastWrong ? 'note bad' : 'note'}>
              {run.lastWrong ? (
                <><strong>{run.lastWrong}</strong> is not it. There is something clearly better. Try again.</>
              ) : phase === 'mistake' ? (
                'Look at the position. White is about to move.'
              ) : run.step > 0 || phase === 'reply' ? (
                <><strong>Right!</strong> {run.alternative && `${run.alternative} is good too. This line goes on with ${puzzle.steps[phase === 'reply' ? run.step : run.step - 1]!.accept[0]}. `}{phase === 'reply' ? 'White answers.' : `White played ${puzzle.steps[run.step - 1]!.reply}. How do you go on?`}</>
              ) : puzzle.own ? (
                <>From your game against {puzzle.own.opponent}. You played <strong>{puzzle.own.played}</strong> here. What is better?</>
              ) : (
                <>White played <strong>{formatLine([puzzle.mistake], ply)}</strong>{puzzle.theory < ply ? `, after leaving the repertoire with ${formatLine([puzzle.line[puzzle.theory]!], puzzle.theory)}` : ''}. That is a mistake. How do you take advantage?</>
              )}
            </p>
          )}
        </div>

        {done ? (
          <>
            <button className="primary" autoFocus onClick={proceed}>Continue</button>
            <div className="explanation" data-testid="solution">
              <p><strong>Solution:</strong> {describeSolution(puzzle)}</p>
              {puzzle.own
                ? puzzle.own.url && <p><a href={puzzle.own.url} target="_blank" rel="noreferrer">Open the game</a></p>
                : <p>White should have played {formatLine([puzzle.better], ply)}.</p>}
              {share && <p>White makes this mistake in {share.share < 0.01 ? 'less than 1%' : percent(share.share)} of {share.games} that reach the position.</p>}
              <p className="hint">Found and checked by Stockfish.{puzzle.rating > 0 && ` Estimated difficulty: ${puzzle.rating}.`} Step through the moves with the arrow keys or the buttons below the board.</p>
            </div>
            <div className="controls start"><button onClick={() => onPlayOn(run.line)}>Play on against the computer</button></div>
          </>
        ) : (
          <>
            {run.hints > 0 && (
              <ul className="hints" aria-label="Hints" aria-live="polite">
                <li>{puzzle.own && puzzle.gain !== 'mate' ? `Your move cost about ${(puzzle.cost / 100).toFixed(1)} pawns.` : `The right line ${describeGain(puzzle)}.`}</li>
                {run.hints >= 2 && <li>Move a {PIECES[step.accept[0]![0]!] ?? 'pawn'}.</li>}
                {run.hints >= 3 && target && <li>It stands on {target.from}.</li>}
              </ul>
            )}
            <div className="controls start">
              {settings.maxHint > 0 && <button disabled={!solve || run.hints >= settings.maxHint} onClick={() => update(hintPuzzle(run, settings.maxHint))}>Hint</button>}
              <button disabled={!solve} onClick={() => update(showSolution(run))}>Show answer</button>
              <button disabled={!solve} onClick={() => update(skipPuzzle(run))}>Skip</button>
            </div>
            <MoveInput fen={last.fen} disabled={!solve} onMove={play} />
          </>
        )}
      </section>
    </main>
  );
}

function Outcome({ run }: { run: PuzzleRun }) {
  const text = {
    unaided: 'Punished! Exactly right.',
    hinted: 'Solved with help.',
    retried: 'Solved, but not on the first try.',
    failed: 'Not solved. The solution is on the board.',
    skipped: 'Skipped. The solution is on the board.',
  }[run.outcome!];
  return (
    <p className={run.outcome === 'unaided' ? 'note good' : 'note'}>
      <strong>{run.outcome === 'unaided' && run.puzzle.own ? 'Exactly right.' : text}</strong>
      {run.alternative && (run.line.at(-1) === run.alternative ? ` ${run.alternative} works as well as the main solution.` : ` ${run.alternative} is good too. The main line ends with ${run.line.at(-1)}.`)}
      {run.outcome === 'failed' && run.lastWrong && ` ${run.lastWrong} was not the best move.`}
    </p>
  );
}

function PunishSummary({ session, settings, env, onSession }: Props) {
  const count = (o: Outcome) => session.results.filter((r) => r === o).length;
  const total = session.results.length - count('skipped');
  const solved = count('unaided');
  const best = Math.max(0, ...session.results.map((_, i) => comboOf(session.results.slice(0, i + 1))));
  return (
    <main className="page">
      <h2>{settings.celebrate && total > 0 && solved === total ? 'Every mistake punished' : 'Session finished'}</h2>
      <p data-testid="result">{solved} of {total} solved without help.</p>
      {settings.celebrate && total > 0 && (
        <SessionReplay id={session.id} marks={session.results.map(markOfOutcome)} play={(name, cue) => env.playSound(name, settings.sound, cue)}>
          <ul className="facts"><li><strong>{best}</strong> in a row</li></ul>
        </SessionReplay>
      )}
      <button className="primary" autoFocus onClick={() => onSession(null)}>Done</button>
      <details className="wide">
      <summary>Details</summary>
      <dl className="counts">
        {([['With help', 'hinted'], ['After a wrong move', 'retried'], ['Not solved', 'failed'], ['Skipped', 'skipped']] as const).map(([label, o]) => (
          <div key={o}><dt>{label}</dt><dd>{count(o)}</dd></div>
        ))}
      </dl>
      </details>
      <p className="hint">Exercises you missed come back in a later session. They do not count for the repertoire statistics.</p>
    </main>
  );
}
