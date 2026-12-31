import { FREQUENCY_WEIGHT, whiteFrequencies } from '../repertoire/frequency';
import type { GraphEdge, GraphNode } from '../repertoire/types';
import type { Statistics } from './statistics';

/** Below this many games, a position uses the editorial estimate instead. */
export const MIN_GAMES = 100;

export interface MoveShare {
  edge: GraphEdge;
  /**
   * Conditional frequency: share of White's choices in this position.
   * From games, shares of the covered moves can add up to less than 1, because
   * White also plays moves outside the repertoire.
   */
  share: number;
}

export interface MoveShares {
  source: 'games' | 'estimate';
  moves: MoveShare[];
}

/** How often White plays each covered move: from games if there are enough, otherwise estimated. */
export function moveShares(node: GraphNode, statistics: Statistics | null): MoveShares {
  const data = statistics?.positions[node.key];
  if (data && data.total >= MIN_GAMES) {
    return { source: 'games', moves: node.edges.map((edge) => ({ edge, share: (data.moves[edge.san] ?? 0) / data.total })) };
  }
  const levels = whiteFrequencies[node.line.join(' ')];
  const weights = node.edges.map((e) => FREQUENCY_WEIGHT[levels?.[e.san] ?? 'occasional']);
  const total = weights.reduce((a, b) => a + b, 0);
  return { source: 'estimate', moves: node.edges.map((edge, i) => ({ edge, share: weights[i]! / total })) };
}

/** How strictly the simulated opponent follows the frequencies. */
export type Style = 'main' | 'realistic' | 'varied' | 'even';

/** Exponent applied to each share: above 1 favours common moves, below 1 rare ones. */
const EXPONENT: Record<Exclude<Style, 'even'>, number> = { main: 2, realistic: 1, varied: 0.5 };

/**
 * Weights for drawing White's next move. A move never played in the games has
 * weight 0, except in the 'even' style, which ignores frequencies on purpose.
 */
export function drawWeights(node: GraphNode, statistics: Statistics | null, style: Style): { edge: GraphEdge; weight: number }[] {
  return moveShares(node, statistics).moves.map(({ edge, share }) => ({ edge, weight: style === 'even' ? 1 : share > 0 ? share ** EXPONENT[style] : 0 }));
}
