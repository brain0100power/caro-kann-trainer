import type { GraphNode, VariationId } from '../repertoire/types';
import { summarizeHistory, type Attempt } from './attempts';

export type Random = () => number;

export interface PlanOptions {
  exercises: number;
  newPositions: number;
  variations: readonly VariationId[];
}

export interface SessionPlan {
  positionIds: string[];
  newCount: number;
  reviewCount: number;
}

export function shuffle<T>(items: readonly T[], random: Random): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

/** Mixes variations: never the same one twice in a row unless nothing else is left. */
export function interleave(nodes: readonly GraphNode[], random: Random): GraphNode[] {
  const groups = new Map<VariationId, GraphNode[]>();
  for (const n of shuffle(nodes, random)) groups.set(n.variation, [...(groups.get(n.variation) ?? []), n]);
  const result: GraphNode[] = [];
  while (result.length < nodes.length) {
    const open = [...groups.values()].filter((g) => g.length > 0);
    const others = open.filter((g) => g[0]!.variation !== result.at(-1)?.variation);
    const candidates = others.length > 0 ? others : open;
    // Taking from the largest group first avoids a block of one variation at the end.
    const largest = Math.max(...candidates.map((g) => g.length));
    const ties = candidates.filter((g) => g.length === largest);
    result.push(ties[Math.floor(random() * ties.length)]!.pop()!);
  }
  return result;
}

/**
 * Chooses positions for a session: missed positions first, then those not seen
 * for longest, plus up to `newPositions` new ones, starting with early moves
 * because they occur in more games.
 */
export function planSession(
  decisions: Iterable<GraphNode>,
  attempts: readonly Attempt[],
  options: PlanOptions,
  random: Random,
): SessionPlan {
  const history = summarizeHistory(attempts);
  const pool = shuffle([...decisions].filter((n) => options.variations.includes(n.variation)), random);
  const past = (n: GraphNode) => history.get(n.decision!.id);

  const fresh = pool
    .filter((n) => !past(n))
    .sort((a, b) => a.line.length - b.line.length)
    .slice(0, Math.min(options.newPositions, options.exercises));
  const seen = pool
    .filter((n) => past(n))
    .sort((a, b) => {
      const [x, y] = [past(a)!, past(b)!];
      return Number(x.lastOutcome === 'unaided') - Number(y.lastOutcome === 'unaided') || x.lastAt - y.lastAt;
    })
    .slice(0, options.exercises - fresh.length);

  return {
    positionIds: interleave([...seen, ...fresh], random).map((n) => n.decision!.id),
    newCount: fresh.length,
    reviewCount: seen.length,
  };
}
