import { identify, isGame, type Game, type Mistake } from '../games/game';
import { replayLine } from '../chess/position';
import { isSoundPuzzle } from '../punish/puzzles';
import { isPuzzleAttempt, type PuzzleAttempt } from '../punish/session';
import { normalizeSettings, type Settings } from '../settings/settings';
import { isAttempt, type Attempt } from '../training/attempts';
import { isSessionRecord, type SessionRecord } from '../training/session';

/** What the user has done, without anything that can be downloaded again. Never contains the Lichess sign-in. */
export interface UserData {
  attempts: Attempt[];
  sessions: SessionRecord[];
  puzzleAttempts: PuzzleAttempt[];
  games: Game[];
}

export interface Backup extends UserData {
  createdAt: number;
  /** Null when the file has none. */
  settings: Settings | null;
  /** Entries, or whole lists, that were left out because they could not be read. */
  unreadable: number;
  /** Games that lost their list of mistakes because it could not be read. */
  uncheckedGames: number;
}

const APP = 'caro-kann-trainer';
/** Raise this when older versions of the app could misread the file. */
const FORMAT = 1;
/** Far more than years of training need. */
export const MAX_BACKUP_BYTES = 100_000_000;

export function writeBackup({ attempts, sessions, puzzleAttempts, games }: UserData, settings: Settings, now: number): string {
  return JSON.stringify({ app: APP, format: FORMAT, createdAt: now, settings, attempts, sessions, puzzleAttempts, games });
}

export type BackupProblem = 'other-file' | 'newer';

export function readBackup(text: string): Backup | BackupProblem {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return 'other-file';
  }
  if (typeof raw !== 'object' || raw === null || raw.app !== APP || typeof raw.format !== 'number') return 'other-file';
  if (raw.format > FORMAT) return 'newer';
  let unreadable = 0;
  const list = <T>(value: unknown, read: (v: unknown) => T | null): T[] => {
    if (!Array.isArray(value)) {
      unreadable++;
      return [];
    }
    return value.flatMap((v: unknown) => {
      const item = read(v);
      if (item === null) unreadable++;
      return item === null ? [] : [item];
    });
  };
  const only = <T>(is: (v: unknown) => v is T) => (v: unknown): T | null => (is(v) ? v : null);
  const attempts = list(raw.attempts, only(isAttempt));
  const sessions = list(raw.sessions, only(isSessionRecord));
  const puzzleAttempts = list(raw.puzzleAttempts, only(isPuzzleAttempt));
  const games = list(raw.games, readGame);
  const wasChecked = Array.isArray(raw.games) ? raw.games.filter((g: Partial<Game> | null) => g?.mistakes && games.some((x) => x.id === g.id && !x.mistakes)).length : 0;
  return {
    createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : 0,
    settings: typeof raw.settings === 'object' && raw.settings !== null ? normalizeSettings(raw.settings) : null,
    attempts,
    sessions,
    puzzleAttempts,
    games,
    unreadable,
    uncheckedGames: wasChecked,
  };
}

/** Games lead to links and to positions on the board, so they are checked more closely. */
function readGame(value: unknown): Game | null {
  if (!isGame(value) || replayLine(value.moves).length !== value.moves.length + 1) return null;
  const safe = (url: string | null) => (url === null ? null : (identify(url)?.url ?? null));
  const game: Game = { ...value, url: safe(value.url) };
  const checked = game.mistakes?.every((m: Mistake | null) => typeof m?.san === 'string' && typeof m.better === 'string' && Number.isInteger(m.ply) && m.ply >= 0 && m.ply < game.moves.length && Number.isFinite(m.loss) && (m.refutation === null || typeof m.refutation === 'string'))
    && game.exercises?.every((p) => isSoundPuzzle(p) && p.own !== undefined);
  // The engine can check the game again.
  if (!checked) {
    delete game.mistakes;
    delete game.exercises;
  } else game.exercises = game.exercises!.map((p) => ({ ...p, own: { ...p.own!, url: safe(p.own!.url) } }));
  return game;
}

/** What a backup adds. What is already here is never changed, except for games that only the backup has checked. */
export function additions(here: UserData, backup: UserData): UserData {
  const missing = <T extends { id: string }>(old: readonly T[], from: readonly T[], improves: (old: T, next: T) => boolean = () => false): T[] => {
    const known = new Map(old.map((x) => [x.id, x]));
    return [...new Map(from.map((x) => [x.id, x])).values()].filter((x) => !known.has(x.id) || improves(known.get(x.id)!, x));
  };
  return {
    attempts: missing(here.attempts, backup.attempts),
    sessions: missing(here.sessions, backup.sessions, (old, next) => old.finishedAt === null && next.finishedAt !== null),
    puzzleAttempts: missing(here.puzzleAttempts, backup.puzzleAttempts),
    games: missing(here.games, backup.games, (old, next) => !old.mistakes && !!next.mistakes),
  };
}

export const isEmpty = (d: UserData): boolean => d.attempts.length + d.sessions.length + d.puzzleAttempts.length + d.games.length === 0;
