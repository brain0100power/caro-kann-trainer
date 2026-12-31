import { useMemo, useRef, useState } from 'react';
import { isAborted, type UciEngine } from '../../engine/uci';
import { downloadChessCom, downloadLichess, type Download, type ImportProblem } from '../../games/download';
import { parsePgn, playersIn, splitPgn, type Game, type RawGame } from '../../games/game';
import { findMistakes, isOneOf, openGameMisses, reviewGame, selectGames, type GameReview, type Selection } from '../../games/review';
import type { RepertoireGraph } from '../../repertoire/types';
import type { Settings } from '../../settings/settings';
import type { Store } from '../../storage/store';
import type { Attempt } from '../../training/attempts';

export interface ReviewedGame { game: Game; review: GameReview }

export type ImportState =
  | { kind: 'idle' }
  | { kind: 'loading'; games: number }
  /** `added`: games that were not known before. */
  | { kind: 'done'; added: number; known: number; skipped: Selection['skipped']; problem: ImportProblem | null; site: 'chesscom' | 'lichess' | 'file' }
  /** The user has to say who they are in the file. */
  | { kind: 'who'; players: string[]; raw: (RawGame | 'unreadable' | 'variant')[] };

export interface Games {
  list: ReviewedGame[];
  /** Repertoire positions missed in games and still open, the most important first. */
  misses: string[];
  state: ImportState;
  download: (site: 'chesscom' | 'lichess', player: string, max: number) => void;
  readFile: (text: string, player: string | null) => void;
  choosePlayer: (player: string) => void;
  cancelImport: () => void;
  cancelCheck: () => void;
  clear: () => void;
  checking: { id: string; done: number; total: number } | null;
  /** Looks for mistakes after the opening. */
  check: (id: string) => void;
  checkFailed: boolean;
}

interface Options {
  store: Store;
  graph: RepertoireGraph;
  initial: Game[];
  attempts: readonly Attempt[];
  settings: Settings;
  token: string | null;
  now: () => number;
  engine: () => UciEngine;
  save: (work: Promise<void>) => void;
}

export function useGames({ store, graph, initial, attempts, settings, token, now, engine, save }: Options): Games {
  const [games, setGames] = useState(() => new Map(initial.map((g) => [g.id, g])));
  const [state, setState] = useState<ImportState>({ kind: 'idle' });
  const [checking, setChecking] = useState<Games['checking']>(null);
  const [checkFailed, setCheckFailed] = useState(false);
  const importing = useRef<AbortController | null>(null);
  const searching = useRef<AbortController | null>(null);
  /** The same as `games`, but current in functions that finish long after they were started. */
  const latest = useRef(games);
  const change = (next: Map<string, Game>) => {
    latest.current = next;
    setGames(next);
  };

  const list = useMemo(() => [...games.values()]
    .flatMap((game) => {
      const review = reviewGame(graph, game.moves);
      return review ? [{ game, review }] : [];
    })
    .sort((a, b) => (b.game.playedAt ?? 0) - (a.game.playedAt ?? 0)), [games, graph]);
  const misses = useMemo(() => openGameMisses(list, attempts).map((m) => m.positionId), [list, attempts]);

  const add = (raw: Download['games'], isUser: (name: string) => boolean, problem: ImportProblem | null, site: 'chesscom' | 'lichess' | 'file') => {
    const { games: found, skipped } = selectGames(graph, raw, isUser, now());
    // What is known stays as it is, because it may already have been checked.
    const fresh = found.filter((g) => !latest.current.has(g.id));
    if (fresh.length > 0) {
      change(new Map([...latest.current, ...fresh.map((g) => [g.id, g] as const)]));
      save(store.saveGames(fresh));
    }
    setState({ kind: 'done', added: fresh.length, known: found.length - fresh.length, skipped, problem, site });
  };

  const download: Games['download'] = (site, player, max) => {
    importing.current?.abort();
    const controller = new AbortController();
    importing.current = controller;
    setState({ kind: 'loading', games: 0 });
    const options = {
      player, max, signal: controller.signal,
      request: (...args: Parameters<typeof fetch>) => fetch(...args),
      wait: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
      onProgress: (n: number) => !controller.signal.aborted && setState({ kind: 'loading', games: n }),
    };
    (site === 'chesscom' ? downloadChessCom(options) : downloadLichess({ ...options, token }))
      .then((d) => !controller.signal.aborted && add(d.games, isOneOf([player]), d.problem, site))
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        console.error('The import failed', e);
        setState({ kind: 'done', added: 0, known: 0, skipped: { unreadable: 0, variant: 0, 'not-black': 0, 'other-opening': 0 }, problem: 'unusable', site });
      });
  };

  const readFile: Games['readFile'] = (text, player) => {
    importing.current?.abort();
    const raw = splitPgn(text).map(parsePgn);
    const readable = raw.filter((g) => typeof g !== 'string');
    const isUser = isOneOf(player ? [player] : [settings.names.chesscom, settings.names.lichess]);
    if (readable.length > 0 && !readable.some((g) => isUser(g.black) || isUser(g.white))) setState({ kind: 'who', players: playersIn(readable).slice(0, 5), raw });
    else add(raw, isUser, null, 'file');
  };

  const check: Games['check'] = (id) => {
    const entry = list.find((g) => g.game.id === id);
    if (!entry) return;
    searching.current?.abort();
    const controller = new AbortController();
    searching.current = controller;
    setCheckFailed(false);
    setChecking({ id, done: 0, total: 1 });
    findMistakes(graph, entry.game, entry.review, (fen, o) => engine().search(fen, o), {
      signal: controller.signal,
      onProgress: (done, total) => !controller.signal.aborted && setChecking({ id, done, total }),
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        const game = { ...entry.game, ...result };
        change(new Map(latest.current).set(id, game));
        save(store.saveGames([game]));
      })
      .catch((e: unknown) => {
        if (isAborted(e) || controller.signal.aborted) return;
        console.error('Checking the game failed', e);
        setCheckFailed(true);
      })
      .finally(() => !controller.signal.aborted && setChecking(null));
  };

  return {
    list, misses, state, download, readFile, checking, check, checkFailed,
    choosePlayer: (player) => state.kind === 'who' && add(state.raw, isOneOf([player]), null, 'file'),
    cancelImport: () => {
      importing.current?.abort();
      setState({ kind: 'idle' });
    },
    cancelCheck: () => {
      searching.current?.abort();
      setChecking(null);
    },
    clear: () => {
      importing.current?.abort();
      searching.current?.abort();
      setChecking(null);
      change(new Map());
      setState({ kind: 'idle' });
      save(store.deleteGames());
    },
  };
}
