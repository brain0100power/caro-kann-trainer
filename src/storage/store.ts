import { openDB, type DBSchema } from 'idb';
import { DEFAULT_SETTINGS, normalizeSettings, type Settings } from '../settings/settings';
import { isAttempt, type Attempt } from '../training/attempts';
import type { SessionRecord } from '../training/session';

export interface Store {
  /** False when the browser refuses storage and progress ends with the page. */
  readonly persistent: boolean;
  /** Unreadable records are left in place and reported, not deleted. */
  loadAttempts(): Promise<{ attempts: Attempt[]; damaged: number }>;
  addAttempt(attempt: Attempt): Promise<void>;
  loadSessions(): Promise<SessionRecord[]>;
  saveSession(session: SessionRecord): Promise<void>;
  loadSettings(): Promise<Settings>;
  saveSettings(settings: Settings): Promise<void>;
}

interface Schema extends DBSchema {
  attempts: { key: string; value: Attempt; indexes: { 'by-position': string } };
  sessions: { key: string; value: SessionRecord };
  settings: { key: string; value: Settings };
}

export const DB_NAME = 'caro-kann-trainer';
export const DB_VERSION = 1;

export async function openStore(name = DB_NAME): Promise<Store> {
  const db = await openDB<Schema>(name, DB_VERSION, {
    // Add one `if (oldVersion < n)` block per version and never edit a released one.
    upgrade(database, oldVersion) {
      if (oldVersion < 1) {
        database.createObjectStore('attempts', { keyPath: 'id' }).createIndex('by-position', 'positionId');
        database.createObjectStore('sessions', { keyPath: 'id' });
        database.createObjectStore('settings');
      }
    },
    // Let a newer version of the app in another tab upgrade the database.
    blocking: (_current, _blocked, event) => (event.target as IDBDatabase).close(),
  });
  return {
    persistent: true,
    async loadAttempts() {
      const all: unknown[] = await db.getAll('attempts');
      const attempts = all.filter(isAttempt);
      return { attempts, damaged: all.length - attempts.length };
    },
    async addAttempt(attempt) {
      await db.add('attempts', attempt);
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
  };
}

/** Used when IndexedDB is unavailable, so that training still works. */
export function memoryStore(): Store {
  const attempts: Attempt[] = [];
  const sessions = new Map<string, SessionRecord>();
  let settings = DEFAULT_SETTINGS;
  return {
    persistent: false,
    loadAttempts: async () => ({ attempts: [...attempts], damaged: 0 }),
    addAttempt: async (a) => void attempts.push(a),
    loadSessions: async () => [...sessions.values()],
    saveSession: async (s) => void sessions.set(s.id, s),
    loadSettings: async () => settings,
    saveSettings: async (s) => void (settings = s),
  };
}
