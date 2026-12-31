import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { describe, expect, it } from 'vitest';
import { ALL_VARIATIONS, DEFAULT_SETTINGS, normalizeSettings } from '../../src/settings/settings';
import { DB_VERSION, memoryStore, openStore } from '../../src/storage/store';
import type { Attempt } from '../../src/training/attempts';

const attempt: Attempt = {
  id: '1', sessionId: 's', positionId: 'adv-root', at: 5, outcome: 'retried', hints: 1, wrongMoves: [{ san: 'e6', kind: 'outside' }], answer: 'Bf5', durationMs: 900, repeat: false, repertoireVersion: '1.0.0',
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

  it('starts empty with default settings', async () => {
    const store = await open();
    expect(await store.loadAttempts()).toEqual({ attempts: [], damaged: 0 });
    expect(await store.loadSettings()).toEqual(DEFAULT_SETTINGS);
  });
});

describe('IndexedDB store', () => {
  it('keeps progress when it is opened again', async () => {
    const db = name();
    await (await openStore(db)).addAttempt(attempt);
    expect((await (await openStore(db)).loadAttempts()).attempts).toEqual([attempt]);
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
    await raw.put('settings', { exercises: 'many', theme: 'dark' }, 'current');
    expect(await store.loadAttempts()).toEqual({ attempts: [attempt], damaged: 1 });
    expect(await raw.count('attempts')).toBe(2);
    expect(await store.loadSettings()).toEqual({ ...DEFAULT_SETTINGS, theme: 'dark' });
  });
});

describe('normalizeSettings', () => {
  it.each([undefined, null, 'x', 3, []])('falls back to defaults for %s', (v) => expect(normalizeSettings(v)).toEqual(DEFAULT_SETTINGS));

  it('limits numbers and keeps new positions within the session', () => {
    expect(normalizeSettings({ exercises: 999, newPositions: -4 })).toMatchObject({ exercises: 50, newPositions: 0 });
    expect(normalizeSettings({ exercises: 6, newPositions: 20 })).toMatchObject({ exercises: 6, newPositions: 6 });
    expect(normalizeSettings({ exercises: NaN })).toMatchObject({ exercises: DEFAULT_SETTINGS.exercises });
  });

  it('drops unknown variations and never leaves none', () => {
    expect(normalizeSettings({ variations: ['panov', 'sicilian'] }).variations).toEqual(['panov']);
    expect(normalizeSettings({ variations: [] }).variations).toEqual(ALL_VARIATIONS);
  });
});
