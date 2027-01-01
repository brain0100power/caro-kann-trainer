import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { createInterface } from 'node:readline';
import { UciEngine, type Score, type SearchOptions, type SearchResult, type Transport } from '../src/engine/uci';

export { toCp, type Score } from '../src/engine/uci';

const enginePath = createRequire(import.meta.url).resolve('stockfish/bin/stockfish-19-single.js');
export const ENGINE_NAME = 'Stockfish 19 (npm stockfish 19.0.2, single-threaded WASM)';

function startProcess(): Transport {
  const proc = spawn(process.execPath, [enginePath], { stdio: ['pipe', 'pipe', 'inherit'] });
  return {
    post: (c) => void proc.stdin.write(`${c}\n`),
    listen: (onLine) => void createInterface({ input: proc.stdout }).on('line', onLine),
    close: () => void proc.stdin.end('quit\n'),
  };
}

/** One Stockfish process. Fixed node counts keep the results reproducible. */
export class Engine {
  private uci = new UciEngine(startProcess(), 64);
  constructor(private nodes: number) {}

  full(fen: string, options: Partial<SearchOptions> = {}): Promise<SearchResult> {
    return this.uci.search(fen, { nodes: this.nodes, ...options });
  }
  /** Scores the best move, only the given move, or all moves with a `count` no lower than their number. Best first. */
  async search(fen: string, options: { count?: number; only?: string } = {}): Promise<Score[]> {
    const { scores } = await this.full(fen, options);
    if (scores.length === 0) throw new Error(`No score for ${fen}`);
    return scores.map((s) => ({ ...s, pv: s.pv.slice(0, 8) }));
  }
  quit(): void {
    this.uci.close();
  }
}

/** Handles all items with several engines, leaving half of the processor free. */
export async function withEngines<T>(items: readonly T[], nodes: number, work: (engine: Engine, item: T) => Promise<void>): Promise<void> {
  if (items.length === 0) return;
  const queue = [...items];
  const workers = Math.max(1, Math.min(7, Math.floor(availableParallelism() / 2), queue.length));
  await Promise.all(
    Array.from({ length: workers }, async () => {
      const engine = new Engine(nodes);
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(engine, item);
      engine.quit();
    }),
  );
}
