import type { GraphNode, RepertoireGraph, VariationId } from '../repertoire/types';
import type { Settings } from '../settings/settings';
import type { Attempt } from '../training/attempts';
import { MAX_STEP_MS } from '../training/session';
import { dueDay, isOpenMistake, retrievability, seenOn, trainingDay, type Memory } from './memory';

export type Random = () => number;
export type MistakeFilter = 'recurring' | 'recent' | 'all';
export type SessionRequest =
  | { mode: 'daily' }
  | { mode: 'mistakes'; filter: MistakeFilter }
  /** Positions of one variation, or of all variations selected in the settings. */
  | { mode: 'drill'; variation: VariationId | 'all' };

export type Part = 'reviews' | 'fresh' | 'mistakes';
export interface SessionPlan {
  positionIds: string[];
  /** Exercises per kind. In drills, `reviews` includes positions that are not due yet. */
  parts: Record<Part, number>;
  /** Training time after which no further planned position is started. */
  limitMs: number | null;
  estimateMs: number;
}

export interface PlanInput {
  graph: RepertoireGraph;
  memories: ReadonlyMap<string, Memory>;
  attempts: readonly Attempt[];
  /** Estimated chance of meeting each position. */
  encounter: ReadonlyMap<string, number>;
  settings: Settings;
  now: number;
}

const MINUTE = 60_000;
const RECENT_DAYS = 7;
/** The 3rd, 8th, 13th ... review goes to the position overdue for longest, however rare it is. */
const OVERDUE_SLOT = { every: 5, first: 3 };
/** Every 4th new position comes from the variation with the smallest practised share. */
const BALANCE_SLOT = { every: 4, first: 4 };
/** Also the order in which unused slots are passed on. Mistakes that are not due yet gain least. */
const PARTS: readonly Part[] = ['reviews', 'fresh', 'mistakes'];

export function shuffle<T>(items: readonly T[], random: Random): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

/** Mixes variations: never the same one twice in a row unless nothing else is left. */
export function interleave(nodes: readonly GraphNode[], random: Random, previous?: VariationId): GraphNode[] {
  const groups = new Map<VariationId, GraphNode[]>();
  for (const n of shuffle(nodes, random)) groups.set(n.variation, [...(groups.get(n.variation) ?? []), n]);
  const result: GraphNode[] = [];
  while (result.length < nodes.length) {
    const open = [...groups.values()].filter((g) => g.length > 0);
    const others = open.filter((g) => g[0]!.variation !== (result.at(-1)?.variation ?? previous));
    const candidates = others.length > 0 ? others : open;
    // Taking from the largest group first avoids a block of one variation at the end.
    const largest = Math.max(...candidates.map((g) => g.length));
    const ties = candidates.filter((g) => g.length === largest);
    result.push(ties[Math.floor(random() * ties.length)]!.pop()!);
  }
  return result;
}

/**
 * Urgency of a review: chance of meeting the position × chance of having
 * forgotten it × severity. Used only to compare positions, never shown.
 *
 * - The square root keeps rare positions within reach of common ones.
 * - Past failures act only through the forgetting estimate. Severity looks at
 *   what was played, not how often, so no signal counts twice.
 */
export function reviewPriority(m: Memory, encounter: number, day: number): number {
  const badMove = isOpenMistake(m) && (m.lastProblem?.wrongMoves.some((w) => w.kind === 'mistake') ?? false);
  return Math.sqrt(encounter) * (1 - retrievability(m, day)) * (badMove ? 1.5 : 1);
}

/** Measured time per exercise including feedback, and the share of first looks that were missed. */
export function measurePace(attempts: readonly Attempt[]): { stepMs: number; missRate: number } {
  const sorted = [...attempts].sort((a, b) => a.at - b.at).slice(-100);
  const steps = sorted
    .flatMap((a, i) => (i > 0 && sorted[i - 1]!.sessionId === a.sessionId ? [a.at - sorted[i - 1]!.at] : []))
    .filter((ms) => ms <= MAX_STEP_MS)
    .sort((a, b) => a - b);
  const looks = sorted.filter((a) => !a.repeat && a.outcome !== 'skipped');
  return {
    // Assumed until there is enough data; at least 5 s so that quick clicking cannot plan huge sessions.
    stepMs: steps.length >= 10 ? Math.max(5000, steps[Math.floor(steps.length / 2)]!) : 30_000,
    missRate: looks.length >= 10 ? looks.filter((a) => a.outcome !== 'unaided').length / looks.length : 0.3,
  };
}

/**
 * Splits the slots by weight and gives what one part cannot use to the others,
 * in the order of PARTS. A weight of 0 switches a part off completely.
 */
export function allocate(slots: number, weights: Record<Part, number>, available: Record<Part, number>): Record<Part, number> {
  const result: Record<Part, number> = { reviews: 0, fresh: 0, mistakes: 0 };
  const total = PARTS.reduce((sum, p) => sum + weights[p], 0);
  if (total <= 0) return result;
  const active = PARTS.filter((p) => weights[p] > 0);
  const exact = (p: Part) => (slots * weights[p]) / total;
  let rest = slots;
  for (const p of active) {
    result[p] = Math.min(available[p], Math.floor(exact(p)));
    rest -= result[p];
  }
  // Rounding: the largest remainders get one more each, then free slots are passed on.
  const roundedUp = slots - active.reduce((sum, p) => sum + Math.floor(exact(p)), 0);
  for (const p of [...active].sort((a, b) => (exact(b) % 1) - (exact(a) % 1)).slice(0, roundedUp)) {
    if (result[p] < available[p]) {
      result[p]++;
      rest--;
    }
  }
  for (const p of active) {
    const extra = Math.min(rest, available[p] - result[p]);
    result[p] += extra;
    rest -= extra;
  }
  return result;
}

interface Context extends PlanInput {
  day: number;
  retention: number;
  /** Seen today, so another look would mostly test short-term memory. */
  seen: ReadonlySet<string>;
}
const idOf = (n: GraphNode) => n.decision!.id;
const memoryOf = (c: Context, n: GraphNode) => c.memories.get(idOf(n));
const chanceOf = (c: Context, n: GraphNode) => c.encounter.get(idOf(n)) ?? 0;
/** After a skip the review stays open, but not before the next day. */
const nextReview = (c: Context, m: Memory) => Math.max(dueDay(m, c.retention), c.seen.has(m.positionId) ? c.day + 1 : 0);
const isDue = (c: Context, m: Memory) => nextReview(c, m) <= c.day;
function contextOf(input: PlanInput): Context {
  const day = trainingDay(input.now);
  return { ...input, day, retention: input.settings.retention / 100, seen: seenOn(input.attempts, day) };
}

function orderReviews(c: Context, nodes: readonly GraphNode[]): GraphNode[] {
  const mem = (n: GraphNode) => memoryOf(c, n)!;
  const urgency = new Map(nodes.map((n) => [n, reviewPriority(mem(n), chanceOf(c, n), c.day)]));
  const byPriority = [...nodes].sort((a, b) => urgency.get(b)! - urgency.get(a)!);
  const byOverdue = nodes.filter((n) => isDue(c, mem(n))).sort((a, b) => dueDay(mem(a), c.retention) - dueDay(mem(b), c.retention));
  return mergeSlots(byPriority, OVERDUE_SLOT, (taken) => byOverdue.find((n) => !taken.has(n)));
}

/** Most common first. A position is never more common than the ones leading to it, so lines are learned from the start. */
function orderFresh(c: Context, nodes: readonly GraphNode[]): GraphNode[] {
  const byChance = [...nodes].sort((a, b) => chanceOf(c, b) - chanceOf(c, a) || a.line.length - b.line.length);
  const count = new Map<VariationId, { known: number; all: number }>();
  for (const n of c.graph.decisionsById.values()) {
    const v = count.get(n.variation) ?? { known: 0, all: 0 };
    count.set(n.variation, { known: v.known + (memoryOf(c, n) ? 1 : 0), all: v.all + 1 });
  }
  return mergeSlots(byChance, BALANCE_SLOT, (taken) => {
    const share = (v: VariationId) => (count.get(v)!.known + [...taken].filter((n) => n.variation === v).length) / count.get(v)!.all;
    const open = byChance.filter((n) => !taken.has(n));
    const lowest = Math.min(...open.map((n) => share(n.variation)));
    return open.find((n) => share(n.variation) === lowest);
  });
}

function mergeSlots(main: readonly GraphNode[], slot: { every: number; first: number }, special: (taken: ReadonlySet<GraphNode>) => GraphNode | undefined): GraphNode[] {
  const taken = new Set<GraphNode>();
  let i = 0;
  while (taken.size < main.length) {
    let pick = (taken.size + 1) % slot.every === slot.first % slot.every ? special(taken) : undefined;
    if (!pick) {
      while (taken.has(main[i]!)) i++;
      pick = main[i]!;
    }
    taken.add(pick);
  }
  return [...taken];
}

/** Positions with an open problem, most frequent and most recent problems first. */
export function openMistakes(input: PlanInput, filter: MistakeFilter): GraphNode[] {
  const c = contextOf(input);
  const problem = (n: GraphNode) => memoryOf(c, n)!;
  return selected(c)
    .filter((n) => {
      const m = memoryOf(c, n);
      if (!m || !isOpenMistake(m)) return false;
      return filter === 'all' || (filter === 'recurring' ? m.problems >= 2 : c.day - m.lastProblem!.day < RECENT_DAYS);
    })
    .sort((a, b) => problem(b).problems - problem(a).problems || problem(b).lastProblem!.at - problem(a).lastProblem!.at);
}

const selected = (c: PlanInput) => [...c.graph.decisionsById.values()].filter((n) => c.settings.variations.includes(n.variation));

/** Chooses the exercises of a session. Deterministic for the same input and random source. */
export function planSession(input: PlanInput, request: SessionRequest, random: Random): SessionPlan {
  const c = contextOf(input);
  const s = c.settings;
  const pace = measurePace(c.attempts);
  // Missed positions come back once, so they take time as well.
  const costMs = pace.stepMs * (1 + (s.repeatMissed ? pace.missRate : 0));
  const finish = (parts: Record<Part, GraphNode[]>, limitMs: number | null): SessionPlan => {
    const order = arrange(parts, random);
    return {
      positionIds: order.map(idOf),
      parts: { reviews: parts.reviews.length, fresh: parts.fresh.length, mistakes: parts.mistakes.length },
      limitMs,
      estimateMs: order.length * costMs,
    };
  };

  if (request.mode === 'mistakes') {
    return finish({ reviews: [], fresh: [], mistakes: openMistakes(c, request.filter).slice(0, s.exercises) }, null);
  }

  if (request.mode === 'drill') {
    const pool = request.variation === 'all' ? selected(c) : [...c.graph.decisionsById.values()].filter((n) => n.variation === request.variation);
    const known = pool.filter((n) => memoryOf(c, n));
    const due = orderReviews(c, known.filter((n) => isDue(c, memoryOf(c, n)!)));
    const early = orderReviews(c, known.filter((n) => !isDue(c, memoryOf(c, n)!)));
    const fresh = orderFresh(c, pool.filter((n) => !memoryOf(c, n)));
    const first = due.slice(0, s.exercises);
    const added = fresh.slice(0, Math.min(s.newPositions, s.exercises - first.length));
    return finish({ reviews: [...first, ...early.slice(0, s.exercises - first.length - added.length)], fresh: added, mistakes: [] }, null);
  }

  const pool = selected(c).filter((n) => !c.seen.has(idOf(n)));
  const limitMs = s.sessionMinutes * MINUTE;
  const slots = Math.max(1, Math.floor(limitMs / costMs));
  const due = pool.filter((n) => memoryOf(c, n) && isDue(c, memoryOf(c, n)!));
  const introducedToday = [...c.memories.values()].filter((m) => m.firstDay === c.day && c.graph.decisionsById.has(m.positionId)).length;
  const fresh = orderFresh(c, pool.filter((n) => !memoryOf(c, n))).slice(0, Math.max(0, s.newPositions - introducedToday));
  // Due mistakes belong to the reviews, unless those are switched off.
  const mistakes = openMistakes(c, 'all').filter((n) => !c.seen.has(idOf(n)) && (s.shares.reviews === 0 || !isDue(c, memoryOf(c, n)!)));
  // With more due than fits, new material is halved but never stopped.
  const overloaded = due.length > slots;
  const weights = { reviews: s.shares.reviews, fresh: s.shares.fresh / (overloaded ? 2 : 1), mistakes: s.shares.mistakes };
  const counts = allocate(slots, weights, { reviews: due.length, fresh: fresh.length, mistakes: mistakes.length });
  return finish(
    { reviews: orderReviews(c, due).slice(0, counts.reviews), fresh: fresh.slice(0, counts.fresh), mistakes: mistakes.slice(0, counts.mistakes) },
    limitMs,
  );
}

/** Mixes variations within groups of ten, so that the most important positions still come early. */
function arrange(parts: Record<Part, GraphNode[]>, random: Random): GraphNode[] {
  const ranked = PARTS.flatMap((p) => parts[p].map((node, i) => ({ node, rank: (i + 0.5) / parts[p].length })))
    .sort((a, b) => a.rank - b.rank)
    .map((x) => x.node);
  const result: GraphNode[] = [];
  for (let i = 0; i < ranked.length; i += 10) result.push(...interleave(ranked.slice(i, i + 10), random, result.at(-1)?.variation));
  return result;
}

/** Selected positions that are due now, and the first day on which another one is. */
export function dueOverview(input: PlanInput): { due: number; nextDay: number | null } {
  const c = contextOf(input);
  const days = selected(c).flatMap((n) => (memoryOf(c, n) ? [nextReview(c, memoryOf(c, n)!)] : []));
  const later = days.filter((d) => d > c.day);
  return { due: days.length - later.length, nextDay: later.length > 0 ? Math.min(...later) : null };
}
