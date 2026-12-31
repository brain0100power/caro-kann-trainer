import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { describe, expect, it } from 'vitest';
import type { Game } from '../../src/games/game';
import { ALL_VARIATIONS, DEFAULT_SETTINGS, normalizeSettings } from '../../src/settings/settings';
import { DB_VERSION, memoryStore, openStore } from '../../src/storage/store';
import type { Attempt } from '../../src/training/attempts';

const attempt: Attempt = {
  id: '1', sessionId: 's', positionId: 'adv-root', at: 5, outcome: 'retried', hints: 1, wrongMoves: [{ san: 'e6', kind: 'outside' }], answer: 'Bf5', durationMs: 900, repeat: false, repertoireVersion: '1.0.0',
};
const game: Game = {
  id: 'lichess:a', site: 'lichess', url: null, white: 'W', black: 'B', whiteRating: null, blackRating: 1500, result: '0-1', playedAt: null, speed: null, moves: ['e4', 'c6'], importedAt: 1,
};
let n = 0;
const name = () => `test-${n++}`;

describe.each([
  ['IndexedDB', () => openStore(name())],
  ['memory', async () => memoryStore()],
])('%s store', (_, open) => {
  it('returns what was saved', async () => {
    const store = await open();
    await store.addAttempt(attempt);
    await store.saveSession({ id: 's', startedAt: 1, finishedAt: null, planned: 3 });
    await store.saveSession({ id: 's', startedAt: 1, finishedAt: 9, planned: 3 });
    await store.saveSettings({ ...DEFAULT_SETTINGS, theme: 'dark' });
    expect(await store.loadAttempts()).toEqual({ attempts: [attempt], damaged: 0 });
    expect(await store.loadSessions()).toEqual([{ id: 's', startedAt: 1, finishedAt: 9, planned: 3 }]);
    expect((await store.loadSettings()).theme).toBe('dark');
  });

  it('keeps statistics per selection, and the sign-in until it is removed', async () => {
    const store = await open();
    const entry = (key: string, total: number) => ({ key, positions: { k: { total, moves: { d4: total }, fetchedAt: 1 } } });
    await store.saveStatistics(entry('a', 1));
    await store.saveStatistics(entry('b', 2));
    await store.saveStatistics(entry('a', 3));
    expect(await store.loadStatistics()).toEqual([entry('a', 3), entry('b', 2)]);
    await store.saveAccount({ token: 't', expiresAt: 9 });
    expect(await store.loadAccount()).toEqual({ token: 't', expiresAt: 9 });
    await store.saveAccount(null);
    expect(await store.loadAccount()).toBeNull();
  });

  it('keeps games once each, and results of exercises', async () => {
    const store = await open();
    const other = { ...game, id: 'lichess:b' };
    await store.saveGames([game, other]);
    await store.saveGames([{ ...game, exercises: [] }]);
    expect(await store.loadGames()).toEqual([{ ...game, exercises: [] }, other]);
    const solved = { id: '1', sessionId: 's', puzzleId: 'p', at: 1, outcome: 'unaided' as const };
    await store.addPuzzleAttempt(solved);
    await store.deleteGames();
    expect(await store.loadGames()).toEqual([]);
    expect(await store.loadPuzzleAttempts()).toEqual([solved]);
    expect((await store.loadAttempts()).attempts).toEqual([]);
  });

  it('starts empty with default settings', async () => {
    const store = await open();
    expect(await store.loadAttempts()).toEqual({ attempts: [], damaged: 0 });
    expect(await store.loadSettings()).toEqual(DEFAULT_SETTINGS);
  });
});

describe('settings for the engine and the import', () => {
  it('are repaired one by one', () => {
    expect(normalizeSettings({ engineElo: 99_999 }).engineElo).toBe(3000);
    expect(normalizeSettings({ engineElo: 'strong' }).engineElo).toBeNull();
    expect(normalizeSettings({ names: { chesscom: 'Me', lichess: 7 } }).names).toEqual({ chesscom: 'Me', lichess: '' });
    expect(normalizeSettings({ names: null, showBalance: 'x' })).toMatchObject({ names: { chesscom: '', lichess: '' }, showBalance: true });
  });
});

describe('IndexedDB store', () => {
  it('keeps progress when it is opened again', async () => {
    const db = name();
    await (await openStore(db)).addAttempt(attempt);
    expect((await (await openStore(db)).loadAttempts()).attempts).toEqual([attempt]);
  });

  it('upgrades a version 1 database without losing anything', async () => {
    const db = name();
    const old = await openDB(db, 1, {
      upgrade(d) {
        d.createObjectStore('attempts', { keyPath: 'id' }).createIndex('by-position', 'positionId');
        d.createObjectStore('sessions', { keyPath: 'id' });
        d.createObjectStore('settings');
      },
    });
    const session = { id: 's', startedAt: 1, finishedAt: 9, planned: 3 };
    await old.put('attempts', attempt);
    await old.put('sessions', session);
    await old.put('settings', { ...DEFAULT_SETTINGS, theme: 'dark' }, 'current');
    old.close();
    const store = await openStore(db);
    expect(await store.loadAttempts()).toEqual({ attempts: [attempt], damaged: 0 });
    expect(await store.loadSessions()).toEqual([session]);
    expect((await store.loadSettings()).theme).toBe('dark');
    await store.savePending({ ...attempt, id: '2' });
    expect((await store.loadAttempts()).attempts).toHaveLength(2);
  });

  it('upgrades a version 2 database with an open exercise and older settings', async () => {
    const db = name();
    const old = await openDB(db, 2, {
      upgrade(d) {
        d.createObjectStore('attempts', { keyPath: 'id' }).createIndex('by-position', 'positionId');
        d.createObjectStore('sessions', { keyPath: 'id' });
        d.createObjectStore('settings');
        d.createObjectStore('pending');
      },
    });
    await old.put('attempts', attempt);
    await old.put('pending', { ...attempt, id: 's-1' }, 'current');
    await old.put('settings', { newPositions: 7, shares: { reviews: 50, fresh: 20, mistakes: 0 } }, 'current');
    old.close();
    const store = await openStore(db);
    expect((await store.loadAttempts()).attempts).toHaveLength(2);
    expect(await store.loadSettings()).toEqual({ ...DEFAULT_SETTINGS, newPositions: 7, shares: { reviews: 50, fresh: 20, simulation: 25, mistakes: 0 } });
    expect(await store.loadStatistics()).toEqual([]);
    expect(await store.loadAccount()).toBeNull();
  });

  it('upgrades a version 3 database, with progress, statistics and sign-in', async () => {
    const db = name();
    const old = await openDB(db, 3, {
      upgrade(d) {
        d.createObjectStore('attempts', { keyPath: 'id' }).createIndex('by-position', 'positionId');
        d.createObjectStore('sessions', { keyPath: 'id' });
        d.createObjectStore('settings');
        d.createObjectStore('pending');
        d.createObjectStore('statistics', { keyPath: 'key' });
        d.createObjectStore('account');
      },
    });
    const statistics = { key: 'a', positions: { k: { total: 5, moves: { d4: 5 }, fetchedAt: 1 } } };
    await old.put('attempts', attempt);
    await old.put('statistics', statistics);
    await old.put('account', { token: 't', expiresAt: 9 }, 'lichess');
    old.close();
    const store = await openStore(db);
    expect(await store.loadAttempts()).toEqual({ attempts: [attempt], damaged: 0 });
    expect(await store.loadStatistics()).toEqual([statistics]);
    expect(await store.loadAccount()).toEqual({ token: 't', expiresAt: 9 });
    await store.saveGames([game]);
    expect(await store.loadGames()).toEqual([game]);
    expect(await store.loadPuzzleAttempts()).toEqual([]);
  });

  it('leaves out games and results that cannot be read', async () => {
    const db = name();
    await (await openStore(db)).saveGames([game]);
    const raw = await openDB(db, DB_VERSION);
    await raw.put('games', { id: 'broken' });
    await raw.put('puzzles', { id: 'broken', at: 'x' });
    raw.close();
    const store = await openStore(db);
    expect(await store.loadGames()).toEqual([game]);
    expect(await store.loadPuzzleAttempts()).toEqual([]);
  });

  it('adds a pending miss when the page was closed, but only once', async () => {
    const db = name();
    const missed = { ...attempt, id: 's-0', outcome: 'failed' as const };
    await (await openStore(db)).savePending(missed);
    const store = await openStore(db);
    expect((await store.loadAttempts()).attempts).toEqual([missed]);
    expect((await store.loadAttempts()).attempts).toEqual([missed]);
  });

  it('forgets the pending miss when the exercise is finished', async () => {
    const store = await openStore(name());
    await store.savePending({ ...attempt, id: 's-0', outcome: 'failed' });
    await store.addAttempt(attempt);
    expect((await store.loadAttempts()).attempts).toEqual([attempt]);
  });

  it('never overwrites an attempt', async () => {
    const store = await openStore(name());
    await store.addAttempt(attempt);
    await expect(store.addAttempt({ ...attempt, outcome: 'unaided' })).rejects.toThrow();
    expect((await store.loadAttempts()).attempts).toEqual([attempt]);
  });

  it('reports damaged records, keeps them, and repairs damaged settings', async () => {
    const db = name();
    const store = await openStore(db);
    await store.addAttempt(attempt);
    const raw = await openDB(db, DB_VERSION);
    await raw.put('attempts', { id: 'x', outcome: 'perfect' });
    await raw.put('statistics', { key: 'x', positions: { k: { total: 'many' } } });
    await raw.put('account', { token: 5 }, 'lichess');
    expect(await store.loadStatistics()).toEqual([]);
    expect(await store.loadAccount()).toBeNull();
    await raw.put('settings', { exercises: 'many', theme: 'dark' }, 'current');
    expect(await store.loadAttempts()).toEqual({ attempts: [attempt], damaged: 1 });
    expect(await raw.count('attempts')).toBe(2);
    expect(await store.loadSettings()).toEqual({ ...DEFAULT_SETTINGS, theme: 'dark' });
  });
});

describe('normalizeSettings', () => {
  it.each([undefined, null, 'x', 3, []])('falls back to defaults for %s', (v) => expect(normalizeSettings(v)).toEqual(DEFAULT_SETTINGS));

  it('limits numbers', () => {
    expect(normalizeSettings({ exercises: 999, newPositions: -4, sessionMinutes: 1, retention: 100 })).toMatchObject({ exercises: 50, newPositions: 0, sessionMinutes: 5, retention: 95 });
    expect(normalizeSettings({ exercises: NaN })).toMatchObject({ exercises: DEFAULT_SETTINGS.exercises });
  });

  it('keeps settings saved before Milestone 3 and adds the new ones', () => {
    const old = { exercises: 20, newPositions: 8, variations: ['panov'], retries: 'none', repeatMissed: false, maxHint: 1, orientation: 'white', theme: 'dark' };
    expect(normalizeSettings(old)).toEqual({ ...DEFAULT_SETTINGS, ...old });
  });

  it('accepts a part with weight 0, but not all of them', () => {
    expect(normalizeSettings({ shares: { reviews: 0, fresh: 5 } }).shares).toEqual({ ...DEFAULT_SETTINGS.shares, reviews: 0, fresh: 5 });
    expect(normalizeSettings({ shares: { reviews: 0, fresh: 0, simulation: 0, mistakes: 0 } }).shares).toEqual(DEFAULT_SETTINGS.shares);
  });

  it('repairs impossible opponent filters', () => {
    expect(normalizeSettings({ filters: { database: 'x', ratingFrom: 2000, ratingTo: 1200, speeds: [] } }).filters).toEqual({ database: 'lichess', ratingFrom: 2000, ratingTo: 2000, speeds: ['blitz', 'rapid'] });
    expect(normalizeSettings({ filters: { ratingFrom: 1500, speeds: ['rapid', 'chess'] }, style: 'random' })).toMatchObject({ filters: { ratingFrom: 1400, speeds: ['rapid'] }, style: 'realistic' });
  });

  it('drops unknown variations and never leaves none', () => {
    expect(normalizeSettings({ variations: ['panov', 'sicilian'] }).variations).toEqual(['panov']);
    expect(normalizeSettings({ variations: [] }).variations).toEqual(ALL_VARIATIONS);
  });
});
