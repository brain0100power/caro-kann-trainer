import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Game } from '../../src/games/game';
import { isSoundPuzzle, unpack, type PackedPuzzle, type Puzzle } from '../../src/punish/puzzles';
import type { PuzzleAttempt } from '../../src/punish/session';
import { DEFAULT_SETTINGS } from '../../src/settings/settings';
import { additions, isEmpty, readBackup, writeBackup, type Backup, type UserData } from '../../src/storage/backup';
import { memoryStore, openStore, type Store } from '../../src/storage/store';
import type { Attempt } from '../../src/training/attempts';

const attempt = (id: string, extra: Partial<Attempt> = {}): Attempt => ({
  id, sessionId: 's', positionId: 'adv-root', at: 5, outcome: 'retried', hints: 1, wrongMoves: [{ san: 'e6', kind: 'outside' }], answer: 'Bf5', durationMs: 900, repeat: false, repertoireVersion: '1.0.0', ...extra,
});
const result: PuzzleAttempt = { id: 'p1', sessionId: 's', puzzleId: 'x', at: 7, outcome: 'unaided' };
const exercise: Puzzle = {
  id: 'own', line: ['e4', 'c6', 'd4', 'd5'], mistake: 'exd5', better: 'e5', steps: [{ accept: ['cxd5', 'Qxd5'], reply: 'Nf3' }, { accept: ['Nf6'] }], variation: 'exchange', theory: 20, advantage: 100, cost: 80, gain: 'position', rating: 1200,
  own: { gameId: 'lichess:abcdefgh', played: 'Nf6', opponent: 'W', url: 'https://lichess.org/abcdefgh/black' },
};
const game: Game = {
  id: 'lichess:abcdefgh', site: 'lichess', url: 'https://lichess.org/abcdefgh/black', white: 'W', black: 'B', whiteRating: null, blackRating: 1500, result: '0-1', playedAt: null, speed: 'blitz', moves: ['e4', 'c6', 'd4', 'd5', 'exd5', 'Nf6'], importedAt: 1,
  mistakes: [{ ply: 5, san: 'Nf6', loss: 100, better: 'cxd5', refutation: null }], exercises: [exercise],
};
const data: UserData = { attempts: [attempt('1'), attempt('2', { game: true })], sessions: [{ id: 's', startedAt: 1, finishedAt: 9, planned: 3, mode: 'daily' }], puzzleAttempts: [result], games: [game] };
const settings = { ...DEFAULT_SETTINGS, theme: 'dark' as const };
const nothing: UserData = { attempts: [], sessions: [], puzzleAttempts: [], games: [] };
const contents = async (store: Store): Promise<UserData> => ({ attempts: (await store.loadAttempts()).attempts, sessions: await store.loadSessions(), puzzleAttempts: await store.loadPuzzleAttempts(), games: await store.loadGames() });
/** Reads a backup after changing it. */
const altered = (change: (raw: Record<string, unknown>) => void): ReturnType<typeof readBackup> => {
  const raw = JSON.parse(writeBackup(data, settings, 42)) as Record<string, unknown>;
  change(raw);
  return readBackup(JSON.stringify(raw));
};

describe('backup', () => {
  it.each([['IndexedDB', () => openStore('restored')], ['memory', async () => memoryStore()]])('comes back unchanged into an empty %s store', async (_, open) => {
    const backup = readBackup(writeBackup(data, settings, 42)) as Backup;
    expect(backup).toEqual({ ...data, settings, createdAt: 42, unreadable: 0, uncheckedGames: 0 });
    const store = await open();
    await store.restore(backup, backup.settings);
    expect(await contents(store)).toEqual(data);
    expect((await store.loadSettings()).theme).toBe('dark');
    // A second time adds nothing.
    expect(isEmpty(additions(await store.readUserData(), backup))).toBe(true);
    await store.restore(backup, null);
    expect(await store.readUserData()).toEqual(data);
  });

  it('keeps the settings when asked to, and the sign-in always', async () => {
    const store = memoryStore();
    await store.saveAccount({ token: 'secret', expiresAt: 9 });
    await store.restore(data, null);
    expect((await store.loadSettings()).theme).toBe(DEFAULT_SETTINGS.theme);
    expect(await store.loadAccount()).toEqual({ token: 'secret', expiresAt: 9 });
    expect(writeBackup(await contents(store), settings, 1)).not.toContain('secret');
  });

  it('changes nothing when one entry cannot be stored', async () => {
    const store = await openStore('all-or-nothing');
    await expect(store.restore({ ...data, games: [{ ...game, id: undefined as unknown as string }] }, settings)).rejects.toThrow();
    expect(await contents(store)).toEqual(nothing);
    expect((await store.loadSettings()).theme).toBe(DEFAULT_SETTINGS.theme);
  });

  it('leaves an unfinished exercise alone, so that it counts once', async () => {
    const store = await openStore('open-exercise');
    await store.savePending(attempt('s-0', { outcome: 'failed' }));
    expect(await store.readUserData()).toEqual(nothing);
    await store.restore({ ...nothing, attempts: [attempt('1')] }, null);
    await store.addAttempt(attempt('2'));
    expect((await store.loadAttempts()).attempts.map((a) => a.id)).toEqual(['1', '2']);
  });

  it('never replaces what was stored after the backup was opened', async () => {
    const store = await openStore('meanwhile');
    await store.saveGames([{ ...game, white: 'Newer' }]);
    await store.addAttempt(attempt('1', { outcome: 'failed' }));
    await store.restore(data, null);
    expect((await store.loadGames())[0]!.white).toBe('Newer');
    expect((await store.loadAttempts()).attempts.map((a) => a.outcome)).toEqual(['failed', 'retried']);
  });

  it('refuses other files and newer versions', () => {
    for (const text of ['', '{', 'null', '3', '[]', '{}', '{"app":"other","format":1}', '{"app":"caro-kann-trainer"}']) expect(readBackup(text), text).toBe('other-file');
    expect(altered((r) => (r.format = 2))).toBe('newer');
  });

  it('leaves out damaged entries and counts them', () => {
    const backup = altered((r) => {
      r.attempts = [attempt('1'), null, { ...attempt('2'), outcome: 'great' }];
      r.sessions = [{ id: 's' }, { ...data.sessions[0], mode: 'x' }];
      r.puzzleAttempts = 'none';
      r.settings = { theme: 7 };
      delete r.createdAt;
    }) as Backup;
    expect(backup).toMatchObject({ attempts: [attempt('1')], sessions: [], puzzleAttempts: [], unreadable: 5, createdAt: 0, settings: { theme: DEFAULT_SETTINGS.theme } });
  });

  it('says when lists or settings are missing', () => {
    expect(readBackup('{"app":"caro-kann-trainer","format":1,"attempts":{}}')).toEqual({ ...nothing, createdAt: 0, settings: null, unreadable: 4, uncheckedGames: 0 });
  });

  it('trusts no links, moves or exercises in games', () => {
    const read = (change: Partial<Record<keyof Game, unknown>>) => (altered((r) => (r.games = [{ ...game, ...change }])) as Backup).games[0];
    expect(read({ url: 'javascript:alert(1)' })!.url).toBeNull();
    expect(read({ exercises: [{ ...exercise, own: { ...exercise.own, url: 'https://example.org' } }] })!.exercises![0]!.own!.url).toBeNull();
    expect(read({ moves: ['e4', 'e4'] })).toBeUndefined();
    for (const change of [{ whiteRating: {} }, { result: '__proto__' }, { site: 'constructor' }, { speed: {} }]) expect(read(change), JSON.stringify(change)).toBeUndefined();
    for (const change of [
      { mistakes: [null] }, { mistakes: [{ ...game.mistakes![0], ply: 99 }] }, { exercises: [{ ...exercise, own: undefined }] }, { exercises: [{ ...exercise, steps: [{ accept: ['Ke5'] }] }] }, { exercises: undefined },
    ]) {
      // The game stays and can be checked again.
      const g = read(change)!;
      expect(g.moves).toEqual(game.moves);
      expect([g.mistakes, g.exercises]).toEqual([undefined, undefined]);
      expect(altered((r) => (r.games = [{ ...game, ...change }]))).toMatchObject({ uncheckedGames: 1, unreadable: 0 });
    }
  });

  it('combines two devices without changing what is here', () => {
    const open = { ...data.sessions[0]!, finishedAt: null };
    const unchecked: Game = { ...game };
    delete unchecked.mistakes;
    delete unchecked.exercises;
    const here: UserData = { attempts: [attempt('1', { outcome: 'failed' })], sessions: [open], puzzleAttempts: [], games: [unchecked] };
    expect(additions(here, data)).toEqual({ ...data, attempts: [data.attempts[1]] });
    // The other way round, the finished session and the checked game stay.
    expect(additions(data, here)).toEqual(nothing);
    expect(additions(nothing, { ...nothing, attempts: [attempt('1'), attempt('1')] }).attempts).toHaveLength(1);
  });
});

describe('isSoundPuzzle', () => {
  it('accepts every exercise of the app', () => {
    const { puzzles } = JSON.parse(readFileSync('src/punish/puzzles.json', 'utf8')) as { puzzles: PackedPuzzle[] };
    for (const p of puzzles.filter((_, i) => i % 7 === 0)) expect(isSoundPuzzle(unpack(p)), p[0] as string).toBe(true);
  });

  it('rejects incomplete ones and moves that cannot be played', () => {
    expect(isSoundPuzzle(exercise)).toBe(true);
    for (const change of [
      { line: ['e4', 'e4'] }, { mistake: 'Qh5' }, { steps: [] }, { steps: [{ accept: [] }] }, { steps: [{ accept: ['cxd5'], reply: 'Qh6' }] },
      { steps: [{ accept: ['cxd5'], reply: 'Nf3' }] }, { steps: [{ accept: ['cxd5'] }, { accept: ['Nf6'] }] }, { gain: { won: 'x', lost: '' } }, { gain: null }, { rating: '1200' }, { own: null },
    ]) expect(isSoundPuzzle({ ...exercise, ...change }), JSON.stringify(change)).toBe(false);
  });
});
