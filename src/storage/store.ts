import { openDB, type DBSchema } from 'idb';
import { DEFAULT_SETTINGS, normalizeSettings, type Settings } from '../settings/settings';
import { isAttempt, type Attempt } from '../training/attempts';
import { isAccount, type Account } from '../opponent/lichess';
import { isStatistics, type Statistics } from '../opponent/statistics';
import type { SessionRecord } from '../training/session';
import { isPuzzleAttempt, type PuzzleAttempt } from '../punish/session';
import { isGame, type Game } from '../games/game';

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
      await Promise.all([tx.objectStore('attempts').add(attempt), tx.objectStore('pending').clear(), tx.done]);
    },
    async savePending(attempt) {
      await db.put('pending', attempt, 'current');
    },
    loadSessions: () => db.getAll('sessions'),
    async saveSession(session) {
      await db.put('sessions', session);
    },
    async loadSettings() {
      return normalizeSettings(await db.get('settings', 'current'));
    },
    async saveSettings(settings) {
      await db.put('settings', settings, 'current');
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
      await db.add('puzzles', attempt);
    },
    async loadGames() {
      const all: unknown[] = await db.getAll('games');
      return all.filter(isGame);
    },
    async saveGames(games) {
      const tx = db.transaction('games', 'readwrite');
      await Promise.all([...games.map((g) => tx.store.put(g)), tx.done]);
    },
    async deleteGames() {
      await db.clear('games');
    },
  };
}

/** Used when IndexedDB is unavailable, so that training still works. */
export function memoryStore(): Store {
  const attempts: Attempt[] = [];
  const sessions = new Map<string, SessionRecord>();
  const statistics = new Map<string, Statistics>();
  const puzzles: PuzzleAttempt[] = [];
  const games = new Map<string, Game>();
  let account: Account | null = null;
  let settings = DEFAULT_SETTINGS;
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
  };
}
