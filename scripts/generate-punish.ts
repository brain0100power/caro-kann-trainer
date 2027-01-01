/**
 * Creates the exercises of the Punish mode: from positions of the repertoire,
 * and positions one move outside of it, White makes a mistake that a person
 * could make. Stockfish finds the mistakes and the way to punish them, and plays
 * every solution on until its goal is on the board. Writes
 * src/punish/puzzles.json. A full run takes about an hour.
 *
 * Results per position are kept in node_modules/.cache, so an interrupted or
 * repeated run only searches what is new.
 *
 * Usage: npm run generate:punish [-- number of positions, for a trial]
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { playMove, positionKey, replayLine } from '../src/chess/position';
import { settle, buildSolution, playOut, MIN_ADVANTAGE, type Search, type Solution } from '../src/punish/build';
import { pack, type Puzzle } from '../src/punish/puzzles';
import { estimateRating, naturalness } from '../src/punish/rating';
import { buildGraph } from '../src/repertoire/graph';
import { repertoireSpec } from '../src/repertoire/index';
import type { VariationId } from '../src/repertoire/types';
import { ENGINE_NAME, toCp, withEngines, type Engine, type Score } from './engine';

const PARENT_NODES = 500_000;
const SOLUTION_NODES = 200_000;
/** Smallest loss that counts as a mistake. */
const MIN_COST = 90;
/** A better position without winning material must be clearly better to be worth an exercise. */
const MIN_POSITIONAL = 150;
const PER_POSITION = 5;
/** Raise this when the rules below change, so that old results are not reused. */
const RULES = 2;
/** The same for the rules in playOut. */
const LINE_RULES = 5;
/** Every solution is confirmed by a separate, deeper search for the single best move. */
const CHECK_NODES = 700_000;

interface Source { fen: string; line: string[]; theory: number; variation: VariationId }
interface Result { key: string; puzzles: Puzzle[]; next: Source[] }

const graph = buildGraph(repertoireSpec);
const cacheDir = new URL('../node_modules/.cache/punish/', import.meta.url);
mkdirSync(cacheDir, { recursive: true });
const cacheFile = new URL(`rules-${RULES}.jsonl`, cacheDir);
const cache = new Map<string, Result>(
  existsSync(cacheFile) ? readFileSync(cacheFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Result).map((r) => [r.key, r]) : [],
);

/** All moves of White. Kept apart from the results, because it does not depend on the rules. */
const ratingsFile = new URL('moves.jsonl', cacheDir);
const ratings = new Map<string, Score[]>(
  existsSync(ratingsFile) ? readFileSync(ratingsFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as [string, Score[]]) : [],
);
async function rate(engine: Engine, fen: string): Promise<Score[]> {
  const key = `${PARENT_NODES} ${positionKey(fen)}`;
  let scores = ratings.get(key);
  if (!scores) {
    scores = await engine.search(fen, { count: 100 });
    appendFileSync(ratingsFile, `${JSON.stringify([key, scores])}\n`);
  }
  return scores;
}

async function examine(engine: Engine, source: Source): Promise<Result> {
  const { fen, line, theory, variation } = source;
  const inTheory = theory === line.length;
  const covered = new Set(graph.nodes.get(positionKey(fen))?.edges.map((e) => e.san));
  const scores = await rate(engine, fen);
  const top = toCp(scores[0]!);
  const better = playMove(fen, scores[0]!.pv[0]!)!.san;
  const fair = settle(fen, scores[0]!.pv);
  const moves = scores.map((s) => ({ move: playMove(fen, s.pv[0]!)!, score: toCp(s), pv: s.pv }));
  const search: Search = (f, o) => engine.full(f, { nodes: SOLUTION_NODES, ...o });

  const candidates = moves
    .filter((m) => !covered.has(m.move.san) && top - m.score >= MIN_COST && -m.score >= MIN_ADVANTAGE * 0.8)
    .map((m) => ({ ...m, natural: naturalness(fen, m.move.san) }))
    .filter((m) => m.natural >= 2)
    .sort((a, b) => b.natural - a.natural)
    .slice(0, 9);
  const found: { puzzle: Puzzle; natural: number; fen: string }[] = [];
  for (const m of candidates) {
    const solution = await buildSolution(search, fair, m.move.fen);
    if (!solution) continue;
    const { steps, gain, advantage } = solution;
    if (!isWorthwhile(solution)) continue;
    found.push({
      natural: m.natural,
      fen: m.move.fen,
      puzzle: { id: '', line, theory, mistake: m.move.san, better, variation, steps, gain, advantage: Math.min(advantage, 9999), cost: Math.min(top - m.score, 9999), rating: estimateRating(m.move.fen, solution) },
    });
  }
  // Variety: instructive ones first, and no more than two with the same answer.
  const puzzles: Puzzle[] = [];
  const isSimple = (p: Puzzle) => p.steps.length === 1 && p.steps[0]!.accept[0]!.includes('x');
  for (const { puzzle, fen: start } of found.sort((a, b) => Number(isSimple(a.puzzle)) - Number(isSimple(b.puzzle)) || b.natural - a.natural)) {
    const same = puzzles.filter((p) => p.steps[0]!.accept[0] === puzzle.steps[0]!.accept[0]).length;
    const simple = puzzles.filter(isSimple).length;
    if (puzzles.length >= PER_POSITION || same >= 2 || (isSimple(puzzle) && simple >= 2)) continue;
    const deep = (await engine.full(start, { nodes: CHECK_NODES })).scores[0]!;
    if (puzzle.steps[0]!.accept.includes(playMove(start, deep.pv[0]!)!.san) && toCp(deep) >= MIN_ADVANTAGE * 0.9) puzzles.push(puzzle);
    else rejected++;
  }

  // Reasonable moves that the repertoire does not cover lead to positions just outside of theory.
  const next: Source[] = [];
  if (inTheory) {
    for (const m of moves) {
      if (next.length >= 2) break;
      if (covered.has(m.move.san) || top - m.score > 80 || naturalness(fen, m.move.san) < 2 || !m.pv[1]) continue;
      const reply = playMove(m.move.fen, m.pv[1])!;
      if (graph.nodes.has(positionKey(m.move.fen)) || graph.nodes.has(positionKey(reply.fen))) continue;
      next.push({ fen: reply.fen, line: [...line, m.move.san, reply.san], theory, variation });
    }
  }
  return { key: positionKey(fen), puzzles, next };
}

const isWorthwhile = (p: Pick<Puzzle, 'gain' | 'advantage'>): boolean => p.advantage >= (p.gain === 'position' ? MIN_POSITIONAL : MIN_ADVANTAGE);

const limit = Number(process.argv[2] ?? Infinity);
const sources = [...graph.decisionsById.values()].map((node): Source => {
  const m = playMove(node.fen, node.decision!.play)!;
  return { fen: m.fen, line: [...node.line, m.san], theory: node.line.length + 1, variation: node.variation };
});
const all = new Map<string, Result>();
let searched = 0;
let rejected = 0;
const started = Date.now();
async function run(list: Source[]): Promise<Source[]> {
  const unique = [...new Map(list.map((s) => [positionKey(s.fen), s])).values()].filter((s) => !all.has(positionKey(s.fen)));
  for (const s of unique) {
    const known = cache.get(positionKey(s.fen));
    if (known) all.set(known.key, known);
  }
  const open = unique.filter((s) => !cache.has(positionKey(s.fen)));
  await withEngines(open, PARENT_NODES, async (engine, source) => {
    const result = await examine(engine, source);
    appendFileSync(cacheFile, `${JSON.stringify(result)}\n`);
    if (++searched % 20 === 0) console.log(`${searched} of ${open.length} positions searched, ${Math.round((Date.now() - started) / 1000)} s`);
    all.set(result.key, result);
  });
  return unique.flatMap((s) => all.get(positionKey(s.fen))!.next);
}
await run(await run(sources.slice(0, limit)));

const seen = new Set<string>();
const candidates = [...all.values()].flatMap((r) => r.puzzles).filter((p) => {
  // Different move orders can lead to the same position.
  const fen = [...p.line, p.mistake].reduce((f, san) => playMove(f, san)!.fen, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  const key = positionKey(fen);
  return !seen.has(key) && seen.add(key) && !graph.nodes.has(key) && isWorthwhile(p);
}).sort((a, b) => (a.line.join(' ') + a.mistake < b.line.join(' ') + b.mistake ? -1 : 1));
/** Lines that are played out until the goal is on the board. */
const linesFile = new URL(`lines-${RULES}-${LINE_RULES}.jsonl`, cacheDir);
const lines = new Map<string, Solution | null>(
  existsSync(linesFile) ? readFileSync(linesFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as [string, Solution | null]) : [],
);
const idOf = (p: Puzzle): string => [...p.line, p.mistake].join(' ');
let played = 0;
await withEngines(candidates.filter((p) => !lines.has(idOf(p))), SOLUTION_NODES, async (engine, p) => {
  const before = replayLine(p.line).at(-1)!.fen;
  const fair = settle(before, (await rate(engine, before))[0]!.pv);
  const line = await playOut((f, o) => engine.full(f, { nodes: SOLUTION_NODES, ...o }), before, fair, playMove(before, p.mistake)!.fen, { ...p, foundAt: 0 });
  lines.set(idOf(p), line);
  appendFileSync(linesFile, `${JSON.stringify([idOf(p), line])}\n`);
  if (++played % 100 === 0) console.log(`${played} lines played out, ${Math.round((Date.now() - started) / 1000)} s`);
});
const puzzles = candidates.flatMap((p) => {
  const line = lines.get(idOf(p));
  return line ? [{ ...p, steps: line.steps, gain: line.gain }] : [];
});
console.log(`${candidates.length - puzzles.length} exercises left out, because their goal does not show on the board in time.`);
writeFileSync(
  new URL('../src/punish/puzzles.json', import.meta.url),
  `{\n "engine": ${JSON.stringify(ENGINE_NAME)},\n "nodes": ${SOLUTION_NODES},\n "repertoire": ${JSON.stringify(graph.version)},\n "puzzles": [\n${puzzles.map((p) => `  ${JSON.stringify(pack(p))}`).join(',\n')}\n ]\n}\n`,
);
const levels = [1000, 1200, 1400, 1600, 1800, 2000, 9999].map((to, i, l) => `${l[i - 1] ?? 0}+: ${puzzles.filter((p) => p.rating < to && p.rating >= (l[i - 1] ?? 0)).length}`);
console.log(`${puzzles.length} exercises from ${all.size} positions, ${searched} searched now, ${rejected} solutions not confirmed. By rating: ${levels.join(', ')}`);
