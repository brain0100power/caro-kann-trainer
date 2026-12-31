import { parsePgn, type RawGame } from './game';

type Fetch = typeof fetch;
export type ImportProblem =
  /** The site blocked the request, or there is no connection. The browser does not tell which. */
  | 'blocked'
  | 'unknown-player'
  | 'signed-out'
  | 'rate-limit'
  | 'unusable';

export interface Download {
  games: (RawGame | 'unreadable' | 'variant')[];
  problem: ImportProblem | null;
}

export interface DownloadOptions {
  player: string;
  /** Stop after about this many games. */
  max: number;
  request: Fetch;
  signal: AbortSignal;
  wait: (ms: number) => Promise<void>;
  onProgress: (games: number) => void;
}

const TIMEOUT = 60_000;
/** Letters, digits, "_" and "-", as both sites allow. Anything else could change the address. */
const isName = (name: string): boolean => /^[\w-]{2,40}$/.test(name);
const byStatus = (status: number): ImportProblem => (status === 404 || status === 410 ? 'unknown-player' : status === 429 ? 'rate-limit' : status === 401 ? 'signed-out' : status === 403 || status >= 500 ? 'blocked' : 'unusable');

/** Newest months first, one request at a time as chess.com asks. */
export async function downloadChessCom({ player, max, request, signal, wait, onProgress }: DownloadOptions): Promise<Download> {
  const games: Download['games'] = [];
  if (!isName(player)) return { games, problem: 'unknown-player' };
  const load = async (url: string): Promise<{ data: unknown } | ImportProblem> => {
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await request(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT)]) });
        if (response.ok) return { data: await response.json() };
        if (response.status !== 429 || attempt >= 3) return byStatus(response.status);
      } catch (e) {
        if (signal.aborted) throw e;
        return 'blocked';
      }
      await wait(20_000);
    }
  };
  const base = `https://api.chess.com/pub/player/${player.toLowerCase()}/games`;
  const list = await load(`${base}/archives`);
  if (typeof list === 'string') return { games, problem: list };
  const archives = (list.data as { archives?: unknown }).archives;
  if (!Array.isArray(archives)) return { games, problem: 'unusable' };
  for (const url of archives.filter((u): u is string => typeof u === 'string').reverse()) {
    const month = /\/(\d{4}\/\d{2})$/.exec(url)?.[1];
    if (!month) continue;
    const result = await load(`${base}/${month}`);
    if (typeof result === 'string') return { games, problem: result };
    const entries = (result.data as { games?: unknown }).games;
    if (!Array.isArray(entries)) return { games, problem: 'unusable' };
    for (const e of (entries as { pgn?: unknown; url?: unknown; rules?: unknown; time_class?: unknown; end_time?: unknown }[]).reverse()) {
      if (e.rules !== 'chess') games.push('variant');
      else {
        const game = typeof e.pgn === 'string' ? parsePgn(e.pgn) : 'unreadable';
        games.push(typeof game === 'string' ? game : { ...game, speed: typeof e.time_class === 'string' ? e.time_class : null, playedAt: typeof e.end_time === 'number' ? e.end_time * 1000 : game.playedAt });
      }
    }
    onProgress(games.length);
    if (games.length >= max) break;
    await wait(300);
  }
  return { games, problem: null };
}

/** Lichess delivers the games of a player as Black in one answer, newest first. */
export async function downloadLichess({ player, max, request, signal, onProgress, token }: DownloadOptions & { token: string | null }): Promise<Download> {
  const games: Download['games'] = [];
  if (!isName(player)) return { games, problem: 'unknown-player' };
  try {
    const query = new URLSearchParams({ color: 'black', max: String(max), pgnInJson: 'true', clocks: 'false', evals: 'false', opening: 'false' });
    const response = await request(`https://lichess.org/api/games/user/${player}?${query}`, {
      headers: { Accept: 'application/x-ndjson', ...(token !== null && { Authorization: `Bearer ${token}` }) },
      signal: AbortSignal.any([signal, AbortSignal.timeout(3 * TIMEOUT)]),
    });
    // Without a sign-in, Lichess has been seen to answer "not found" for existing players.
    if (!response.ok) return { games, problem: response.status === 404 && token === null ? 'signed-out' : byStatus(response.status) };
    for (const line of (await response.text()).split('\n').filter((l) => l.trim() !== '')) {
      const g = JSON.parse(line) as { pgn?: unknown; variant?: unknown; speed?: unknown; createdAt?: unknown };
      if (g.variant !== 'standard') games.push('variant');
      else {
        const game = typeof g.pgn === 'string' ? parsePgn(g.pgn) : 'unreadable';
        games.push(typeof game === 'string' ? game : { ...game, speed: typeof g.speed === 'string' ? g.speed : null, playedAt: typeof g.createdAt === 'number' ? g.createdAt : game.playedAt });
      }
    }
    onProgress(games.length);
    return { games, problem: null };
  } catch (e) {
    if (signal.aborted) throw e;
    return { games, problem: e instanceof SyntaxError ? 'unusable' : 'blocked' };
  }
}
