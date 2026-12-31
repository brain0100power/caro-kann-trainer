import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { LearnView } from './features/learn/LearnView';
import { ProgressView } from './features/progress/ProgressView';
import { SettingsView } from './features/settings/SettingsView';
import { TrainView, type Environment } from './features/train/TrainView';
import { encounterEstimates } from './learning/encounter';
import { replayAttempts } from './learning/memory';
import { planSession, type SessionRequest } from './learning/plan';
import { buildGraph } from './repertoire/graph';
import { repertoireSpec } from './repertoire/index';
import type { Settings } from './settings/settings';
import type { Store } from './storage/store';
import { withoutFuture, type Attempt } from './training/attempts';
import { hasEvidence, lookUp, showAnswer } from './training/exercise';
import { isFinished, startSession, stopSession, toAttempt, type Session } from './training/session';

const graph = buildGraph(repertoireSpec);
const encounter = encounterEstimates(graph);

const TABS = [
  ['train', 'Train'],
  ['learn', 'Learn'],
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
}

export function App({ store, initial, env }: { store: Store; initial: InitialData; env: Environment }) {
  const tab = useSyncExternalStore(subscribeHash, readTab);
  const [attempts, setAttempts] = useState(() => withoutFuture(initial.attempts, env.now()));
  const [future] = useState(initial.attempts.length - attempts.length);
  const [settings, setSettings] = useState(initial.settings);
  const [session, setSession] = useState<Session | null>(null);
  const [studyLine, setStudyLine] = useState<readonly string[]>([]);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    document.documentElement.style.colorScheme = settings.theme === 'system' ? 'light dark' : settings.theme;
  }, [settings.theme]);

  const save = (work: Promise<void>) => {
    work.catch((e: unknown) => {
      console.error('Saving failed', e);
      setSaveFailed(true);
    });
  };

  const memories = useMemo(() => replayAttempts(attempts), [attempts]);
  const planInput = { graph, memories, attempts, encounter, settings, now: env.now() };

  // Learn mode shows the answers, so opening it during an exercise is help.
  if (tab === 'learn' && session && lookUp(session.exercise) !== session.exercise) {
    setSession({ ...session, exercise: lookUp(session.exercise) });
  }

  // A miss counts even if the page is closed before the exercise ends.
  useEffect(() => {
    if (!session || !hasEvidence(session.exercise)) return;
    const missed = { ...session, exercise: showAnswer(session.exercise) };
    save(store.savePending(toAttempt(missed, `${session.id}-${session.index}`, env.now(), graph.version)));
  }, [session, store, env]);

  const record = (a: Attempt) => {
    setAttempts((all) => [...all, a]);
    save(store.addAttempt(a));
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
    const last = stop();
    const known = last ? [...attempts, last] : attempts;
    const now = env.now();
    const plan = planSession({ ...planInput, attempts: known, memories: replayAttempts(known), now }, request, env.random);
    const next = startSession(env.newId(), plan.positionIds, now, { mode: request.mode, limitMs: plan.limitMs });
    if (next) save(store.saveSession({ id: next.id, startedAt: now, finishedAt: null, planned: plan.positionIds.length, mode: request.mode }));
    setSession(next);
    window.location.hash = 'train';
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

      {!store.persistent && <p className="banner" role="alert">This browser does not allow storage. You can train, but progress is lost when you close the page.</p>}
      {saveFailed && <p className="banner" role="alert">The last change could not be saved. Reload the page before you continue, or progress may be lost.</p>}
      {initial.damaged > 0 && <p className="banner">{initial.damaged} stored {initial.damaged === 1 ? 'result was' : 'results were'} unreadable and ignored.</p>}

      {future > 0 && <p className="banner">{future} stored {future === 1 ? 'result is' : 'results are'} dated in the future and ignored until then. The clock of this device was probably wrong at the time.</p>}

      {tab === 'train' && (
        <TrainView
          graph={graph}
          settings={settings}
          attempts={attempts}
          planInput={planInput}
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
      {tab === 'learn' && <LearnView key={studyLine.join(' ')} graph={graph} initialLine={studyLine} initialOrientation={settings.orientation} />}
      {tab === 'progress' && (
        <ProgressView
          input={{ graph, attempts, memories, encounter, targetRetention: settings.retention / 100, selected: settings.variations, now: planInput.now }}
          onTrain={start}
          onStudy={study}
        />
      )}
      {tab === 'settings' && (
        <SettingsView
          settings={settings}
          variations={graph.variations}
          onChange={(s) => {
            setSettings(s);
            save(store.saveSettings(s));
          }}
        />
      )}
    </>
  );
}
