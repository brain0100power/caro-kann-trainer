import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import knownMoves from 'virtual:known-moves';
import { remember } from './chess/known-moves';
import balanceData from './repertoire/balances.json';
import { knownBalances, type BalanceData } from './engine/balance';
import { GamesView } from './features/games/GamesView';
import { useGames } from './features/games/useGames';
import { LearnView } from './features/learn/LearnView';
import { MiddlegameView, type MiddlegameGame } from './features/middlegame/MiddlegameView';
import { PunishView, startPuzzles, type PuzzleSession } from './features/punish/PunishView';
import { ProgressView } from './features/progress/ProgressView';
import { SettingsView } from './features/settings/SettingsView';
import { TrainView, type Environment } from './features/train/TrainView';
import { useLichess } from './features/opponent/useLichess';
import { encounterChances } from './learning/encounter';
import { replayAttempts } from './learning/memory';
import { planSession, type SessionRequest } from './learning/plan';
import type { Game } from './games/game';
import { randomMiddlegame, type MiddlegameStart } from './middlegame/positions';
import type { Account, LoginResult } from './opponent/lichess';
import { MIN_GAMES } from './opponent/frequencies';
import { describeFilters, typicalRating, whiteNodes, type Statistics } from './opponent/statistics';
import { unpack, type PackedPuzzle, type Puzzle } from './punish/puzzles';
import { choosePuzzles, mistakeShare, solvedPuzzles, sourceKeys, type PuzzleAttempt } from './punish/session';
import type { VariationId } from './repertoire/types';
import type { EngineMoves } from './repertoire/engine';
import engineMoves from './repertoire/engine-moves.json';
import { buildGraph } from './repertoire/graph';
import { repertoireSpec } from './repertoire/index';
import type { Settings } from './settings/settings';
import type { Store } from './storage/store';
import { seeded } from './training/random';
import { gradeAnswers, type Grade } from './training/rewards';
import { withoutFuture, type Attempt } from './training/attempts';
import { hasEvidence, lookUp, showAnswer, type Outcome } from './training/exercise';
import { isFinished, startSession, stopSession, toAttempt, type Session } from './training/session';

const { play } = remember(knownMoves);
const graph = buildGraph(repertoireSpec, engineMoves.positions as unknown as Record<string, EngineMoves>, play);
const balances = knownBalances(graph, balanceData as unknown as BalanceData, play);
const sourceKey = sourceKeys();
/** Loaded when the first Punish session starts. */
const loadPuzzles = async (): Promise<Puzzle[]> => ((await import('./punish/puzzles.json')).default.puzzles as unknown as PackedPuzzle[]).map(unpack);

/** What the Train tab shows instead of its start page. */
type Activity = { kind: 'puzzles'; session: PuzzleSession } | { kind: 'middlegame'; game: MiddlegameGame };

const TABS = [
  ['train', 'Train'],
  ['learn', 'Learn'],
  ['games', 'Games'],
  ['progress', 'Progress'],
  ['settings', 'Settings'],
] as const;
type Tab = (typeof TABS)[number][0];

const subscribeHash = (notify: () => void) => {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
};
const readTab = (): Tab => TABS.find(([id]) => `#${id}` === window.location.hash)?.[0] ?? 'train';

export interface InitialData {
  attempts: Attempt[];
  damaged: number;
  settings: Settings;
  statistics: Statistics[];
  account: Account | null;
  puzzleAttempts: PuzzleAttempt[];
  games: Game[];
  restored: boolean;
  /** How a sign-in ended, if the page was opened by returning from Lichess. */
  login: LoginResult['kind'];
}

interface Props {
  store: Store;
  initial: InitialData;
  env: Environment;
  /** Loads everything from the store and starts again. */
  onRestored: () => Promise<void>;
}

export function App({ store, initial, env, onRestored }: Props) {
  const tab = useSyncExternalStore(subscribeHash, readTab);
  const [attempts, setAttempts] = useState(() => withoutFuture(initial.attempts, env.now()));
  const [future] = useState(initial.attempts.length - attempts.length);
  const [settings, setSettings] = useState(initial.settings);
  const [session, setSession] = useState<Session | null>(null);
  /** Fixes the random part of the next session, so that the start screen describes exactly what will start. */
  const [seed, setSeed] = useState(() => env.random() * 2 ** 32);
  const [studyLine, setStudyLine] = useState<readonly string[]>([]);
  const [saveFailed, setSaveFailed] = useState(false);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [puzzleAttempts, setPuzzleAttempts] = useState(initial.puzzleAttempts);
  const [puzzlesProblem, setPuzzlesProblem] = useState<'failed' | 'none' | null>(null);
  /** Number of the last thing that was started, to notice when loading exercises was overtaken. */
  const lastStart = useRef(0);
  const lastMiddlegame = useRef<string | null>(null);

  useEffect(() => {
    document.documentElement.style.colorScheme = settings.theme === 'system' ? 'light dark' : settings.theme;
  }, [settings.theme]);

  const save = useCallback((work: Promise<void>) => {
    work.catch((e: unknown) => {
      console.error('Saving failed', e);
      setSaveFailed(true);
    });
  }, []);

  const lichess = useLichess({ store, graph, filters: settings.filters, initial, now: env.now, save });
  const { statistics } = lichess;
  const encounter = useMemo(() => encounterChances(graph, statistics), [statistics]);
  const source = useMemo(() => {
    const nodes = whiteNodes(graph);
    const used = nodes.filter((n) => (statistics?.positions[n.key]?.total ?? 0) >= MIN_GAMES).length;
    return used > 0 ? { games: describeFilters(settings.filters), used, total: nodes.length } : null;
  }, [statistics, settings.filters]);

  const memories = useMemo(() => replayAttempts(attempts), [attempts]);
  const grades = useMemo(() => gradeAnswers(attempts), [attempts]);
  const games = useGames({ store, graph, initial: initial.games, attempts, settings, token: lichess.token, now: env.now, engine: env.engine, save });
  const solved = useMemo(() => solvedPuzzles(puzzleAttempts), [puzzleAttempts]);
  const openExercises = useMemo(() => games.list.flatMap((g) => g.game.exercises ?? []).filter((p) => !solved.has(p.id)), [games.list, solved]);
  const rating = typicalRating(settings.filters);
  const planInput = { gameMisses: games.misses, graph, memories, attempts, encounter, statistics, settings, now: env.now() };

  // Learn mode shows the answers, so opening it during an exercise is help.
  if (tab === 'learn' && session && lookUp(session.exercise) !== session.exercise) {
    setSession({ ...session, exercise: lookUp(session.exercise) });
  }

  // A miss counts even if the page is closed before the exercise ends.
  useEffect(() => {
    if (!session || !hasEvidence(session.exercise)) return;
    const missed = { ...session, exercise: showAnswer(session.exercise) };
    save(store.savePending(toAttempt(missed, `${session.id}-${session.index}`, env.now(), graph.version)));
  }, [session, store, env, save]);

  const changeSettings = (s: Settings) => {
    // Lets the user hear the chosen volume.
    if (s.sound !== settings.sound) env.playSound('clean', s.sound);
    setSettings(s);
    save(store.saveSettings(s));
  };
  const record = (a: Attempt): Grade => {
    setAttempts((all) => [...all, a]);
    save(store.addAttempt(a));
    return gradeAnswers([...attempts, a]).get(a.id)!;
  };
  const finish = (s: Session) =>
    save(store.saveSession({
      id: s.id,
      startedAt: s.startedAt,
      finishedAt: env.now(),
      planned: s.queue.filter((q) => !q.repeat).length + s.dropped,
      mode: s.mode,
    }));
  /** Ends a running session and returns the attempt that this added, if any. */
  const stop = (): Attempt | null => {
    if (!session || isFinished(session)) return null;
    const stopped = stopSession(session);
    setSession(stopped);
    finish(stopped);
    if (stopped.results.length === session.results.length) return null;
    const last = toAttempt({ ...session, exercise: stopped.exercise }, env.newId(), env.now(), graph.version);
    record(last);
    return last;
  };

  const start = (request: SessionRequest) => {
    lastStart.current++;
    setActivity(null);
    const last = stop();
    const known = last ? [...attempts, last] : attempts;
    const now = env.now();
    const plan = planSession({ ...planInput, attempts: known, memories: replayAttempts(known), now }, request, seeded(seed));
    setSeed(env.random() * 2 ** 32);
    const next = startSession(env.newId(), plan.items, now, { mode: request.mode, limitMs: plan.limitMs });
    if (next) save(store.saveSession({ id: next.id, startedAt: now, finishedAt: null, planned: plan.items.filter((i) => !i.repeat).length, mode: request.mode }));
    setSession(next);
    window.location.hash = 'train';
  };
  /** Leaves a running session of another kind first. */
  const begin = (next: Activity | null) => {
    lastStart.current++;
    stop();
    setSession(null);
    setActivity(next);
    window.location.hash = 'train';
  };
  const recordPuzzle = (sessionId: string, puzzleId: string, outcome: Outcome) => {
    const a = { id: env.newId(), sessionId, puzzleId, at: env.now(), outcome };
    setPuzzleAttempts((all) => [...all, a]);
    save(store.addPuzzleAttempt(a));
  };
  const beginPuzzles = (title: string, puzzles: Puzzle[]) => {
    const puzzleSession = startPuzzles(env.newId(), title, puzzles);
    setPuzzlesProblem(puzzleSession ? null : 'none');
    if (puzzleSession) begin({ kind: 'puzzles', session: puzzleSession });
  };
  const punish = (variation: VariationId | 'all') => {
    const started = ++lastStart.current;
    loadPuzzles().then(
      (puzzles) => started === lastStart.current && beginPuzzles('Punish', choosePuzzles({
        puzzles, attempts: puzzleAttempts, statistics, keyOf: sourceKey, rating, now: env.now(),
        variations: variation === 'all' ? settings.variations : [variation], count: settings.exercises,
      }, env.random)),
      (e: unknown) => {
        console.error('The exercises could not be loaded', e);
        setPuzzlesProblem('failed');
      },
    );
  };
  const middlegame = (choice: MiddlegameStart | 'random') => {
    const from = choice === 'random' ? randomMiddlegame(settings.variations, lastMiddlegame.current, env.random) : choice;
    lastMiddlegame.current = from.from;
    const node = graph.decisionsById.get(from.from)!;
    const line = [...node.line, node.decision!.play];
    begin({ kind: 'middlegame', game: { id: env.newId(), start: from, from: line.length, line } });
  };
  const study = (positionId: string) => {
    setStudyLine(graph.decisionsById.get(positionId)!.line);
    window.location.hash = 'learn';
  };

  return (
    <>
      <header className="app-header">
        <h1>Caro-Kann Trainer</h1>
        <nav aria-label="Main">
          {TABS.map(([id, label]) => (
            <a key={id} href={`#${id}`} aria-current={tab === id ? 'page' : undefined}>{label}</a>
          ))}
        </nav>
      </header>

      {initial.restored && <p className="banner" role="status">The backup was restored.</p>}
      {!store.persistent && <p className="banner" role="alert">This browser does not allow storage. You can train, but progress is lost when you close the page.</p>}
      {saveFailed && <p className="banner" role="alert">The last change could not be saved. Reload the page before you continue, or progress may be lost.</p>}
      {initial.damaged > 0 && <p className="banner">{initial.damaged} stored {initial.damaged === 1 ? 'result was' : 'results were'} unreadable and ignored.</p>}

      {future > 0 && <p className="banner">{future} stored {future === 1 ? 'result is' : 'results are'} dated in the future and ignored until then. The clock of this device was probably wrong at the time.</p>}

      {tab === 'train' && activity?.kind === 'puzzles' && (
        <PunishView
          key={activity.session.id}
          session={activity.session}
          settings={settings}
          balances={balances}
          shareOf={(p) => {
            const share = mistakeShare(p, statistics, sourceKey);
            return share ? { share, games: describeFilters(settings.filters) } : null;
          }}
          env={env}
          onSession={(s) => setActivity(s && { kind: 'puzzles', session: s })}
          onResult={(puzzleId, outcome) => recordPuzzle(activity.session.id, puzzleId, outcome)}
          onPlayOn={(line) => begin({ kind: 'middlegame', game: { id: env.newId(), start: null, from: line.length, line } })}
        />
      )}
      {tab === 'train' && activity?.kind === 'middlegame' && (
        <MiddlegameView key={activity.game.id} game={activity.game} settings={settings} balances={balances} elo={settings.engineElo ?? rating} env={env} onGame={(g) => setActivity(g && { kind: 'middlegame', game: g })} />
      )}
      {tab === 'games' && (
        <GamesView
          games={games} graph={graph} settings={settings} balances={balances} signedIn={lichess.signedIn} env={env} openExercises={openExercises}
          onSettings={changeSettings}
          onTrain={() => start({ mode: 'games' })}
          onExercises={(list) => beginPuzzles('My games', list.slice(0, settings.exercises))}
          onStudy={study}
          onRepertoireMove={() => session && setSession({ ...session, exercise: lookUp(session.exercise) })}
          onSolution={(id) => recordPuzzle('games', id, 'skipped')}
        />
      )}
      {tab === 'train' && !activity && (
        <TrainView
          graph={graph}
          settings={settings}
          balances={balances}
          rating={rating}
          grades={grades}
          puzzleAttempts={puzzleAttempts}
          puzzlesProblem={puzzlesProblem}
          onPunish={punish}
          onMiddlegame={middlegame}
          onSettings={changeSettings}
          attempts={attempts}
          planInput={planInput}
          seed={seed}
          source={source}
          session={session}
          env={env}
          onSession={setSession}
          onAttempt={record}
          onStart={start}
          onFinish={finish}
          onStop={stop}
          onStudy={study}
        />
      )}
      {tab === 'learn' && <LearnView key={studyLine.join(' ')} graph={graph} statistics={statistics} source={source} initialLine={studyLine} initialOrientation={settings.orientation} playSound={(name) => env.playSound(name, settings.sound)} balances={settings.showBalance ? balances : null} engine={env.engine} />}
      {tab === 'progress' && (
        <ProgressView
          input={{ graph, attempts, memories, encounter, targetRetention: settings.retention / 100, selected: settings.variations, now: planInput.now }}
          source={source}
          onTrain={start}
          onStudy={study}
        />
      )}
      {tab === 'settings' && (
        <SettingsView
          settings={settings}
          graph={graph}
          lichess={lichess}
          now={planInput.now}
          clock={env.now}
          onChange={changeSettings}
          backup={{
            read: () => store.readUserData(),
            restore: async (data, next) => {
              // If this fails, training simply goes on.
              await store.restore(data, next);
              // The app starts again, so everything that is still running has to end.
              stop();
              games.cancelImport();
              games.cancelCheck();
              lichess.cancel();
              await onRestored().catch((e: unknown) => {
                console.error('The restored data could not be loaded', e);
                window.location.reload();
              });
            },
          }}
        />
      )}
    </>
  );
}
