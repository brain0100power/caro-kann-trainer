import type { RepertoireGraph, VariationId } from '../repertoire/types';
import type { Attempt } from '../training/attempts';
import { dueDay, isMastered, retrievability, seenOn, trainingDay, type Memory } from './memory';

export interface Ratio {
  hits: number;
  total: number;
}

export interface Progress {
  positions: number;
  introduced: number;
  due: number;
  mastered: number;
  /** Measured. First moves that were correct, with or without a hint. Only the first look of a day counts. */
  firstMove: Ratio;
  /** Measured. Like firstMove, but unaided answers in positions already practised on an earlier day. */
  recall: Ratio;
  /**
   * Estimated by FSRS: mean chance of recalling a practised position tomorrow.
   * For today the model would claim certainty for everything just seen, even after a failure.
   * Null without practice.
   */
  retention: number | null;
}

export interface DayResult {
  day: number;
  /** Different positions, each counted once with its first look of the day. */
  looks: number;
  unaided: number;
}

export interface Statistics {
  overall: Progress;
  byVariation: Map<VariationId, Progress>;
  /** Share of Black's decisions in an average covered game that were practised. Based on estimated frequencies. */
  weightedCoverage: number;
  /** One entry per day, oldest first, including days without training. */
  days: DayResult[];
  /** Selected positions with open problems on at least two days, most frequent first, with the wrong move played most often. */
  recurring: { positionId: string; problems: number; wrongMove: { san: string; count: number } | null }[];
}

export interface StatisticsInput {
  graph: RepertoireGraph;
  attempts: readonly Attempt[];
  memories: ReadonlyMap<string, Memory>;
  encounter: ReadonlyMap<string, number>;
  targetRetention: number;
  /** Variations chosen for training. Others do not count as due or recurring overall. */
  selected: readonly VariationId[];
  now: number;
  /** Period for measured results, in days including today. */
  period: number;
}

export function computeStatistics({ graph, attempts, memories, encounter, targetRetention, selected, now, period }: StatisticsInput): Statistics {
  const today = trainingDay(now);
  const start = today - period + 1;
  const blank = (): Progress => ({ positions: 0, introduced: 0, due: 0, mastered: 0, firstMove: { hits: 0, total: 0 }, recall: { hits: 0, total: 0 }, retention: null });
  const overall = blank();
  const byVariation = new Map<VariationId, Progress>(graph.variations.map((v) => [v.id, blank()]));
  const recallSums = new Map<Progress, number>();
  const seenToday = seenOn(attempts, today);
  let met = 0;
  let metPractised = 0;

  for (const [id, node] of graph.decisionsById) {
    const m = memories.get(id);
    const chance = encounter.get(id) ?? 0;
    met += chance;
    if (m) metPractised += chance;
    for (const p of [overall, byVariation.get(node.variation)!]) {
      p.positions++;
      if (!m) continue;
      p.introduced++;
      if (dueDay(m, targetRetention) <= today && !seenToday.has(id) && (p !== overall || selected.includes(node.variation))) p.due++;
      if (isMastered(m, targetRetention, today)) p.mastered++;
      recallSums.set(p, (recallSums.get(p) ?? 0) + retrievability(m, today + 1));
    }
  }
  for (const [p, sum] of recallSums) p.retention = sum / p.introduced;

  const days = new Map<number, DayResult>();
  for (let day = start; day <= today; day++) days.set(day, { day, looks: 0, unaided: 0 });
  const lastSeen = new Map<string, number>();
  const practised = new Set<string>();
  for (const a of [...attempts].sort((x, y) => x.at - y.at)) {
    const node = graph.decisionsById.get(a.positionId);
    if (!node) continue;
    const day = trainingDay(a.at);
    const seenBefore = lastSeen.get(a.positionId) === day;
    lastSeen.set(a.positionId, day);
    if (a.repeat || a.outcome === 'skipped') continue;
    const review = practised.has(a.positionId);
    practised.add(a.positionId);

    // Later looks on the same day, also after a skip, follow the revealed move.
    const entry = days.get(day);
    if (!entry || seenBefore) continue;
    const unaided = a.outcome === 'unaided' ? 1 : 0;
    entry.looks++;
    entry.unaided += unaided;
    for (const p of [overall, byVariation.get(node.variation)!]) {
      p.firstMove.total++;
      if (a.outcome === 'unaided' || a.outcome === 'hinted') p.firstMove.hits++;
      if (review) {
        p.recall.total++;
        p.recall.hits += unaided;
      }
    }
  }

  const recurring = [...memories.values()]
    .filter((m) => m.problems >= 2 && selected.includes(graph.decisionsById.get(m.positionId)?.variation as VariationId))
    .sort((a, b) => b.problems - a.problems || b.lastProblem!.at - a.lastProblem!.at)
    .map((m) => {
      const counts = new Map<string, number>();
      for (const w of m.wrongMoves) counts.set(w.san, (counts.get(w.san) ?? 0) + 1);
      const top = [...counts].sort((a, b) => b[1] - a[1])[0];
      return { positionId: m.positionId, problems: m.problems, wrongMove: top ? { san: top[0], count: top[1] } : null };
    });

  return { overall, byVariation, weightedCoverage: met > 0 ? metPractised / met : 0, days: [...days.values()], recurring };
}

/** Variation with the lowest measured recall, if at least two have enough reviews to compare. */
export function weakestVariation(s: Statistics, minimum = 5): VariationId | null {
  const rated = [...s.byVariation].filter(([, p]) => p.recall.total >= minimum).map(([id, p]) => ({ id, rate: p.recall.hits / p.recall.total }));
  rated.sort((a, b) => a.rate - b.rate);
  return rated.length >= 2 && rated[0]!.rate < rated[1]!.rate ? rated[0]!.id : null;
}
