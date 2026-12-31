import type { GraphEdge, GraphNode, RepertoireGraph } from '../../repertoire/types';

/** A walk through the graph. `keys` always has one more entry than `sans`. */
export interface Walk {
  keys: string[];
  sans: string[];
  cursor: number;
}

export function walkLine(graph: RepertoireGraph, line: readonly string[]): Walk {
  const keys = [graph.rootKey];
  const sans: string[] = [];
  for (const san of line) {
    const edge = graph.nodes.get(keys.at(-1)!)!.edges.find((e) => e.san === san);
    if (!edge) break;
    keys.push(edge.to);
    sans.push(san);
  }
  return { keys, sans, cursor: sans.length };
}

export const currentNode = (graph: RepertoireGraph, walk: Walk): GraphNode => graph.nodes.get(walk.keys[walk.cursor]!)!;

export function goTo(walk: Walk, cursor: number): Walk {
  return { ...walk, cursor: Math.max(0, Math.min(walk.sans.length, cursor)) };
}

/** Follows an edge. Replaying the move already in the history keeps what comes after it. */
export function follow(walk: Walk, edge: GraphEdge): Walk {
  if (walk.sans[walk.cursor] === edge.san) return goTo(walk, walk.cursor + 1);
  return {
    keys: [...walk.keys.slice(0, walk.cursor + 1), edge.to],
    sans: [...walk.sans.slice(0, walk.cursor), edge.san],
    cursor: walk.cursor + 1,
  };
}
