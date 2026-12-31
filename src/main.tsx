import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { createPlayer } from './components/sound';
import { createEngineSource } from './engine/browser';
import { LOGIN_KEY, redirectUri } from './features/opponent/useLichess';
import { finishLogin, type LoginResult, type PendingLogin } from './opponent/lichess';
import { memoryStore, openStore, type Store } from './storage/store';
import './styles.css';

/** Reads the answer in the address after returning from Lichess, and removes it. */
async function returnFromLichess(): Promise<LoginResult> {
  const query = new URLSearchParams(window.location.search);
  if (!query.has('state')) return { kind: 'none' };
  window.history.replaceState(null, '', `${window.location.pathname}#settings`);
  let pending: PendingLogin | null = null;
  try {
    pending = JSON.parse(sessionStorage.getItem(LOGIN_KEY) ?? 'null') as PendingLogin | null;
    sessionStorage.removeItem(LOGIN_KEY);
  } catch {
    // Without the secrets the sign-in fails below.
  }
  return finishLogin(query, pending, redirectUri(), Date.now(), (...args) => fetch(...args));
}

async function load(store: Store) {
  const [{ attempts, damaged }, settings, statistics, account, puzzleAttempts, games] = await Promise.all([
    store.loadAttempts(), store.loadSettings(), store.loadStatistics(), store.loadAccount(), store.loadPuzzleAttempts(), store.loadGames(),
  ]);
  return { store, initial: { attempts, damaged, settings, statistics, account, puzzleAttempts, games } };
}

let login = await returnFromLichess();
const { store, initial } = await openStore()
  .then(load)
  .catch((e: unknown) => {
    console.error('IndexedDB is unavailable', e);
    return load(memoryStore());
  });
if (login.kind === 'success') {
  initial.account = login.account;
  await store.saveAccount(login.account).catch((e: unknown) => console.error('The sign-in could not be saved', e));
}
if (login.kind === 'none' && initial.account && initial.account.expiresAt <= Date.now()) {
  login = { kind: 'expired' };
  initial.account = null;
  await store.saveAccount(null).catch((e: unknown) => console.error('The old sign-in could not be removed', e));
}
const env = { now: () => Date.now(), random: Math.random, newId: () => crypto.randomUUID(), playSound: createPlayer(), engine: createEngineSource() };

const root = createRoot(document.getElementById('root')!);
/** A new key makes the app forget its state and begin with what was loaded. */
const start = (data: typeof initial, restarts: number) =>
  root.render(
    <StrictMode>
      <App
        key={restarts}
        store={store}
        initial={{ ...data, login: restarts === 0 ? login.kind : 'none', restored: restarts > 0 }}
        env={env}
        onRestored={async () => start((await load(store)).initial, restarts + 1)}
      />
    </StrictMode>,
  );
start(initial, 0);
