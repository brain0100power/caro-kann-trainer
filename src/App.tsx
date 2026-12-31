import { useEffect, useState, useSyncExternalStore } from 'react';
import { LearnView } from './features/learn/LearnView';
import { SettingsView } from './features/settings/SettingsView';
import { TrainView, type Environment } from './features/train/TrainView';
import { buildGraph } from './repertoire/graph';
import { repertoireSpec } from './repertoire/index';
import type { Settings } from './settings/settings';
import type { Store } from './storage/store';
import type { Attempt } from './training/attempts';
import type { Session } from './training/session';

const graph = buildGraph(repertoireSpec);

const TABS = [
  ['train', 'Train'],
  ['learn', 'Learn'],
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
  const [attempts, setAttempts] = useState(initial.attempts);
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

      {tab === 'train' && (
        <TrainView
          graph={graph}
          settings={settings}
          attempts={attempts}
          session={session}
          env={env}
          onSession={setSession}
          onAttempt={(a) => {
            setAttempts((all) => [...all, a]);
            save(store.addAttempt(a));
          }}
          onSaveSession={(r) => save(store.saveSession(r))}
          onStudy={(id) => {
            setStudyLine(graph.decisionsById.get(id)!.line);
            window.location.hash = 'learn';
          }}
        />
      )}
      {tab === 'learn' && <LearnView key={studyLine.join(' ')} graph={graph} initialLine={studyLine} initialOrientation={settings.orientation} />}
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
