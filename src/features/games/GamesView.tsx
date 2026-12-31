import { useState } from 'react';
import { formatLine } from '../../chess/position';
import { GameBoard, MoveList } from '../../components/GameBoard';
import { plural } from '../../components/format';
import { useReplay } from '../../components/replay';
import { pieceSound } from '../../components/sound';
import { useBalance } from '../../components/useBalance';
import type { Balance } from '../../engine/balance';
import type { ImportProblem } from '../../games/download';
import type { Game } from '../../games/game';
import type { GameReview } from '../../games/review';
import type { Puzzle } from '../../punish/puzzles';
import type { RepertoireGraph } from '../../repertoire/types';
import type { Settings } from '../../settings/settings';
import type { Environment } from '../train/TrainView';
import type { Games, ImportState, ReviewedGame } from './useGames';

interface Props {
  games: Games;
  graph: RepertoireGraph;
  settings: Settings;
  balances: ReadonlyMap<string, Balance>;
  signedIn: boolean;
  env: Environment;
  /** Own-game exercises that are not solved yet. */
  openExercises: readonly Puzzle[];
  onSettings: (settings: Settings) => void;
  onTrain: () => void;
  onExercises: (exercises: readonly Puzzle[]) => void;
  onStudy: (positionId: string) => void;
  /** The user looks at the answer of a repertoire position. */
  onRepertoireMove: () => void;
  /** The user looks at the answer of an exercise without solving it. */
  onSolution: (exerciseId: string) => void;
}

const PAGE = 20;
const SITE_NAME = { chesscom: 'chess.com', lichess: 'Lichess', file: 'the file' } as const;

export function GamesView(props: Props) {
  const { games, openExercises, onTrain, onExercises } = props;
  const [opened, setOpened] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [confirming, setConfirming] = useState(false);
  const current = games.list.find((g) => g.game.id === opened);
  if (current) return <GameViewer {...props} entry={current} onClose={() => setOpened(null)} />;

  return (
    <main className="page wide">
      <h2>My games</h2>
      <p>Import your games. The trainer looks for the ones in which you played the Caro-Kann as Black and shows where they left your repertoire. Your games stay in this browser.</p>
      <Import {...props} />

      {games.list.length > 0 && (
        <>
          <section className="card">
            <h3>Practise</h3>
            <p data-testid="game-misses">{games.misses.length > 0 ? `${plural(games.misses.length, 'repertoire position')} you answered differently in your games.` : 'No open repertoire positions from your games.'}</p>
            {games.misses.length > 0 && <button className="primary" onClick={onTrain}>Practise these positions</button>}
            {openExercises.length > 0 && (
              <>
                <p data-testid="game-exercises">{plural(openExercises.length, 'exercise')} from mistakes after the opening.</p>
                <button onClick={() => onExercises(openExercises)}>Practise my mistakes</button>
              </>
            )}
            {openExercises.length === 0 && <p className="hint">Open a game and choose "Find my mistakes" to get exercises from the moves after the opening.</p>}
          </section>

          <section>
            <h3>{plural(games.list.length, 'Caro-Kann game')}</h3>
            <ul className="games">
              {games.list.slice(0, shown).map(({ game, review }) => (
                <li key={game.id} className="card">
                  <p className="status">
                    <span>{game.white}{game.whiteRating ? ` (${game.whiteRating})` : ''}</span>
                    <span className="tag">{resultOf(game)}</span>
                  </p>
                  <p className="hint">{[props.graph.variations.find((v) => v.id === review.variation)!.name, game.playedAt && new Date(game.playedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }), game.speed].filter(Boolean).join(', ')}</p>
                  <p>{describeEnd(review)}</p>
                  <div className="controls start">
                    <button onClick={() => setOpened(game.id)}>Look at the game</button>
                    {game.url && <a href={game.url} target="_blank" rel="noreferrer">Open on {game.site === 'lichess' ? 'Lichess' : 'chess.com'}</a>}
                  </div>
                </li>
              ))}
            </ul>
            {games.list.length > shown && <button onClick={() => setShown(shown + PAGE)}>Show more</button>}
          </section>

          <section>
            {confirming ? (
              <div className="controls start">
                <button onClick={() => { games.clear(); setConfirming(false); }}>Yes, remove {plural(games.list.length, 'game')}</button>
                <button onClick={() => setConfirming(false)}>Keep them</button>
              </div>
            ) : <button onClick={() => setConfirming(true)}>Remove all games from this browser</button>}
          </section>
        </>
      )}
    </main>
  );
}

const resultOf = (g: Game): string => ({ '0-1': 'Won', '1-0': 'Lost', '1/2-1/2': 'Draw', '*': 'No result' })[g.result];

function describeEnd({ end, known }: GameReview): string {
  const right = known.length > 0 ? `${plural(known.length, 'repertoire move')} right. ` : '';
  if (end.by === 'user') {
    const { san, ply, verdict } = end.deviation;
    const kind = verdict.kind === 'mistake' ? 'a mistake' : 'not your repertoire move';
    return `${right}You left the repertoire with ${formatLine([san], ply)}, ${kind}.`;
  }
  if (end.by === 'white') return `${right}White left the prepared lines with ${formatLine([end.san], end.ply)}.`;
  if (end.by === 'alternative') return `${right}You left the main lines with ${formatLine([end.san], end.ply)}, an accepted alternative.`;
  return `${right}The game followed your repertoire to the end of the line.`;
}

const PROBLEM: Record<ImportProblem, (site: string) => string> = {
  blocked: (site) => `${site} did not answer this app. It may be blocking requests from other websites, or you are offline.`,
  'unknown-player': (site) => `${site} does not know this name. Check the spelling.`,
  'signed-out': () => 'Lichess only answers signed-in users. Sign in with Lichess in the settings, then try again. If you are signed in, check the name.',
  'rate-limit': (site) => `${site} asked for a pause. Try again in a few minutes.`,
  unusable: (site) => `${site} sent an answer that the app does not understand.`,
};
const FILE_HELP = {
  chesscom: 'You can always use a file instead: on chess.com open your game archive, select games and choose Download. Then open the file below.',
  lichess: 'You can always use a file instead: on your Lichess profile choose "Export games". Then open the file below.',
  file: '',
};

function Import({ games, settings, signedIn, onSettings }: Props) {
  const { state } = games;
  const [site, setSite] = useState<'chesscom' | 'lichess'>(settings.names.lichess && !settings.names.chesscom ? 'lichess' : 'chesscom');
  const [names, setNames] = useState(settings.names);
  const [max, setMax] = useState(200);
  const [unreadable, setUnreadable] = useState(false);
  const loading = state.kind === 'loading';
  return (
    <section className="card" aria-labelledby="import-title">
      <h3 id="import-title">Import</h3>
      <form
        className="import"
        onSubmit={(e) => {
          e.preventDefault();
          const player = names[site].trim();
          if (!player || loading) return;
          onSettings({ ...settings, names: { ...settings.names, [site]: player } });
          games.download(site, player, max);
        }}
      >
        <label className="field">Site
          <select value={site} onChange={(e) => setSite(e.target.value as 'chesscom' | 'lichess')}>
            <option value="chesscom">chess.com</option>
            <option value="lichess">Lichess</option>
          </select>
        </label>
        <label className="field">Your user name
          <input value={names[site]} maxLength={40} autoComplete="off" autoCapitalize="off" spellCheck={false} onChange={(e) => setNames({ ...names, [site]: e.target.value })} />
        </label>
        <label className="field">Latest games
          <select value={max} onChange={(e) => setMax(Number(e.target.value))}>
            {[50, 200, 500, 1000].map((n) => <option key={n} value={n}>About {n}</option>)}
          </select>
        </label>
        <button className="primary" disabled={loading || !names[site].trim()}>Import games</button>
      </form>
      {site === 'lichess' && !signedIn && <p className="hint">Lichess may ask for a sign-in first. You find it in the <a href="#settings">settings</a>.</p>}
      <label className="field file">Or open a PGN file
        <input
          type="file"
          disabled={loading}
          accept=".pgn,.txt,application/x-chess-pgn,text/plain"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            setUnreadable(false);
            file?.text().then((text) => games.readFile(text, null)).catch(() => setUnreadable(true));
          }}
        />
      </label>
      <div role="status" data-testid="import-status">
        {unreadable && <p className="note bad">The file could not be read.</p>}
        <ImportStatus state={state} games={games} />
      </div>
    </section>
  );
}

function ImportStatus({ state, games }: { state: ImportState; games: Games }) {
  if (state.kind === 'loading') return <p className="note">Loading games{state.games > 0 ? `: ${state.games} so far` : ''}. <button onClick={games.cancelImport}>Stop</button></p>;
  if (state.kind === 'who') {
    return (
      <div className="note">
        <p>Who are you in this file?</p>
        <div className="controls start">{state.players.map((p) => <button key={p} onClick={() => games.choosePlayer(p)}>{p}</button>)}</div>
      </div>
    );
  }
  if (state.kind !== 'done') return null;
  const { skipped } = state;
  const reasons = ([[skipped['not-black'], 'not played by you as Black'], [skipped['other-opening'], 'another opening'], [skipped.variant, 'a chess variant or special start'], [skipped.unreadable, 'unreadable']] as const).filter(([n]) => n > 0);
  return (
    <>
      {state.problem && <p className="note bad">{PROBLEM[state.problem](SITE_NAME[state.site])} {FILE_HELP[state.site]}</p>}
      {(!state.problem || state.added > 0) && (
        <p className="note">
          <strong>{plural(state.added, 'new Caro-Kann game')}.</strong>
          {state.known > 0 && ` ${state.known} already imported.`}
          {reasons.length > 0 && ` Left out: ${reasons.map(([n, why]) => `${n} (${why})`).join(', ')}.`}
        </p>
      )}
    </>
  );
}

function GameViewer({ entry: { game, review }, graph, games, settings, balances, env, openExercises, onExercises, onStudy, onRepertoireMove, onSolution, onClose }: Props & { entry: ReviewedGame; onClose: () => void }) {
  const [flipped, setFlipped] = useState(false);
  /** Answers are shown on request only, because they may still have to be found in training. */
  const [shown, setShown] = useState<ReadonlySet<number>>(new Set());
  const show = (ply: number) => setShown(new Set([...shown, ply]));
  const { end } = review;
  // Opens at the most interesting moment.
  const replay = useReplay(game.moves, (move) => env.playSound(move ? pieceSound(move.san) : 'move', settings.sound), end.by === 'user' ? end.deviation.ply + 1 : end.ply + (end.by === 'nobody' ? 0 : 1));
  const balance = useBalance(replay.positions[replay.ply]!.fen, { enabled: settings.showBalance, known: balances, engine: env.engine });
  const orientation = flipped ? (settings.orientation === 'black' ? 'white' : 'black') : settings.orientation;
  const checking = games.checking?.id === game.id ? games.checking : null;
  const own = openExercises.filter((p) => p.own?.gameId === game.id);
  return (
    <main className="learn">
      <GameBoard
        replay={replay}
        orientation={orientation}
        balance={balance}
        disabled
        onMove={() => false}
        controls={<><button onClick={() => setFlipped(!flipped)}>Flip board</button><button onClick={onClose}>Close game</button></>}
      />
      <section className="panel">
        <h2>{game.white} against {game.black}</h2>
        <p>{describeEnd(review)}</p>
        <MoveList replay={replay} />
        {review.deviations.length > 0 && (
          <div className="explanation" data-testid="deviations">
            <h3>Repertoire</h3>
            {review.deviations.map((d) => {
              const position = graph.decisionsById.get(d.positionId)!.decision!;
              return (
                <div key={d.ply} className="note">
                  <p><strong>{formatLine([d.san], d.ply)}</strong>: {'note' in d.verdict && d.verdict.note ? d.verdict.note : 'Not part of the repertoire.'}</p>
                  {shown.has(d.ply) && <p>Your repertoire move is <strong>{position.play}</strong>. {position.why}</p>}
                  <div className="controls start">
                    {!shown.has(d.ply) && <button onClick={() => { show(d.ply); onRepertoireMove(); }}>Show the repertoire move</button>}
                    <button onClick={() => replay.goTo(d.ply)}>Show position</button>
                    <button onClick={() => onStudy(d.positionId)}>Open in Learn</button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className="explanation" data-testid="check">
          <h3>After the opening</h3>
          {checking ? (
            <p>Stockfish is looking for mistakes: {checking.done} of {checking.total}. <button onClick={games.cancelCheck}>Stop</button></p>
          ) : game.mistakes ? (
            game.mistakes.length === 0 ? <p>Stockfish found no clear mistakes of yours up to move 30.</p> : (
              <>
                <ul className="mistakes">{game.mistakes.map((m) => {
                  const exercise = own.find((p) => p.line.length + 1 === m.ply);
                  return (
                  <li key={m.ply}>
                    <strong>{formatLine([m.san], m.ply)}</strong> cost about {(m.loss / 100).toFixed(1)} pawns{m.refutation && ` because of ${formatLine([m.refutation], m.ply + 1)}`}. {(!exercise || shown.has(m.ply)) && `Better: ${formatLine([m.better], m.ply)}. `}
                    <button onClick={() => replay.goTo(m.ply + 1)}>Show</button>
                    {exercise && !shown.has(m.ply) && <> <button onClick={() => { show(m.ply); onSolution(exercise.id); }}>What was better?</button></>}
                  </li>
                  );
                })}</ul>
                {own.length > 0 ? <button className="primary" onClick={() => onExercises(own)}>Practise {plural(own.length, 'exercise')}</button>
                  : game.exercises && game.exercises.length > 0 ? <p>You have solved the exercises from this game.</p>
                  : <p className="hint">These positions had many good moves, so there is no exercise to solve.</p>}
              </>
            )
          ) : (
            <button onClick={() => games.check(game.id)}>Find my mistakes</button>
          )}
          {games.checkFailed && <p className="note bad">The engine could not be loaded. Check your connection and try again.</p>}
        </div>
        {game.url && <p><a href={game.url} target="_blank" rel="noreferrer">Open on {game.site === 'lichess' ? 'Lichess' : 'chess.com'}</a></p>}
      </section>
    </main>
  );
}
