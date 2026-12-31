import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { createInterface } from 'node:readline';

const enginePath = createRequire(import.meta.url).resolve('stockfish/bin/stockfish-19-single.js');
export const ENGINE_NAME = 'Stockfish 19 (npm stockfish 19.0.2, single-threaded WASM)';

export interface Score {
  cp?: number;
  mate?: number;
  depth: number;
  pv: string[];
}

export const toCp = (s: Score): number => s.cp ?? (s.mate! > 0 ? 10_000 - s.mate! : -10_000 - s.mate!);

/** One Stockfish process. Fixed node counts keep the results reproducible. */
export class Engine {
  private proc = spawn(process.execPath, [enginePath], { stdio: ['pipe', 'pipe', 'inherit'] });
  private onLine: (line: string) => void = () => {};
  constructor(private nodes: number) {
    createInterface({ input: this.proc.stdout }).on('line', (l) => this.onLine(l));
  }
  private ask(commands: string[], until: string, each: (l: string) => void = () => {}): Promise<string> {
    return new Promise((resolve) => {
      this.onLine = (l) => {
        each(l);
        if (l.startsWith(until)) resolve(l);
      };
      for (const c of commands) this.proc.stdin.write(`${c}\n`);
    });
  }
  async init(): Promise<void> {
    await this.ask(['uci'], 'uciok');
    await this.ask(['setoption name Hash value 64', 'isready'], 'readyok');
  }
  /** Scores the best move, only the given move, or all moves with a `count` no lower than their number. Best first. */
  async search(fen: string, { count = 1, only }: { count?: number; only?: string } = {}): Promise<Score[]> {
    const scores = new Map<string, Score>();
    let latest: Score | undefined;
    await this.ask([`setoption name MultiPV value ${count}`, 'ucinewgame', 'isready'], 'readyok');
    await this.ask([`position fen ${fen}`, `go nodes ${this.nodes}${only ? ` searchmoves ${only}` : ''}`], 'bestmove', (l) => {
      const m = /^info depth (\d+) .*?score (cp|mate) (-?\d+) .*? pv (.+)$/.exec(l);
      if (!m || /(lower|upper)bound/.test(l)) return;
      const pv = m[4]!.trim().split(' ').slice(0, 8);
      // By move, not by rank: a move that changed its rank must not appear twice.
      latest = { [m[2]!]: Number(m[3]), depth: Number(m[1]), pv } as unknown as Score;
      scores.set(pv[0]!, latest);
    });
    if (!latest) throw new Error(`No score for ${fen}`);
    // With one line, moves that were best at a lower depth are outdated.
    if (count === 1) return [latest];
    return [...scores.values()].sort((a, b) => toCp(b) - toCp(a));
  }
  quit(): void {
    this.proc.stdin.end('quit\n');
  }
}

/** Handles all items with several engines, leaving half of the processor free. */
export async function withEngines<T>(items: readonly T[], nodes: number, work: (engine: Engine, item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  const workers = Math.max(1, Math.min(7, Math.floor(availableParallelism() / 2), queue.length));
  await Promise.all(
    Array.from({ length: workers }, async () => {
      const engine = new Engine(nodes);
      await engine.init();
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(engine, item);
      engine.quit();
    }),
  );
}
