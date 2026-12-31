import { Chess } from 'chess.js';
import type { Puzzle } from '../punish/puzzles';

export type Site = 'chess.com' | 'lichess' | 'file';

export interface Mistake {
  /** Number of moves played before it. */
  ply: number;
  san: string;
  /** In centipawns. */
  loss: number;
  better: string;
  /** How White takes advantage. */
  refutation: string | null;
}

/** A game in which the user played the Caro-Kann as Black. */
export interface Game {
  /** Contains the id that the site uses, so that importing twice adds nothing. */
  id: string;
  site: Site;
  url: string | null;
  white: string;
  black: string;
  whiteRating: number | null;
  blackRating: number | null;
  result: '1-0' | '0-1' | '1/2-1/2' | '*';
  /** Start or end of the game, depending on the site. Null when unknown. */
  playedAt: number | null;
  speed: string | null;
  /** SAN. */
  moves: string[];
  importedAt: number;
  /** Clear mistakes of the user after the opening. Missing until the engine has checked the game. */
  mistakes?: Mistake[];
  /** Exercises from those mistakes that have few good answers. */
  exercises?: Puzzle[];
}

const SITES: readonly unknown[] = ['chess.com', 'lichess', 'file'];
const RESULTS: readonly unknown[] = ['1-0', '0-1', '1/2-1/2'];

export function isGame(value: unknown): value is Game {
  const g = value as Partial<Game> | null;
  return (
    typeof g === 'object' && g !== null &&
    [g.id, g.white, g.black].every((s) => typeof s === 'string') &&
    SITES.includes(g.site) && (g.result === '*' || RESULTS.includes(g.result)) &&
    (g.url === null || typeof g.url === 'string') &&
    [g.playedAt, g.whiteRating, g.blackRating].every((n) => n === null || typeof n === 'number') &&
    (g.speed === null || typeof g.speed === 'string') &&
    typeof g.importedAt === 'number' &&
    Array.isArray(g.moves) && g.moves.every((m) => typeof m === 'string') &&
    [g.mistakes, g.exercises].every((list) => list === undefined || Array.isArray(list))
  );
}

/** A game as a site or a file delivers it, before it is checked. */
export type RawGame = Omit<Game, 'importedAt' | 'mistakes' | 'exercises'>;

export type Skipped = 'unreadable' | 'variant' | 'not-black' | 'other-opening';

const gameUrl = /https?:\/\/(?:www\.)?(?:lichess\.org\/([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?=\/(?:black|white)|[#?\s]|$)|chess\.com\/(?:[a-z-]+\/)*game\/(?:(live|daily|computer)\/)?(\d+))/;

/** Site and stable id from the address of a game. Only addresses of the two sites are accepted as links. */
export function identify(text: string): Pick<RawGame, 'id' | 'site' | 'url'> | null {
  const m = gameUrl.exec(text);
  if (!m) return null;
  if (m[1]) return { id: `lichess:${m[1]}`, site: 'lichess', url: `https://lichess.org/${m[1]}/black` };
  return { id: `chess.com:${m[3]}`, site: 'chess.com', url: `https://www.chess.com/game/${m[2] ?? 'live'}/${m[3]}` };
}

/** Splits a file into games. A new game starts with a header after moves. */
export function splitPgn(text: string): string[] {
  const games: string[] = [];
  let current: string[] = [];
  let inMoves = false;
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const header = /^\s*\[\w+\s+".*"\]\s*$/.test(line);
    if (header && inMoves) {
      games.push(current.join('\n'));
      current = [];
      inMoves = false;
    }
    if (!header && line.trim() !== '') inMoves = true;
    current.push(line);
  }
  if (inMoves) games.push(current.join('\n'));
  return games;
}

const rating = (text: string | undefined): number | null => (text && /^\d{3,4}$/.test(text) ? Number(text) : null);

function parseDate(headers: Record<string, string>): number | null {
  const date = /^(\d{4})[.-](\d{2})[.-](\d{2})$/.exec(headers.UTCDate ?? headers.Date ?? '');
  if (!date) return null;
  const time = /^\d{2}:\d{2}:\d{2}$/.test(headers.UTCTime ?? '') ? headers.UTCTime : '12:00:00';
  const at = Date.parse(`${date[1]}-${date[2]}-${date[3]}T${time}Z`);
  return Number.isFinite(at) ? at : null;
}

/** Short fingerprint for games without an address (FNV-1a, two passes). */
function fingerprint(text: string): string {
  const pass = (seed: number) => {
    let h = seed;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    return (h >>> 0).toString(36);
  };
  return pass(0x811c9dc5) + pass(0x1234567);
}

export function parsePgn(pgn: string): RawGame | 'unreadable' | 'variant' {
  const chess = new Chess();
  const header = (name: string) => new RegExp(`\\[${name}\\s+"([^"]*)"\\]`).exec(pgn)?.[1];
  const variant = header('Variant');
  if ((variant && !/^standard$/i.test(variant)) || header('SetUp') === '1' || header('FEN')) return 'variant';
  try {
    chess.loadPgn(pgn);
  } catch {
    return 'unreadable';
  }
  const moves = chess.history();
  const h = Object.fromEntries(Object.entries(chess.getHeaders()).filter(([, v]) => v !== '?')) as Record<string, string>;
  if (moves.length === 0 || !h.White || !h.Black) return 'unreadable';
  const found = identify([h.Link, h.Site, h.GameId ? `https://lichess.org/${h.GameId}` : ''].join(' '));
  return {
    ...(found ?? { id: `file:${fingerprint([h.White, h.Black, h.Date, h.Round, ...moves].join('|'))}`, site: 'file' as const, url: null }),
    white: h.White,
    black: h.Black,
    whiteRating: rating(h.WhiteElo),
    blackRating: rating(h.BlackElo),
    result: RESULTS.includes(h.Result) ? (h.Result as Game['result']) : '*',
    playedAt: parseDate(h),
    speed: null,
    moves,
  };
}

export const samePlayer = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Names in the files, the most frequent first. The user is usually the one in every game. */
export function playersIn(games: readonly RawGame[]): string[] {
  const count = new Map<string, { name: string; n: number }>();
  for (const name of games.flatMap((g) => [g.white, g.black])) {
    const key = name.trim().toLowerCase();
    count.set(key, { name: count.get(key)?.name ?? name, n: (count.get(key)?.n ?? 0) + 1 });
  }
  return [...count.values()].sort((a, b) => b.n - a.n).map((c) => c.name);
}
