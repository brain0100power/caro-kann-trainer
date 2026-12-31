/**
 * Rates every legal Black move that the authors did not comment on, so that the
 * trainer can say something true about any move. Writes
 * src/repertoire/engine-moves.json. Unchanged positions are reused.
 *
 * Usage: npm run evaluate:moves [-- nodes]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { playMove } from '../src/chess/position';
import { buildGraph, listedMoves } from '../src/repertoire/graph';
import { repertoireSpec } from '../src/repertoire/index';
import type { EngineMoves } from '../src/repertoire/engine';
import { ENGINE_NAME, toCp, withEngines } from './engine';

const NODES = Number(process.argv[2] ?? 1_500_000);
/** From this loss on, the app shows how White takes advantage. */
const SHOW_LINE = 60;

const graph = buildGraph(repertoireSpec);
const file = new URL('../src/repertoire/engine-moves.json', import.meta.url);
interface Data { engine: string; nodes: number; positions: Record<string, EngineMoves> }
const old = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Data) : null;
const result: Data['positions'] = {};
const unlisted = (fen: string, id: string) => {
  const listed = listedMoves(graph.decisionsById.get(id)!.decision!);
  return new Chess(fen).moves().filter((san) => !listed.includes(san));
};

const queue = [...graph.decisionsById].filter(([id, node]) => {
  const known = old?.nodes === NODES ? old.positions[id] : undefined;
  if (!known || Object.keys(known).sort().join() !== unlisted(node.fen, id).sort().join()) return true;
  result[id] = known;
  return false;
});

await withEngines(queue, NODES, async (engine, [id, node]) => {
  const scores = await engine.search(node.fen, { count: 100 });
  const top = toCp(scores[0]!);
  const wanted = new Set(unlisted(node.fen, id));
  const moves: EngineMoves = {};
  for (const s of scores) {
    const sans: string[] = [];
    let fen = node.fen;
    for (const uci of s.pv.slice(0, 5)) {
      const p = playMove(fen, uci)!;
      sans.push(p.san);
      fen = p.fen;
    }
    if (!wanted.delete(sans[0]!)) continue;
    const loss = Math.min(999, top - toCp(s));
    moves[sans[0]!] = loss >= SHOW_LINE && sans.length > 1 ? [loss, sans.slice(1).join(' ')] : [loss];
  }
  if (wanted.size > 0) throw new Error(`${id}: no score for ${[...wanted].join(', ')}`);
  result[id] = moves;
});

const rows = [...graph.decisionsById.keys()].map((id) => `  ${JSON.stringify(id)}: ${JSON.stringify(result[id])}`);
writeFileSync(file, `{\n "engine": ${JSON.stringify(ENGINE_NAME)},\n "nodes": ${NODES},\n "positions": {\n${rows.join(',\n')}\n }\n}\n`);
console.log(`${rows.length} positions, ${queue.length} searched now, at ${NODES} nodes per position`);
