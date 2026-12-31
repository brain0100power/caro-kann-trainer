import type { GraphNode, RepertoireGraph, VariationId } from '../repertoire/types';
import type { Settings } from '../settings/settings';
import { prepareGames, type GameRules } from '../opponent/simulation';
import type { Statistics } from '../opponent/statistics';
import type { Attempt } from '../training/attempts';
import { MAX_STEP_MS, type SessionItem } from '../training/session';
import { dueDay, isOpenMistake, needsPractice, retrievability, seenOn, trainingDay, type Memory } from './memory';

export type Random = () => number;
export type MistakeFilter = 'recurring' | 'recent' | 'all';
export type SessionRequest =
  | { mode: 'daily' }
  | { mode: 'mistakes'; filter: MistakeFilter }
  /** Positions of one variation, or of all variations selected in the settings. */
  | { mode: 'drill'; variation: VariationId | 'all' }
  /** Games against the simulated opponent, from the first move or from the start of a variation. */
  | { mode: 'simulation'; variation: VariationId | 'all' }
  /** Repertoire positions missed in own games. */
  | { mode: 'games' };

export type Part = 'reviews' | 'fresh' | 'mistakes';
export interface SessionPlan {
  items: SessionItem[];
  /** Exercises per kind outside of games. In drills, `reviews` includes positions that are not due yet. */
  parts: Record<Part, number>;
  games: number;
  /** Exercises beyond the plan, added to reach the daily minimum. */
  extra: number;
  /** Training time after which no further planned position is started. */
  limitMs: number | null;
  estimateMs: number;
}

export interface PlanInput {
  /** Ids of positions missed in own games and not solved since, the most important first. */
  gameMisses?: readonly string[];
  graph: RepertoireGraph;
  memories: ReadonlyMap<string, Memory>;
  attempts: readonly Attempt[];
  /** Estimated chance of meeting each position. */
  encounter: ReadonlyMap<string, number>;
  /** Game statistics for the current filters, if downloaded. */
  statistics: Statistics | null;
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

/**
 * Positions missed and not solved since, most frequent and most recent problems
 * first. `confirming` adds those solved since, which still need another day.
 */
export function openMistakes(input: PlanInput, filter: MistakeFilter, confirming = false): GraphNode[] {
  const c = contextOf(input);
  const problem = (n: GraphNode) => memoryOf(c, n)!;
  return selected(c)
    .filter((n) => {
      const m = memoryOf(c, n);
      if (!m || !(confirming ? isOpenMistake(m) : needsPractice(m))) return false;
      return filter === 'all' || (filter === 'recurring' ? m.problems >= 2 : c.day - m.lastProblem!.day < RECENT_DAYS);
    })
    .sort((a, b) => problem(b).problems - problem(a).problems || problem(b).lastProblem!.at - problem(a).lastProblem!.at);
}

const selected = (c: PlanInput) => [...c.graph.decisionsById.values()].filter((n) => c.settings.variations.includes(n.variation));

/**
 * Plays games until about `wanted` new positions are covered.
 *
 * Moves that were already shown in this session are played automatically at the
 * start of a game, so that not every game begins with the same two exercises.
 * The same goes for moves of variations that are not selected.
 */
function planGames(c: Context, wanted: number, variation: VariationId | 'all', daily: boolean, random: Random): GraphNode[][] {
  const spec = c.graph.variations.find((v) => v.id === variation);
  const start = c.graph.nodes.get(spec ? followLine(c.graph, spec.start) : c.graph.rootKey)!;
  const isWanted = (n: GraphNode) => (spec ? n.variation === spec.id : c.settings.variations.includes(n.variation));
  const rules: GameRules = {
    // In daily training, new positions come only from the part with the daily limit.
    allowed: (n) => !daily || memoryOf(c, n) !== undefined,
    goal: isWanted,
  };
  const draw = prepareGames(c.graph, start, { statistics: c.statistics, style: c.settings.style }, rules);
  if (!draw) return [];
  const shown = new Set<string>(daily ? c.seen : []);
  const isNew = (n: GraphNode) => !shown.has(idOf(n));
  const games: GraphNode[][] = [];
  let left = wanted;
  for (let tries = 0; left > 0 && tries < 200; tries++) {
    let game = draw(random);
    if (!spec) game = game.slice(game.findLastIndex((n) => !isWanted(n)) + 1);
    // Daily games are short: the last moves count more than the first ones, which come up all the time.
    while (daily && game.filter(isNew).length > Math.max(2, left)) game = game.slice(1);
    game = game.slice(Math.max(0, game.findIndex(isNew)));
    const added = game.filter(isNew).length;
    // A single move is an exercise, not a game.
    if (added < (daily ? 2 : 1)) continue;
    for (const n of game) shown.add(idOf(n));
    left -= added;
    games.push(game);
  }
  return games;
}

function followLine(graph: RepertoireGraph, line: string): string {
  return line.split(' ').reduce((key, san) => graph.nodes.get(key)!.edges.find((e) => e.san === san)!.to, graph.rootKey);
}

/** Chooses the exercises of a session. Deterministic for the same input and random source. */
export function planSession(input: PlanInput, request: SessionRequest, random: Random): SessionPlan {
  const c = contextOf(input);
  const s = c.settings;
  const pace = measurePace(c.attempts);
  // Missed positions come back once, so they take time as well.
  const costMs = pace.stepMs * (1 + (s.repeatMissed ? pace.missRate : 0));
  const finish = (parts: Record<Part, GraphNode[]>, limitMs: number | null, games: GraphNode[][] = [], extra: GraphNode[] = []): SessionPlan => {
    const items = toItems([...arrange(parts, random), ...interleave(extra, random)], games);
    return {
      items,
      parts: { reviews: parts.reviews.length, fresh: parts.fresh.length, mistakes: parts.mistakes.length },
      games: games.length,
      extra: extra.length,
      limitMs,
      estimateMs: items.length * costMs,
    };
  };

  if (request.mode === 'simulation') {
    return finish({ reviews: [], fresh: [], mistakes: [] }, null, planGames(c, s.exercises, request.variation, false, random));
  }

  if (request.mode === 'mistakes') {
    return finish({ reviews: [], fresh: [], mistakes: openMistakes(c, request.filter).slice(0, s.exercises) }, null);
  }

  const missedInGames = (c.gameMisses ?? []).flatMap((id) => c.graph.decisionsById.get(id) ?? []);
  if (request.mode === 'games') {
    return finish({ reviews: [], fresh: [], mistakes: missedInGames.slice(0, s.exercises) }, null);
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

  const limitMs = s.sessionMinutes * MINUTE;
  const allSlots = Math.max(1, Math.floor(limitMs / costMs));
  const unseen = selected(c).filter((n) => !c.seen.has(idOf(n)));
  const allDue = unseen.filter((n) => memoryOf(c, n) && isDue(c, memoryOf(c, n)!));
  // With more due than fits, new material and games are halved but never stopped.
  const relief = allDue.length > allSlots ? 0.5 : 1;

  // Games first: a due position that comes up in a game does not need a second look.
  const gameWeight = s.shares.simulation * relief;
  const allWeights = s.shares.reviews + s.shares.fresh * relief + s.shares.mistakes + gameWeight;
  const playedToday = new Set(c.attempts.filter((a) => a.game && trainingDay(a.at) === c.day).map((a) => a.positionId)).size;
  const gameSlots = (allSlots * gameWeight) / allWeights - playedToday;
  // The shortest game has two positions. If less than that is wanted, one is played only on some days.
  const games = planGames(c, gameSlots >= 2 ? Math.round(gameSlots) : random() * 2 < gameSlots ? 2 : 0, 'all', true, random);
  const inGames = new Set(games.flat());
  const slots = Math.max(0, allSlots - inGames.size);
  const pool = unseen.filter((n) => !inGames.has(n));
  const due = allDue.filter((n) => !inGames.has(n));
  const introducedToday = [...c.memories.values()].filter((m) => m.firstDay === c.day && c.graph.decisionsById.has(m.positionId)).length;
  // What went wrong in own games comes before what is merely common.
  const fresh = [...new Set([...missedInGames.filter((n) => pool.includes(n) && !memoryOf(c, n)), ...orderFresh(c, pool.filter((n) => !memoryOf(c, n)))])].slice(0, Math.max(0, s.newPositions - introducedToday));
  // Due mistakes belong to the reviews, unless those are switched off.
  const mistakes = [...new Set([...missedInGames.filter((n) => pool.includes(n) && memoryOf(c, n)), ...openMistakes(c, 'all', true)])].filter((n) => !inGames.has(n) && !c.seen.has(idOf(n)) && (s.shares.reviews === 0 || !isDue(c, memoryOf(c, n)!)));
  const weights = { reviews: s.shares.reviews, fresh: s.shares.fresh * relief, mistakes: s.shares.mistakes };
  const counts = allocate(slots, weights, { reviews: due.length, fresh: fresh.length, mistakes: mistakes.length });
  const parts = { reviews: orderReviews(c, due).slice(0, counts.reviews), fresh: fresh.slice(0, counts.fresh), mistakes: mistakes.slice(0, counts.mistakes) };

  // A short plan is filled up: first with practised positions that are closest to being forgotten, then with new ones.
  const planned = new Set([...inGames, ...Object.values(parts).flat()]);
  const missing = Math.max(0, Math.min(s.dailyMinimum, allSlots) - planned.size);
  const left = pool.filter((n) => !planned.has(n));
  const early = s.shares.reviews > 0 ? orderReviews(c, left.filter((n) => memoryOf(c, n))) : [];
  const more = s.shares.fresh > 0 && s.newPositions > 0 ? orderFresh(c, left.filter((n) => !memoryOf(c, n))) : [];
  return finish(parts, limitMs, games, [...early, ...more].slice(0, missing));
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

/** Spreads the games evenly between the single exercises. Only the first look at a position counts. */
function toItems(singles: readonly GraphNode[], games: readonly (readonly GraphNode[])[]): SessionItem[] {
  const order: { node: GraphNode; game?: number }[] = [];
  const block = Math.ceil(singles.length / (games.length + 1));
  for (let i = 0; i <= games.length; i++) {
    order.push(...singles.slice(i * block, (i + 1) * block).map((node) => ({ node })));
    order.push(...(games[i] ?? []).map((node) => ({ node, game: i + 1 })));
  }
  const shown = new Set<GraphNode>();
  return order.map(({ node, game }) => {
    const repeat = shown.has(node);
    shown.add(node);
    return { positionId: idOf(node), repeat, ...(game !== undefined && { game }) };
  });
}
