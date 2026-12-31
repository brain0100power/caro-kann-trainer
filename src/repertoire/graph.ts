import { type PlayedMove, START_FEN, playMove, positionKey, sideToMove } from '../chess/position';
import { describeEngineMove, type EngineMoves } from './engine';
import type { GraphNode, PositionSpec, RepertoireGraph, RepertoireSpec, VariationId } from './types';

export class RepertoireError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid repertoire:\n- ${problems.join('\n- ')}`);
    this.name = 'RepertoireError';
  }
}

const words = (line: string): string[] => line.split(' ').filter(Boolean);

/**
 * Builds the position graph and validates it. Move orders that reach the same
 * position share one node. Throws a RepertoireError listing every problem.
 */
export function buildGraph(spec: RepertoireSpec, engine: Readonly<Record<string, EngineMoves>> = {}): RepertoireGraph {
  const problems: string[] = [];
  const nodes = new Map<string, GraphNode>();
  const decisionsById = new Map<string, GraphNode>();
  const rootKey = positionKey(START_FEN);
  nodes.set(rootKey, { key: rootKey, fen: START_FEN, line: [], variation: 'sidelines', edges: [] });

  // Most lines share their first moves. Replaying each of them once makes the app start much faster.
  const replayed = new Map<string, { played: PlayedMove; key: string } | null>();
  const replay = (fen: string, san: string) => {
    const id = `${fen} ${san}`;
    let result = replayed.get(id);
    if (result === undefined) {
      const played = playMove(fen, san);
      result = played && { played, key: positionKey(played.fen) };
      replayed.set(id, result);
    }
    return result;
  };

  const addLine = (line: string[], variation: VariationId, context: string): GraphNode | null => {
    let node = nodes.get(rootKey)!;
    for (const [i, san] of line.entries()) {
      const result = replay(node.fen, san);
      if (!result) {
        problems.push(`${context}: illegal move ${san} (ply ${i + 1})`);
        return null;
      }
      const { played, key } = result;
      if (played.san !== san) problems.push(`${context}: write ${played.san} instead of ${san}`);
      if (!node.edges.some((e) => e.uci === played.uci)) {
        node.edges.push({ san: played.san, uci: played.uci, to: key });
      }
      let next = nodes.get(key);
      if (!next) {
        next = { key, fen: played.fen, line: line.slice(0, i + 1), variation, edges: [] };
        nodes.set(key, next);
      } else if (i + 1 < next.line.length) {
        next.line = line.slice(0, i + 1);
        next.fen = played.fen;
      }
      node = next;
    }
    return node;
  };

  for (const v of spec.variations) {
    for (const p of v.positions) {
      const node = addLine(words(p.after), v.id, p.id);
      if (!node) continue;
      if (sideToMove(node.fen) !== 'b') {
        problems.push(`${p.id}: Black is not to move`);
        continue;
      }
      if (decisionsById.has(p.id)) problems.push(`${p.id}: duplicate id`);
      if (node.decision) {
        problems.push(`${p.id}: same position as ${node.decision.id}; use "transpositions"`);
        continue;
      }
      node.decision = p;
      node.engine = engine[p.id];
      node.variation = v.id;
      decisionsById.set(p.id, node);
      addLine([...words(p.after), p.play], v.id, p.id);

      const accepted = [p.play, ...(p.also ?? []).map((a) => a.move)];
      const others = [...(p.outside ?? []), ...(p.mistakes ?? [])].map((m) => m.move);
      const listed = [...accepted, ...others];
      for (const san of listed) {
        const played = replay(node.fen, san)?.played;
        if (!played) problems.push(`${p.id}: illegal move ${san}`);
        else if (played.san !== san) problems.push(`${p.id}: write ${played.san} instead of ${san}`);
      }
      if (new Set(listed).size !== listed.length) {
        problems.push(`${p.id}: a move is listed twice`);
      }
      if (!p.why.trim()) problems.push(`${p.id}: missing explanation`);
    }
    addLine(words(v.start), v.id, `${v.id} start`);
    for (const t of v.transpositions ?? []) addLine(words(t), v.id, `${v.id} transposition "${t}"`);
  }

  for (const node of nodes.values()) {
    if (sideToMove(node.fen) !== 'b') continue;
    const line = node.line.join(' ');
    if (!node.decision) {
      problems.push(`no answer defined after "${line}"`);
      continue;
    }
    for (const e of node.edges) {
      if (e.san !== node.decision.play) {
        problems.push(`${node.decision.id}: a line continues with ${e.san}, but the repertoire plays ${node.decision.play}`);
      }
    }
  }

  // Every line is replayed from the root, so this can only fail if that changes.
  const seen = new Set<string>([rootKey]);
  const queue = [rootKey];
  for (let key = queue.pop(); key !== undefined; key = queue.pop()) {
    for (const e of nodes.get(key)!.edges) {
      if (!seen.has(e.to)) {
        seen.add(e.to);
        queue.push(e.to);
      }
    }
  }
  for (const node of nodes.values()) {
    if (!seen.has(node.key)) problems.push(`unreachable position after "${node.line.join(' ')}"`);
  }

  if (problems.length) throw new RepertoireError(problems);
  return { version: spec.version, rootKey, nodes, decisionsById, variations: spec.variations };
}

/** All moves the authors commented on, the repertoire move first. */
export const listedMoves = (d: PositionSpec): string[] => [d.play, ...[...(d.also ?? []), ...(d.outside ?? []), ...(d.mistakes ?? [])].map((m) => m.move)];

export type MoveVerdict =
  | { kind: 'preferred' }
  | { kind: 'accepted'; note: string }
  /** `byEngine`: not commented on by the authors, only rated by Stockfish. */
  | { kind: 'mistake'; note: string; byEngine?: true }
  /** Legal, but not part of the repertoire. Not an error in chess terms. */
  | { kind: 'outside'; note?: string };

export function judgeMove(node: GraphNode, san: string): MoveVerdict {
  const d = node.decision;
  if (d) {
    if (san === d.play) return { kind: 'preferred' };
    const also = d.also?.find((a) => a.move === san);
    if (also) return { kind: 'accepted', note: also.note };
    const mistake = d.mistakes?.find((m) => m.move === san);
    if (mistake) return { kind: 'mistake', note: mistake.note };
    const outside = d.outside?.find((m) => m.move === san);
    if (outside) return { kind: 'outside', note: outside.note };
    const rated = node.engine?.[san];
    if (rated) {
      const { mistake: bad, note } = describeEngineMove(rated, node.fen, d);
      return bad ? { kind: 'mistake', note, byEngine: true } : { kind: 'outside', note };
    }
  }
  return { kind: 'outside' };
}
