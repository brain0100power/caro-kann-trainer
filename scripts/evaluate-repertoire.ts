/**
 * Checks accepted moves and listed mistakes with Stockfish and writes
 * docs/engine-evaluations.json. Scores are from Black's perspective.
 * Fixed node counts keep the result reproducible. Unchanged positions are
 * reused from the existing file, so routine runs take seconds.
 *
 * Usage: npm run evaluate:repertoire [-- nodes]
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { createInterface } from 'node:readline';
import { playMove } from '../src/chess/position';
import { buildGraph } from '../src/repertoire/graph';
import { repertoireSpec } from '../src/repertoire/index';
import type { PositionSpec } from '../src/repertoire/types';

const NODES = Number(process.argv[2] ?? 400_000);
const WORKERS = Math.max(1, Math.min(7, Math.floor(availableParallelism() / 2)));
const enginePath = createRequire(import.meta.url).resolve('stockfish/bin/stockfish-19-single.js');

interface Score {
  cp?: number;
  mate?: number;
  depth: number;
  pv: string[];
}
type Role = 'play' | 'also' | 'outside' | 'mistake';

interface Row {
  id: string;
  fen: string;
  best: { move: string; score: Score };
  moves: { move: string; role: Role; loss: number; score: Score }[];
}

const toCp = (s: Score): number => s.cp ?? (s.mate! > 0 ? 10_000 - s.mate! : -10_000 - s.mate!);

class Engine {
  private proc = spawn(process.execPath, [enginePath], { stdio: ['pipe', 'pipe', 'inherit'] });
  private onLine: (line: string) => void = () => {};
  constructor() {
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
  async search(fen: string, only?: string): Promise<{ uci: string; score: Score }> {
    let score: Score | undefined;
    await this.ask(['ucinewgame', 'isready'], 'readyok');
    const done = await this.ask(
      [`position fen ${fen}`, `go nodes ${NODES}${only ? ` searchmoves ${only}` : ''}`],
      'bestmove',
      (l) => {
        const m = /^info depth (\d+) .*?score (cp|mate) (-?\d+)(?! (?:lower|upper)bound).*? pv (.+)$/.exec(l);
        if (m && !/(lower|upper)bound/.test(l)) {
          score = { [m[2]!]: Number(m[3]), depth: Number(m[1]), pv: m[4]!.trim().split(' ').slice(0, 8) } as unknown as Score;
        }
      },
    );
    if (!score) throw new Error(`No score for ${fen}`);
    return { uci: done.split(' ')[1]!, score };
  }
  quit(): void {
    this.proc.stdin.end('quit\n');
  }
}

const graph = buildGraph(repertoireSpec);
const file = new URL('../docs/engine-evaluations.json', import.meta.url);
const previous = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { nodes: number; positions: Row[] }) : null;
const reusable = new Map(previous?.nodes === NODES ? previous.positions.map((r) => [r.id, r]) : []);

const listedMoves = (d: PositionSpec): { move: string; role: Role }[] => [
  { move: d.play, role: 'play' },
  ...(d.also ?? []).map((a) => ({ move: a.move, role: 'also' as const })),
  ...(d.outside ?? []).map((m) => ({ move: m.move, role: 'outside' as const })),
  ...(d.mistakes ?? []).map((m) => ({ move: m.move, role: 'mistake' as const })),
];

const rows: Row[] = [];
const queue = [...graph.decisionsById.values()].filter((node) => {
  const old = reusable.get(node.decision!.id);
  const same = (r: Row): boolean =>
    r.fen === node.key && JSON.stringify(r.moves.map(({ move, role }) => ({ move, role }))) === JSON.stringify(listedMoves(node.decision!));
  if (!old || !same(old)) return true;
  rows.push(old);
  return false;
});
const searched = queue.length;

await Promise.all(
  Array.from({ length: Math.min(WORKERS, queue.length) }, async () => {
    const engine = new Engine();
    await engine.init();
    for (let node = queue.shift(); node; node = queue.shift()) {
      const d = node.decision!;
      const root = await engine.search(node.fen);
      const scored = [];
      for (const l of listedMoves(d)) {
        const uci = playMove(node.fen, l.move)!.uci;
        scored.push({ ...l, score: uci === root.uci ? root.score : (await engine.search(node.fen, uci)).score });
      }
      const top = Math.max(toCp(root.score), ...scored.map((s) => toCp(s.score)));
      const from = root.uci.slice(0, 2);
      const best = playMove(node.fen, { from, to: root.uci.slice(2, 4), promotion: 'q' })!.san;
      rows.push({ id: d.id, fen: node.key, best: { move: best, score: root.score }, moves: scored.map((s) => ({ ...s, loss: top - toCp(s.score) })) });
    }
    engine.quit();
  }),
);

const order = [...graph.decisionsById.keys()];
rows.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
writeFileSync(
  file,
  `${JSON.stringify({ engine: 'Stockfish 19 (npm stockfish 19.0.2, single-threaded WASM)', nodes: NODES, repertoire: graph.version, positions: rows }, null, 1)}\n`,
);

const show = (s: Score): string => (s.cp !== undefined ? (s.cp / 100).toFixed(2) : `#${s.mate}`);
for (const r of rows) {
  for (const m of r.moves) {
    const suspicious = m.role === 'mistake' ? m.loss < 60 : m.role !== 'outside' && m.loss > (m.role === 'play' ? 30 : 45);
    if (suspicious || m.role === 'mistake') {
      console.log(`${suspicious ? '!' : ' '} ${r.id} ${m.role} ${m.move} ${show(m.score)} loss ${m.loss} (best ${r.best.move} ${show(r.best.score)}) d${m.score.depth} pv ${m.score.pv.join(' ')}`);
    }
  }
}
console.log(`${rows.length} positions, ${searched} searched now, at ${NODES} nodes per search`);
