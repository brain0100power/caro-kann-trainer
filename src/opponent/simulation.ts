import type { GraphNode, RepertoireGraph } from '../repertoire/types';
import { drawWeights, type Style } from './frequencies';
import type { Statistics } from './statistics';

export interface Opponent {
  statistics: Statistics | null;
  style: Style;
}

export interface GameRules {
  /** The game stops before a decision that is not allowed. */
  allowed: (decision: GraphNode) => boolean;
  /** Only games whose last decision satisfies this are played. */
  goal: (last: GraphNode) => boolean;
}

/**
 * Prepares games through the repertoire. The result draws one game per call and
 * returns Black's decisions in order. Null when no game can satisfy the rules.
 *
 * Black always continues with the repertoire move, because a wrong answer is
 * corrected before the game goes on. White's moves are drawn by weight, given
 * that the goal is reached: each weight is multiplied by the chance of still
 * reaching it. That equals drawing freely and throwing away unsuitable games.
 */
export function prepareGames(graph: RepertoireGraph, start: GraphNode, { statistics, style }: Opponent, { allowed, goal }: GameRules): ((random: () => number) => GraphNode[]) | null {
  const known = new Map<string, number>();
  const weighted = new Map<GraphNode, { node: GraphNode; weight: number }[]>();
  const replies = (node: GraphNode) => {
    let list = weighted.get(node);
    if (!list) weighted.set(node, (list = drawWeights(node, statistics, style).map((r) => ({ node: graph.nodes.get(r.edge.to)!, weight: r.weight }))));
    return list;
  };

  /** Chance that a game going on from here reaches the goal. */
  const chance = (node: GraphNode, last: GraphNode | null): number => {
    const key = `${node.key}|${last?.key}`;
    const old = known.get(key);
    if (old !== undefined) return old;
    const stop = last && goal(last) ? 1 : 0;
    let value = stop;
    if (node.decision) {
      if (allowed(node)) value = chance(graph.nodes.get(node.edges[0]!.to)!, node);
    } else {
      const options = replies(node);
      const total = options.reduce((sum, o) => sum + o.weight, 0);
      if (total > 0) value = options.reduce((sum, o) => sum + (o.weight / total) * chance(o.node, last), 0);
    }
    known.set(key, value);
    return value;
  };
  if (chance(start, null) <= 0) return null;

  return (random) => {
    const decisions: GraphNode[] = [];
    let node = start;
    for (;;) {
      if (node.decision) {
        if (!allowed(node)) return decisions;
        decisions.push(node);
        node = graph.nodes.get(node.edges[0]!.to)!;
        continue;
      }
      const last = decisions.at(-1) ?? null;
      const options = replies(node).map((o) => ({ ...o, weight: o.weight * chance(o.node, last) })).filter((o) => o.weight > 0);
      if (options.length === 0) return decisions;
      let rest = random() * options.reduce((sum, o) => sum + o.weight, 0);
      node = (options.find((o) => (rest -= o.weight) < 0) ?? options.at(-1)!).node;
    }
  };
}

/** Moves up to the last of the given decisions of one game, in the order in which they were played. */
export function playedLine(graph: RepertoireGraph, decisionIds: readonly string[]): string[] {
  const nodes = decisionIds.map((id) => graph.decisionsById.get(id)!);
  return nodes.slice(1).reduce((line, node, i) => {
    const own = nodes[i]!.edges[0]!;
    return [...line, own.san, graph.nodes.get(own.to)!.edges.find((e) => e.to === node.key)!.san];
  }, nodes[0]!.line);
}
