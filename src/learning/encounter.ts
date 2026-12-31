import type { GraphNode, RepertoireGraph } from '../repertoire/types';
import { sideToMove } from '../chess/position';
import { moveShares, type MoveShare } from '../opponent/frequencies';
import type { Statistics } from '../opponent/statistics';

/**
 * Overall chance that a game which starts 1.e4 c6 reaches each decision, given
 * that Black follows the repertoire: the product of White's conditional move
 * shares along the way, added up over all move orders.
 *
 * With game statistics this includes games in which White leaves the
 * repertoire. Where only estimates exist, White is assumed to stay inside it.
 */
export function encounterChances(
  graph: RepertoireGraph,
  statistics: Statistics | null,
  shares: (node: GraphNode) => readonly MoveShare[] = (n) => moveShares(n, statistics).moves,
): Map<string, number> {
  const incoming = new Map<string, { from: GraphNode; share: number }[]>();
  for (const node of graph.nodes.values()) {
    const certain = node.key === graph.rootKey || sideToMove(node.fen) === 'b';
    // Validated graphs have exactly one first move and one Black move per position.
    const moves = certain ? node.edges.map((edge) => ({ edge, share: 1 })) : shares(node);
    // A covered move without games keeps a tiny chance, so that it stays in the order of training.
    for (const { edge, share } of moves) incoming.set(edge.to, [...(incoming.get(edge.to) ?? []), { from: node, share: Math.max(share, 1e-4) }]);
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
