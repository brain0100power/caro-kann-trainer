import type { GraphEdge, GraphNode, RepertoireGraph } from '../repertoire/types';
import { sideToMove } from '../chess/position';
import { FREQUENCY_WEIGHT, whiteFrequencies } from '../repertoire/frequency';

/** Relative weight of one of White's moves. Only the ratio between siblings matters. */
export type WhiteWeight = (node: GraphNode, edge: GraphEdge) => number;

export const editorialWeight: WhiteWeight = (node, edge) =>
  FREQUENCY_WEIGHT[whiteFrequencies[node.line.join(' ')]?.[edge.san] ?? 'occasional'];

/**
 * Estimated chance that a game reaches each decision, given that White stays
 * within the covered moves and Black follows the repertoire. Different move
 * orders to the same position add up.
 */
export function encounterEstimates(graph: RepertoireGraph, weight: WhiteWeight = editorialWeight): Map<string, number> {
  const incoming = new Map<string, { from: GraphNode; share: number }[]>();
  for (const node of graph.nodes.values()) {
    const black = sideToMove(node.fen) === 'b';
    const total = node.edges.reduce((sum, e) => sum + weight(node, e), 0);
    for (const e of node.edges) {
      // Validated graphs have exactly one Black move, so its share is 1.
      const share = black ? 1 : total > 0 ? weight(node, e) / total : 0;
      incoming.set(e.to, [...(incoming.get(e.to) ?? []), { from: node, share }]);
    }
  }
  const reach = new Map<string, number>([[graph.rootKey, 1]]);
  const chance = (key: string): number => {
    const known = reach.get(key);
    if (known !== undefined) return known;
    const value = (incoming.get(key) ?? []).reduce((sum, { from, share }) => sum + share * chance(from.key), 0);
    reach.set(key, value);
    return value;
  };
  return new Map([...graph.decisionsById].map(([id, node]) => [id, chance(node.key)]));
}
