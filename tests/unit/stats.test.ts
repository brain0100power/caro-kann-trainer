import { describe, expect, it } from 'vitest';
import { encounterChances } from '../../src/learning/encounter';
import { replayAttempts } from '../../src/learning/memory';
import { computeStatistics, weakestVariation } from '../../src/learning/stats';
import { buildGraph } from '../../src/repertoire/graph';
import { repertoireSpec } from '../../src/repertoire/index';
import { ALL_VARIATIONS } from '../../src/settings/settings';
import type { Attempt } from '../../src/training/attempts';
import { at, attempt } from '../helpers';

const graph = buildGraph(repertoireSpec);
const encounter = encounterChances(graph, null);
const stats = (attempts: Attempt[], now: number, selected = ALL_VARIATIONS) =>
  computeStatistics({ graph, attempts, memories: replayAttempts(attempts), encounter, targetRetention: 0.9, selected, now, period: 30 });

describe('statistics', () => {
  it('has no invented values without data', () => {
    const s = stats([], at(1));
    expect(s.overall).toEqual({ positions: graph.decisionsById.size, introduced: 0, due: 0, mastered: 0, firstMove: { hits: 0, total: 0 }, recall: { hits: 0, total: 0 }, retention: null });
    expect(s).toMatchObject({ weightedCoverage: 0, recurring: [] });
    expect(s.days).toHaveLength(30);
    expect(weakestVariation(s)).toBeNull();
  });

  it('separates first moves from recall, and leaves out repeats, skips and same-day looks', () => {
    const s = stats([
      attempt('adv-tal', at(1), 'failed'),
      attempt('adv-tal', at(1, 18, 5), 'unaided', { repeat: true }),
      attempt('adv-tal', at(1, 20), 'unaided'),
      attempt('adv-tal', at(2), 'hinted'),
      attempt('adv-tal', at(3), 'unaided'),
      attempt('adv-root', at(3), 'skipped'),
      attempt('sid-e4', at(3), 'retried'),
    ], at(3, 20));
    expect(s.overall.firstMove).toEqual({ hits: 2, total: 4 });
    expect(s.overall.recall).toEqual({ hits: 1, total: 2 });
    expect(s.byVariation.get('advance')!.recall).toEqual({ hits: 1, total: 2 });
    expect(s.overall.introduced).toBe(2);
    expect(s.days.slice(-3).map((d) => [d.looks, d.unaided])).toEqual([[1, 0], [1, 0], [2, 1]]);
  });

  it('gives no credit for looks after a skip, on the same day or as a review', () => {
    const skipped = [attempt('adv-tal', at(1), 'skipped'), attempt('adv-tal', at(1, 19), 'unaided')];
    expect(stats(skipped, at(1, 20)).overall.firstMove.total).toBe(0);
    expect(stats([skipped[0]!, attempt('adv-tal', at(2), 'unaided')], at(2)).overall).toMatchObject({ firstMove: { hits: 1, total: 1 }, recall: { total: 0 } });
  });

  it('does not claim certain recall after failing everything', () => {
    const all = [...graph.decisionsById.keys()].map((id) => attempt(id, at(1), 'failed'));
    expect(stats(all, at(1)).overall.retention).toBeLessThan(0.8);
  });

  it('counts due and recurring positions only in selected variations', () => {
    const list = [1, 2, 3].map((d) => attempt('adv-tal', at(d), 'failed'));
    expect(stats(list, at(10))).toMatchObject({ overall: { due: 1 }, recurring: [{ positionId: 'adv-tal' }] });
    const other = stats(list, at(10), ['panov']);
    expect(other).toMatchObject({ overall: { due: 0, introduced: 1 }, recurring: [] });
    expect(other.byVariation.get('advance')!.due).toBe(1);
  });

  it('limits measured results to the period, but not the state of the repertoire', () => {
    const s = stats([attempt('adv-tal', at(1), 'unaided'), attempt('adv-tal', at(2), 'unaided')], at(60));
    expect(s.overall.recall.total).toBe(0);
    expect(s.overall).toMatchObject({ introduced: 1, due: 1 });
    expect(s.overall.retention).toBeGreaterThan(0);
    expect(s.overall.retention).toBeLessThan(1);
  });

  it('weights coverage by the chance of meeting a position', () => {
    const common = stats([attempt('sid-e4', at(1), 'unaided')], at(1)).weightedCoverage;
    const rare = stats([attempt('adv-tal', at(1), 'unaided')], at(1)).weightedCoverage;
    expect(common).toBeGreaterThan(rare);
    const all = [...graph.decisionsById.keys()].map((id) => attempt(id, at(1), 'failed'));
    expect(stats(all, at(1)).weightedCoverage).toBeCloseTo(1);
  });

  it('lists recurring mistakes with the most frequent wrong move', () => {
    const wrong = (san: string) => ({ wrongMoves: [{ san, kind: 'mistake' as const }] });
    const s = stats([
      attempt('adv-tal', at(1), 'failed', wrong('e6')),
      attempt('adv-tal', at(2), 'retried', wrong('a6')),
      attempt('adv-tal', at(3), 'retried', wrong('e6')),
      attempt('adv-root', at(3), 'failed'),
    ], at(4));
    expect(s.recurring).toEqual([{ positionId: 'adv-tal', problems: 3, wrongMove: { san: 'e6', count: 2 } }]);
  });

  it('names the weakest variation only with enough reviews to compare', () => {
    const run = (id: string, outcome: Attempt['outcome'], n: number) => Array.from({ length: n }, (_, i) => attempt(id, at(i + 1), outcome));
    const enough = [...run('adv-tal', 'failed', 6), ...run('sid-e4', 'unaided', 6)];
    expect(weakestVariation(stats(enough, at(7)))).toBe('advance');
    expect(weakestVariation(stats([...run('adv-tal', 'failed', 5), ...run('sid-e4', 'unaided', 6)], at(7)))).toBeNull();
  });

  it('ignores positions that are no longer in the repertoire', () => {
    expect(stats([attempt('gone', at(1), 'failed'), attempt('gone', at(2), 'failed')], at(3))).toEqual(stats([], at(3)));
  });
});
