/**
 * Checks accepted moves and listed mistakes with Stockfish and writes
 * docs/engine-evaluations.json and, for the app, src/repertoire/balances.json.
 * Scores are from Black's perspective.
 * Fixed node counts keep the result reproducible. Unchanged positions are
 * reused from the existing file, so routine runs take seconds.
 *
 * Usage: npm run evaluate:repertoire [-- nodes]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { playMove } from '../src/chess/position';
import { buildGraph } from '../src/repertoire/graph';
import { repertoireSpec } from '../src/repertoire/index';
import type { PositionSpec } from '../src/repertoire/types';
import { ENGINE_NAME, toCp, withEngines, type Score } from './engine';

const NODES = Number(process.argv[2] ?? 400_000);

type Role = 'play' | 'also' | 'outside' | 'mistake';

interface Row {
  id: string;
  fen: string;
  best: { move: string; score: Score };
  moves: { move: string; role: Role; loss: number; score: Score }[];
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

await withEngines(queue, NODES, async (engine, node) => {
  const d = node.decision!;
  const [root] = await engine.search(node.fen);
  const scored = [];
  for (const l of listedMoves(d)) {
    const uci = playMove(node.fen, l.move)!.uci;
    scored.push({ ...l, score: uci === root!.pv[0] ? root! : (await engine.search(node.fen, { only: uci }))[0]! });
  }
  const top = Math.max(toCp(root!), ...scored.map((s) => toCp(s.score)));
  rows.push({ id: d.id, fen: node.key, best: { move: playMove(node.fen, root!.pv[0]!)!.san, score: root! }, moves: scored.map((s) => ({ ...s, loss: top - toCp(s.score) })) });
});

const order = [...graph.decisionsById.keys()];
rows.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
writeFileSync(
  file,
  `${JSON.stringify({ engine: ENGINE_NAME, nodes: NODES, repertoire: graph.version, positions: rows }, null, 1)}\n`,
);

// The app shows the balance of every repertoire position without running an engine.
const root = [...graph.nodes.values()].find((n) => n.key === graph.rootKey)!;
let start = 0;
await withEngines([root], NODES, async (engine) => void (start = -toCp((await engine.search(root.fen))[0]!)));
const balances = rows.map((r) => `  ${JSON.stringify(r.id)}: ${JSON.stringify([Math.max(...r.moves.map((m) => toCp(m.score)), toCp(r.best.score)), Object.fromEntries(r.moves.filter((m) => m.role === 'play' || m.role === 'also').map((m) => [m.move, toCp(m.score)]))])}`);
writeFileSync(new URL('../src/repertoire/balances.json', import.meta.url), `{\n "engine": ${JSON.stringify(ENGINE_NAME)},\n "nodes": ${NODES},\n "start": ${start},\n "positions": {\n${balances.join(',\n')}\n }\n}\n`);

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
