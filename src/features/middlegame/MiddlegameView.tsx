import { useEffect, useEffectEvent, useState } from 'react';
import { Chess } from 'chess.js';
import { formatLine, positionKey, replayLine, sideToMove, type PlayedMove } from '../../chess/position';
import { GameBoard, MoveList } from '../../components/GameBoard';
import { MoveInput } from '../../components/MoveInput';
import { useReplay } from '../../components/replay';
import { pieceSound } from '../../components/sound';
import type { ShownBalance } from '../../components/useBalance';
import { balanceFrom, finalBalance, type Balance } from '../../engine/balance';
import { isAborted } from '../../engine/uci';
import { chooseMove, evaluate, isBlunder, lossOf, type Evaluation } from '../../middlegame/opponent';
import type { MiddlegameStart } from '../../middlegame/positions';
import type { Settings } from '../../settings/settings';
import type { Environment } from '../train/TrainView';

/** A game against the computer. Kept by the app, so that it survives a look at another tab. */
export interface MiddlegameGame {
  id: string;
  /** Null when the game goes on from a puzzle. */
  start: MiddlegameStart | null;
  /** Number of moves before the game. */
  from: number;
  line: string[];
}

interface Props {
  game: MiddlegameGame;
  settings: Settings;
  balances: ReadonlyMap<string, Balance>;
  /** Strength of the computer. */
  elo: number;
  env: Environment;
  onGame: (game: MiddlegameGame | null) => void;
}

const NODES = 200_000;
/** The computer answers no faster than this, so that its move can be followed. */
const ANSWER_MS = 600;

type Known = Evaluation & { balance: Balance };
interface Warning { ply: number; san: string; loss: number; better: string | null }

export function MiddlegameView({ game, settings, balances, elo, env, onGame }: Props) {
  const { line, start } = game;
  const [flipped, setFlipped] = useState(false);
  const [known, setKnown] = useState<ReadonlyMap<string, Known>>(new Map());
  const [warning, setWarning] = useState<Warning | null>(null);
  const [failed, setFailed] = useState(false);
  /** Moves up to a mistake that the user wants to play on with. */
  const [goOn, setGoOn] = useState<string | null>(null);
  const replay = useReplay(line, (move) => env.playSound(move ? pieceSound(move.san) : 'move', settings.sound));
  const orientation = flipped ? (settings.orientation === 'black' ? 'white' : 'black') : settings.orientation;
  const { fen } = replay.positions.at(-1)!;
  const chess = new Chess(fen);
  const over = chess.isGameOver();
  const blackToMove = sideToMove(fen) === 'b';
  const waiting = warning?.ply === line.length;

  const shownFen = replay.positions[replay.ply]!.fen;
  const key = positionKey(shownFen);
  const balance: ShownBalance = !settings.showBalance ? undefined : (finalBalance(shownFen) ?? known.get(key)?.balance ?? balances.get(key) ?? (failed ? 'unavailable' : null));

  const push = (san: string) => {
    env.playSound(pieceSound(san), settings.sound);
    onGame({ ...game, line: [...line, san] });
  };
  const lineKey = line.join(' ');
  /** One pass per position: evaluate it, check Black's last move, then answer for White. */
  const think = useEffectEvent(async (signal: AbortSignal, goOn: boolean) => {
    const search: Parameters<typeof chooseMove>[0] = (f, o) => env.engine().search(f, o);
    const look = async (f: string): Promise<Known> => {
      const old = known.get(positionKey(f));
      if (old) return old;
      const e = await evaluate(search, f, NODES, signal);
      const found = { ...e, balance: balanceFrom(e.mate !== undefined ? { mate: e.mate } : { cp: e.cp }, f) };
      setKnown((all) => new Map(all).set(positionKey(f), found));
      return found;
    };
    const began = env.now();
    if (blackToMove) {
      await look(fen);
      return;
    }
    if (line.length > game.from && !goOn) {
      const before = await look(replay.positions.at(-2)!.fen);
      const after = await look(fen);
      if (isBlunder(before, after)) {
        setWarning({ ply: line.length, san: line.at(-1)!, loss: lossOf(before, after), better: before.best });
        env.playSound('wrong', settings.sound);
        return;
      }
    }
    const uci = await chooseMove(search, fen, elo, env.random, signal);
    if (!uci) return;
    await new Promise((r) => setTimeout(r, Math.max(0, ANSWER_MS - (env.now() - began))));
    if (signal.aborted) return;
    const m = new Chess(fen).move(uci);
    push(m.san);
  });
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (over) return;
    const controller = new AbortController();
    Promise.resolve().then(() => think(controller.signal, goOn === lineKey)).then(
      () => !controller.signal.aborted && setFailed(false),
      (e: unknown) => {
        if (isAborted(e) || controller.signal.aborted) return;
        console.error('The engine failed', e);
        setFailed(true);
      },
    );
    return () => controller.abort();
  }, [lineKey, over, goOn, tries]);

  const play = (move: PlayedMove): boolean => {
    setWarning(null);
    push(move.san);
    return true;
  };
  /** Back to the last position in which Black was to move, or the one before it. */
  const takeBack = () => {
    let to = line.length - 1;
    while (to > game.from && sideToMove(replayLine(line.slice(0, to)).at(-1)!.fen) !== 'b') to--;
    setWarning(null);
    setGoOn(null);
    onGame({ ...game, line: line.slice(0, Math.max(game.from, to)) });
  };

  const result = chess.isCheckmate() ? (blackToMove ? 'Checkmate. The computer wins.' : 'Checkmate. You win!') : 'The game is a draw.';
  return (
    <main className="learn">
      <GameBoard
        replay={replay}
        orientation={orientation}
        balance={balance}
        disabled={over || !blackToMove}
        onMove={play}
        controls={<><button onClick={() => setFlipped(!flipped)}>Flip board</button><button onClick={() => onGame(null)}>End game</button></>}
      />
      <section className="panel">
        <h2>{start ? start.title : 'Play on'}</h2>
        <MoveList replay={replay} />
        <div role="status" data-testid="feedback">
          {over ? <p className="note good"><strong>{result}</strong></p>
            : failed ? <p className="note bad">The engine could not be loaded. Check your connection. <button onClick={() => { setFailed(false); setTries(tries + 1); }}>Try again</button></p>
            : waiting && warning ? (
              <p className="note bad">
                <strong>{formatLine([warning.san], line.length - 1)}</strong> is a mistake. It costs about {(warning.loss / 100).toFixed(1)} pawns.
                {warning.better && ` Stockfish prefers ${formatLine([warning.better], line.length - 1)}.`}
              </p>
            ) : <p className="note">{blackToMove ? 'Your move.' : 'The computer is thinking.'}</p>}
        </div>
        <div className="controls start">
          {waiting && <button className="primary" onClick={takeBack}>Take back</button>}
          {waiting && <button onClick={() => { setWarning(null); setGoOn(lineKey); }}>Play on</button>}
          {!waiting && <button disabled={line.length <= game.from || !blackToMove && !over || line.length === game.from + 1 && sideToMove(replay.positions[game.from]!.fen) === 'w'} onClick={takeBack}>Take back</button>}
        </div>
        {!over && !waiting && <MoveInput fen={fen} disabled={!blackToMove} onMove={play} />}
        {start && (
          <div className="explanation" data-testid="goals">
            <p>{start.structure}</p>
            <h3>Your plan</h3>
            <ul>{start.goals.map((g) => <li key={g}>{g}</li>)}</ul>
            <p><strong>Watch out:</strong> {start.watch}</p>
          </div>
        )}
        <p className="hint">The computer plays at roughly {elo}. The trainer stops you after a clear mistake.</p>
      </section>
    </main>
  );
}
