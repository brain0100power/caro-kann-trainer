import { Chess } from 'chess.js';
import { materialDifference } from '../chess/material';
import { playMove } from '../chess/position';
import { toCp, type SearchOptions, type SearchResult } from '../engine/uci';

/** One decision of the solver. */
export interface PuzzleStep {
  /** Moves in SAN that keep the advantage. The first one is the best and the line follows it. */
  accept: string[];
  /** White's answer, unless the puzzle ends here. */
  reply?: string;
}

export interface Solution {
  steps: PuzzleStep[];
  /** What the line wins, as pieces each side has more of than before. */
  gain: { won: string; lost: string } | 'mate' | 'position';
  /** Black's advantage with best play, in centipawns. */
  advantage: number;
  /** Depth at which the engine settles on the first move: a rough measure of difficulty. */
  foundAt: number;
}

export type Search = (fen: string, options: Partial<SearchOptions>) => Promise<SearchResult>;

/** Black must be at least this much better for a puzzle. */
export const MIN_ADVANTAGE = 100;
/** With more good moves than this there is nothing to find. */
const MAX_GOOD = 2;
const MAX_STEPS = 4;

/** Whether a move that is `loss` worse than the best one still counts as a solution. */
const keepsAdvantage = (best: number, score: number): boolean =>
  best > 9000 ? score > 9000 || score >= 900 : score >= MIN_ADVANTAGE * 0.8 && best - score <= Math.max(40, Math.min(200, best * 0.25));

const isForcing = (san: string): boolean => /[x+#=]/.test(san);

/** Depth from which on the engine always prefers the move. */
export function settledAt(history: SearchResult['history'], move: string): number {
  let since = 1;
  for (const [depth, scores] of [...history].sort((a, b) => a[0] - b[0])) {
    const best = [...scores].reduce((a, b) => (b[1] > a[1] ? b : a));
    if (best[0] !== move) since = depth + 1;
  }
  return since;
}

const sansOf = (fen: string, pv: readonly string[]): { san: string; fen: string }[] => {
  const result = [];
  for (const uci of pv) {
    const m = playMove(fen, uci);
    if (!m) break;
    result.push({ san: m.san, fen: m.fen });
    fen = m.fen;
  }
  return result;
};

/** Follows the engine's line until no exchange is going on. */
export function settle(fen: string, pv: readonly string[]): string {
  const line = sansOf(fen, pv).slice(0, 8);
  let last = -1;
  line.forEach((m, i) => {
    if (/[x=]/.test(m.san) && line.slice(last + 1, i).length <= 2) last = i;
  });
  return last < 0 ? fen : line[last]!.fen;
}

const letters = (p: Record<string, number>) => ['q', 'r', 'b', 'n', 'p'].map((t) => t.repeat(Math.max(0, p[t] ?? 0))).join('');

/** Pieces won and lost between two positions, seen from Black. Equal trades cancel out. */
export function materialGain(before: string, after: string): { won: string; lost: string; value: number } {
  const [a, b] = [materialDifference(before), materialDifference(after)];
  const net: Record<string, number> = {};
  for (const t of ['q', 'r', 'b', 'n', 'p'] as const) net[t] = (b.black[t] ?? 0) - (b.white[t] ?? 0) - (a.black[t] ?? 0) + (a.white[t] ?? 0);
  // A bishop for a knight is an even trade.
  const even = Math.min(Math.max(net.b!, 0), Math.max(-net.n!, 0)) - Math.min(Math.max(-net.b!, 0), Math.max(net.n!, 0));
  net.b! -= even;
  net.n! += even;
  return {
    won: letters(net),
    lost: letters(Object.fromEntries(Object.entries(net).map(([t, n]) => [t, -n]))),
    value: b.lead - a.lead,
  };
}

/**
 * Looks for the way to punish a mistake. `fen` is the position after it, with
 * Black to move. `fair` is a position from the better line that White missed,
 * to count what the mistake costs. Returns null when there is no clear
 * advantage, or so many good moves that nothing has to be found.
 */
export async function buildSolution(search: Search, fair: string, fen: string): Promise<Solution | null> {
  const steps: PuzzleStep[] = [];
  /** Position after each of Black's moves, once exchanges are over. */
  const settled: string[] = [];
  let advantage = 0;
  let foundAt = 1;
  let current = fen;
  let mate = false;
  while (steps.length < MAX_STEPS) {
    const { scores, history } = await search(current, { count: MAX_GOOD + 2 });
    const best = scores[0];
    if (!best) break;
    const top = toCp(best);
    if (top < MIN_ADVANTAGE) {
      if (steps.length === 0) return null;
      break;
    }
    const good = scores.filter((s) => keepsAdvantage(top, toCp(s)));
    const onlyMove = scores.length === 1;
    if (good.length > MAX_GOOD || onlyMove) {
      if (steps.length === 0) return null;
      if (!onlyMove) break;
    }
    if (steps.length === 0) {
      advantage = top;
      foundAt = settledAt(history, best.pv[0]!);
    }
    const line = sansOf(current, best.pv);
    steps.push({ accept: good.map((s) => playMove(current, s.pv[0]!)!.san) });
    settled.push(settle(line[0]!.fen, best.pv.slice(1)));
    if (new Chess(line[0]!.fen).isCheckmate()) {
      mate = true;
      break;
    }
    const reply = line[1];
    if (!reply || new Chess(reply.fen).isGameOver()) break;
    steps.at(-1)!.reply = reply.san;
    current = reply.fen;
  }
  if (steps.length === 0) return null;

  if (!mate) {
    // The rest of the line is technique once everything is won that there is to win.
    const values = settled.map((f) => materialGain(fair, f).value);
    const goal = values.at(-1)!;
    let end = values.findIndex((_, i) => values.slice(i).every((v) => v === goal));
    // Do not stop in the middle of an exchange that Black has to finish.
    while (end < steps.length - 1 && isForcing(steps[end]!.reply!) && isForcing(steps[end + 1]!.accept[0]!)) end++;
    steps.length = end + 1;
    settled.length = end + 1;
  }
  delete steps.at(-1)!.reply;
  const { won, lost, value } = materialGain(fair, settled.at(-1)!);
  return { steps, gain: mate ? 'mate' : value >= 1 && won !== '' ? { won, lost } : 'position', advantage, foundAt };
}
