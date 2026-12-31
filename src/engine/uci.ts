/** Connection to a Stockfish process: a web worker in the app, a child process in the scripts. */
export interface Transport {
  post: (command: string) => void;
  /** `onFail` is called when the engine cannot be loaded or crashes. */
  listen: (onLine: (line: string) => void, onFail: () => void) => void;
  close: () => void;
}

/** Seen from the side to move. Mate scores are kept apart from centipawns. */
export interface Score {
  cp?: number;
  /** Moves until mate. Negative: the side to move is mated. */
  mate?: number;
  depth: number;
  /** Moves in UCI notation. */
  pv: string[];
}

/** One number for comparisons. Never show it to the user when it stands for a mate. */
export const toCp = (s: Pick<Score, 'cp' | 'mate'>): number => s.cp ?? (s.mate! > 0 ? 10_000 - s.mate! : -10_000 - s.mate!);

export interface SearchOptions {
  nodes: number;
  /** Number of best moves to score. */
  count?: number;
  /** Score only this move (UCI notation). */
  only?: string;
  /** Plays about as well as a player of this rating. */
  elo?: number;
  depth?: number;
  signal?: AbortSignal;
  onUpdate?: (best: Score) => void;
}

export interface SearchResult {
  /** Best first. Empty when the game is over. */
  scores: Score[];
  /** The move that the engine plays. Differs from the best one when its strength is limited. */
  move: string | null;
  /** Scores in centipawns by depth and move, to see from which depth on a move looks bad. */
  history: Map<number, Map<string, number>>;
}

/** Limits of Stockfish's UCI_Elo option. */
export const ENGINE_ELO = [1320, 3190] as const;

/** The engine could not be loaded or has crashed. */
export class EngineError extends Error {}

export const aborted = (): DOMException => new DOMException('Cancelled', 'AbortError');
export const isAborted = (e: unknown): boolean => e instanceof DOMException && e.name === 'AbortError';

/**
 * Scores of the deepest depth at which all wanted moves were scored. Scores of
 * different depths must not be mixed: a move that looked good at a low depth
 * and then left the list of best moves would keep its outdated score.
 */
function lastComplete(byDepth: ReadonlyMap<number, ReadonlyMap<string, Score>>): Score[] {
  const full = Math.max(0, ...[...byDepth.values()].map((s) => s.size));
  const depth = Math.max(0, ...[...byDepth].filter(([, s]) => s.size === full).map(([d]) => d));
  return [...(byDepth.get(depth)?.values() ?? [])].sort((a, b) => toCp(b) - toCp(a));
}

/** Runs one search at a time. Later searches wait, and cancelled ones never deliver a result. */
export class UciEngine {
  private onLine: (line: string) => void = () => {};
  private onFail: () => void = () => {};
  private broken = false;
  private last: Promise<unknown>;

  constructor(private transport: Transport, hashMb = 16) {
    transport.listen(
      (l) => this.onLine(l),
      () => {
        this.broken = true;
        this.onFail();
      },
    );
    this.last = this.ask(['uci'], 'uciok').then(() => this.ask([`setoption name Hash value ${hashMb}`, 'isready'], 'readyok'));
    // Reported by every search; a warning about an unhandled rejection would add nothing.
    this.last.catch(() => {});
  }

  get failed(): boolean {
    return this.broken;
  }

  private ask(commands: string[], until: string, each: (l: string) => void = () => {}): Promise<string> {
    return new Promise((resolve, reject) => {
      this.onFail = () => reject(new EngineError('The engine is not available'));
      if (this.broken) return this.onFail();
      this.onLine = (l) => {
        each(l);
        if (l.startsWith(until)) resolve(l);
      };
      for (const c of commands) this.transport.post(c);
    });
  }

  search(fen: string, options: SearchOptions): Promise<SearchResult> {
    const job = this.last.then(() => this.run(fen, options));
    this.last = job.catch(() => {});
    return job;
  }

  private async run(fen: string, { nodes, count = 1, only, elo, depth, signal, onUpdate }: SearchOptions): Promise<SearchResult> {
    if (signal?.aborted) throw aborted();
    const byDepth = new Map<number, Map<string, Score>>();
    let best: Score | undefined;
    await this.ask(
      [
        `setoption name MultiPV value ${count}`,
        `setoption name UCI_LimitStrength value ${elo !== undefined}`,
        ...(elo !== undefined ? [`setoption name UCI_Elo value ${Math.min(ENGINE_ELO[1], Math.max(ENGINE_ELO[0], Math.round(elo)))}`] : []),
        'ucinewgame',
        'isready',
      ],
      'readyok',
    );
    const stop = () => this.transport.post('stop');
    signal?.addEventListener('abort', stop);
    const answer = await this.ask([`position fen ${fen}`, `go nodes ${nodes}${depth ? ` depth ${depth}` : ''}${only ? ` searchmoves ${only}` : ''}`], 'bestmove', (l) => {
      const m = /^info depth (\d+) .*?score (cp|mate) (-?\d+) .*? pv (.+)$/.exec(l);
      if (!m || /(lower|upper)bound/.test(l)) return;
      const score: Score = { ...(m[2] === 'cp' ? { cp: Number(m[3]) } : { mate: Number(m[3]) }), depth: Number(m[1]), pv: m[4]!.trim().split(' ') };
      const first = score.pv[0]!;
      // By move, not by rank: a move that changed its rank must not appear twice.
      if (!byDepth.has(score.depth)) byDepth.set(score.depth, new Map());
      byDepth.get(score.depth)!.set(first, score);
      if (count === 1 || !/ multipv ([2-9]|\d\d)/.test(l)) {
        best = score;
        if (!signal?.aborted) onUpdate?.(score);
      }
    });
    signal?.removeEventListener('abort', stop);
    if (signal?.aborted) throw aborted();
    const move = answer.split(' ')[1];
    return {
      scores: count === 1 ? (best ? [best] : []) : lastComplete(byDepth),
      move: !move || move === '(none)' ? null : move,
      history: new Map([...byDepth].map(([d, scores]) => [d, new Map([...scores].map(([move, s]) => [move, toCp(s)]))])),
    };
  }

  close(): void {
    this.transport.close();
  }
}
