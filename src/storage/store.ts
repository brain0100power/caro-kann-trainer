import { openDB, type DBSchema } from 'idb';
import { DEFAULT_SETTINGS, normalizeSettings, type Settings } from '../settings/settings';
import { isAttempt, type Attempt } from '../training/attempts';
import { isAccount, type Account } from '../opponent/lichess';
import { isStatistics, type Statistics } from '../opponent/statistics';
import { isSessionRecord, type SessionRecord } from '../training/session';
import { isPuzzleAttempt, type PuzzleAttempt } from '../punish/session';
import { isGame, type Game } from '../games/game';
import { additions, type UserData } from './backup';

export interface Store {
  /** False when the browser refuses storage and progress ends with the page. */
  readonly persistent: boolean;
  /** Unreadable records are left in place and reported, not deleted. */
  loadAttempts(): Promise<{ attempts: Attempt[]; damaged: number }>;
  /** Also clears the pending attempt. */
  addAttempt(attempt: Attempt): Promise<void>;
  /**
   * Keeps the result of an exercise that was missed but is still open. If the
   * page closes before it is finished, the next loadAttempts() adds it.
   */
  savePending(attempt: Attempt): Promise<void>;
  loadSessions(): Promise<SessionRecord[]>;
  saveSession(session: SessionRecord): Promise<void>;
  loadSettings(): Promise<Settings>;
  saveSettings(settings: Settings): Promise<void>;
  /** One entry per filter selection. Unreadable entries are left out and can be downloaded again. */
  loadStatistics(): Promise<Statistics[]>;
  saveStatistics(statistics: Statistics): Promise<void>;
  /** The Lichess sign-in. It is a secret: never export, log or display it. */
  loadAccount(): Promise<Account | null>;
  saveAccount(account: Account | null): Promise<void>;
  /** Results of the Punish mode and of exercises from own games. Kept apart from the repertoire. */
  loadPuzzleAttempts(): Promise<PuzzleAttempt[]>;
  addPuzzleAttempt(attempt: PuzzleAttempt): Promise<void>;
  loadGames(): Promise<Game[]>;
  /** Adds games, or replaces those with the same id. */
  saveGames(games: readonly Game[]): Promise<void>;
  deleteGames(): Promise<void>;
  /** Everything the user has done. Unlike loadAttempts, this leaves an unfinished exercise alone. */
  readUserData(): Promise<UserData>;
  /** Adds what is missing from a backup, all or nothing. Null keeps the settings. */
  restore(backup: UserData, settings: Settings | null): Promise<void>;
}

interface Schema extends DBSchema {
  attempts: { key: string; value: Attempt; indexes: { 'by-position': string } };
  sessions: { key: string; value: SessionRecord };
  settings: { key: string; value: Settings };
  pending: { key: string; value: Attempt };
  statistics: { key: string; value: Statistics };
  account: { key: string; value: Account };
  puzzles: { key: string; value: PuzzleAttempt };
  games: { key: string; value: Game };
}

export const DB_NAME = 'caro-kann-trainer';
export const DB_VERSION = 4;

/**
 * Ends a transaction at once. Otherwise the browser waits for the page after the
 * last request, and drops the data if the page is closed in that moment.
 */
async function commit(tx: { commit(): void; done: Promise<void> }, work: Promise<unknown>[]): Promise<void> {
  tx.commit();
  await Promise.all([...work, tx.done]);
}

export async function openStore(name = DB_NAME): Promise<Store> {
  const db = await openDB<Schema>(name, DB_VERSION, {
    // Add one `if (oldVersion < n)` block per version and never edit a released one.
    upgrade(database, oldVersion) {
      if (oldVersion < 1) {
        database.createObjectStore('attempts', { keyPath: 'id' }).createIndex('by-position', 'positionId');
        database.createObjectStore('sessions', { keyPath: 'id' });
        database.createObjectStore('settings');
      }
      if (oldVersion < 2) database.createObjectStore('pending');
      if (oldVersion < 3) {
        database.createObjectStore('statistics', { keyPath: 'key' });
        database.createObjectStore('account');
      }
      if (oldVersion < 4) {
        database.createObjectStore('puzzles', { keyPath: 'id' });
        database.createObjectStore('games', { keyPath: 'id' });
      }
    },
    // Let a newer version of the app in another tab upgrade the database.
    blocking: (_current, _blocked, event) => (event.target as IDBDatabase).close(),
  });
  return {
    persistent: true,
    async loadAttempts() {
      const tx = db.transaction(['attempts', 'pending'], 'readwrite');
      const pending: unknown = await tx.objectStore('pending').get('current');
      if (isAttempt(pending)) await tx.objectStore('attempts').put(pending);
      await tx.objectStore('pending').clear();
      await tx.done;
      const all: unknown[] = await db.getAll('attempts');
      const attempts = all.filter(isAttempt);
      return { attempts, damaged: all.length - attempts.length };
    },
    async addAttempt(attempt) {
      const tx = db.transaction(['attempts', 'pending'], 'readwrite');
      await commit(tx, [tx.objectStore('attempts').add(attempt), tx.objectStore('pending').clear()]);
    },
    async savePending(attempt) {
      const tx = db.transaction('pending', 'readwrite');
      await commit(tx, [tx.store.put(attempt, 'current')]);
    },
    loadSessions: () => db.getAll('sessions'),
    async saveSession(session) {
      const tx = db.transaction('sessions', 'readwrite');
      await commit(tx, [tx.store.put(session)]);
    },
    async loadSettings() {
      return normalizeSettings(await db.get('settings', 'current'));
    },
    async saveSettings(settings) {
      const tx = db.transaction('settings', 'readwrite');
      await commit(tx, [tx.store.put(settings, 'current')]);
    },
    async loadStatistics() {
      const all: unknown[] = await db.getAll('statistics');
      return all.filter(isStatistics);
    },
    async saveStatistics(statistics) {
      await db.put('statistics', statistics);
    },
    async loadAccount() {
      const account: unknown = await db.get('account', 'lichess');
      return isAccount(account) ? account : null;
    },
    async saveAccount(account) {
      await (account ? db.put('account', account, 'lichess') : db.delete('account', 'lichess'));
    },
    async loadPuzzleAttempts() {
      const all: unknown[] = await db.getAll('puzzles');
      return all.filter(isPuzzleAttempt);
    },
    async addPuzzleAttempt(attempt) {
      const tx = db.transaction('puzzles', 'readwrite');
      await commit(tx, [tx.store.add(attempt)]);
    },
    async loadGames() {
      const all: unknown[] = await db.getAll('games');
      return all.filter(isGame);
    },
    async saveGames(games) {
      const tx = db.transaction('games', 'readwrite');
      await commit(tx, games.map((g) => tx.store.put(g)));
    },
    async deleteGames() {
      await db.clear('games');
    },
    async readUserData() {
      const tx = db.transaction(['attempts', 'sessions', 'puzzles', 'games']);
      return readable(await Promise.all([tx.objectStore('attempts').getAll(), tx.objectStore('sessions').getAll(), tx.objectStore('puzzles').getAll(), tx.objectStore('games').getAll()]));
    },
    async restore(backup, settings) {
      const tx = db.transaction(['attempts', 'sessions', 'puzzles', 'games', 'settings'], 'readwrite');
      // Compared in the same transaction, so that nothing written in the meantime is replaced.
      const here = readable(await Promise.all([tx.objectStore('attempts').getAll(), tx.objectStore('sessions').getAll(), tx.objectStore('puzzles').getAll(), tx.objectStore('games').getAll()]));
      const data = additions(here, backup);
      const work: Promise<unknown>[] = [tx.done];
      try {
        for (const a of data.attempts) work.push(tx.objectStore('attempts').put(a));
        for (const s of data.sessions) work.push(tx.objectStore('sessions').put(s));
        for (const a of data.puzzleAttempts) work.push(tx.objectStore('puzzles').put(a));
        for (const g of data.games) work.push(tx.objectStore('games').put(g));
        if (settings) work.push(tx.objectStore('settings').put(settings, 'current'));
      } catch (e) {
        // An entry that cannot be stored would otherwise leave the earlier ones behind.
        tx.abort();
        await Promise.allSettled(work);
        throw e;
      }
      await Promise.all(work);
    },
  };
}

const readable = ([attempts, sessions, puzzles, games]: [unknown[], unknown[], unknown[], unknown[]]): UserData => ({
  attempts: attempts.filter(isAttempt),
  sessions: sessions.filter(isSessionRecord),
  puzzleAttempts: puzzles.filter(isPuzzleAttempt),
  games: games.filter(isGame),
});

/** Used when IndexedDB is unavailable, so that training still works. */
export function memoryStore(): Store {
  const attempts: Attempt[] = [];
  const sessions = new Map<string, SessionRecord>();
  const statistics = new Map<string, Statistics>();
  const puzzles: PuzzleAttempt[] = [];
  const games = new Map<string, Game>();
  let account: Account | null = null;
  let settings = DEFAULT_SETTINGS;
  const read = (): UserData => ({ attempts: [...attempts], sessions: [...sessions.values()], puzzleAttempts: [...puzzles], games: [...games.values()] });
  return {
    persistent: false,
    loadAttempts: async () => ({ attempts: [...attempts], damaged: 0 }),
    addAttempt: async (a) => void attempts.push(a),
    // Memory is lost together with the page, so there is nothing to recover.
    savePending: async () => {},
    loadSessions: async () => [...sessions.values()],
    saveSession: async (s) => void sessions.set(s.id, s),
    loadSettings: async () => settings,
    saveSettings: async (s) => void (settings = s),
    loadStatistics: async () => [...statistics.values()],
    saveStatistics: async (s) => void statistics.set(s.key, s),
    loadAccount: async () => account,
    saveAccount: async (a) => void (account = a),
    loadPuzzleAttempts: async () => [...puzzles],
    addPuzzleAttempt: async (a) => void puzzles.push(a),
    loadGames: async () => [...games.values()],
    saveGames: async (list) => list.forEach((g) => games.set(g.id, g)),
    deleteGames: async () => games.clear(),
    readUserData: async () => read(),
    restore: async (backup, next) => {
      const data = additions(read(), backup);
      attempts.push(...data.attempts);
      data.sessions.forEach((s) => sessions.set(s.id, s));
      puzzles.push(...data.puzzleAttempts);
      data.games.forEach((g) => games.set(g.id, g));
      if (next) settings = next;
    },
  };
}
