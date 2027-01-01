import { Chess } from 'chess.js';
import { PIECE_VALUE, materialDifference } from '../chess/material';
import { playMove } from '../chess/position';
import { toCp, type Score, type SearchOptions, type SearchResult } from '../engine/uci';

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

interface Gain { won: string; lost: string; value: number }

/** Pieces won and lost between two positions, seen from Black. Equal trades cancel out. */
export function materialGain(before: string, after: string): Gain {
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

/** The goal has to be reached within this many moves. */
const MAX_LINE = 6;
/** Moves compared in the later part of a line. */
const COMPARED = 12;
const LINE_NODES = 400_000;
/** With more good moves than this, a step asks for nothing in particular. One such step is fine, two make a line aimless. */
const MAX_LOOSE = 3;
/** White takes back if that costs no more than this compared with the best move. */
const TAKE_BACK_COST = 100;

const worth = (pieces: string) => [...pieces].reduce((sum, p) => sum + PIECE_VALUE[p as keyof typeof PIECE_VALUE], 0);

/**
 * Ends a line with the move that wins something, and says what it wins: only
 * what is taken on the board from the position before the mistake on. Returns
 * null if that is nothing. `lost` is what White takes back right after the line.
 */
export function finishLine(before: string, fen: string, steps: readonly PuzzleStep[], answer?: string): Pick<Solution, 'steps' | 'gain'> | null {
  const after: string[] = [];
  for (const { accept, reply } of steps) {
    after.push(playMove(fen, accept[0]!)!.fen);
    if (reply) fen = playMove(after.at(-1)!, reply)!.fen;
  }
  const wins = (i: number) => /[x=]/.test(steps[i]!.accept[0]!);
  let end = steps.length - 1;
  while (end > 0 && !wins(end) && materialGain(before, after[end]!).value === materialGain(before, after[end - 1]!).value) end--;
  if (!wins(end)) return null;
  const now = materialGain(before, after[end]!);
  const then = end === steps.length - 1 && answer ? materialGain(before, playMove(after[end]!, answer)!.fen) : now;
  const { won, lost, value } = then.value < now.value ? then : now;
  if (value < 1) return null;
  return { steps: steps.slice(0, end + 1).map((s, i) => (i < end ? s : { accept: s.accept })), gain: { won, lost } };
}

/**
 * Plays a solution on until its goal can be seen: checkmate, or material that
 * is off the board and that White cannot win back. The engine sees a won pawn
 * long before it falls, a person does not. `before` is the position before the
 * mistake, `fen` the one after it, `fair` as in buildSolution. Returns null if
 * nothing is won in time.
 */
export async function playOut(search: Search, before: string, fair: string, fen: string, found: Solution): Promise<Solution | null> {
  if (found.gain === 'mate') return found;
  const goal = found.gain === 'position' ? 1 : Math.max(1, worth(found.gain.won) - worth(found.gain.lost));
  const mating = found.advantage > 9000;
  /** What Black has won for good: now, after each of White's next moves, and when exchanges are over. */
  const secured = (after: string, pv: readonly string[]) => {
    const line = sansOf(after, pv.slice(0, 6));
    const now = materialGain(fair, after);
    // An exchange that White starts later and Black ends at once changes nothing.
    const later = line.filter((_, i) => i % 2 === 0 && !(i > 0 && pv[i + 1] && pv[i + 1]!.slice(2, 4) === pv[i]!.slice(2, 4))).map((m) => materialGain(fair, m.fen));
    const then = later[0] ?? now;
    const value = Math.min(now.value, ...later.map((g) => g.value), materialGain(fair, settle(after, pv)).value);
    return {
      // What was won before the exercise started cannot be seen in it.
      value: materialGain(before, after).value < 1 ? Math.min(value, goal - 1) : value,
      shown: Math.min(now.value, then.value),
      answer: pv[0],
    };
  };

  const steps: PuzzleStep[] = [];
  const reached: ReturnType<typeof secured>[] = [];
  /**
   * A capture of the piece that just moved, which hides the goal again. People
   * wonder about it even when the engine prefers something else.
   */
  const takeBack = async (after: string, to: string, best: Score): Promise<string | null> => {
    const captures = new Chess(after).moves({ verbose: true }).filter((m) => m.to === to && materialGain(fair, m.after).value < goal);
    for (const m of captures.sort((a, b) => PIECE_VALUE[a.piece] - PIECE_VALUE[b.piece])) {
      const score = (await search(after, { only: m.lan })).scores[0];
      if (score && toCp(best) - toCp(score) <= TAKE_BACK_COST) return m.san;
    }
    return null;
  };

  let current = fen;
  let loose = 0;
  /** Whether the line still follows the solution that was found before. */
  let follows = true;
  for (let i = 0; i < MAX_LINE; i++) {
    const known = follows ? found.steps[i] : undefined;
    let step: PuzzleStep;
    if (known) step = { accept: known.accept };
    else {
      const { scores } = await search(current, { count: COMPARED, nodes: LINE_NODES });
      const top = scores[0] ? toCp(scores[0]) : 0;
      if (top < MIN_ADVANTAGE * 0.8) break;
      const good = scores.filter((s) => keepsAdvantage(top, toCp(s))).map((s) => ({ ...playMove(current, s.pv[0]!)!, pv: s.pv }));
      // When most of it is won and many moves are good, the rest is technique.
      if (good.length > MAX_GOOD && Math.max(...reached.map((r) => r.value)) >= Math.max(1, goal / 2)) break;
      // There may be more good moves than were compared, and none of them may be called wrong.
      if (good.length === COMPARED) break;
      if (good.length > MAX_LOOSE && ++loose > 1) break;
      // Of several good moves, the line follows one that reaches the goal at once.
      const main = (mating ? undefined : good.find((m) => secured(m.fen, m.pv.slice(1)).value >= goal)) ?? good[0]!;
      step = { accept: [main.san, ...good.filter((m) => m !== main).map((m) => m.san)] };
    }
    steps.push(step);
    const { fen: after, to } = playMove(current, step.accept[0]!)!;
    if (new Chess(after).isCheckmate()) return { ...found, steps, gain: 'mate' };
    const answer = (await search(after, { count: 1 })).scores[0];
    if (!answer) break;
    reached.push(secured(after, answer.pv));
    let next = known?.reply ?? answer.pv[0]!;
    const now = reached.at(-1)!;
    // White is about to win back a part of what can be seen, and there is more to find.
    const shrinks = known?.reply !== undefined && now.shown - now.value > 1;
    if (now.value >= goal && shrinks) now.value = goal - 1;
    else if (now.value >= goal && !mating) {
      const taken = await takeBack(after, to, answer);
      if (!taken) break;
      // The goal counts from where it can be seen after White has taken back.
      now.value = goal - 1;
      if (taken !== known?.reply) follows = false;
      next = taken;
    }
    const reply = playMove(after, next);
    if (!reply) break;
    step.reply = reply.san;
    current = reply.fen;
    if (new Chess(current).isGameOver()) break;
  }

  // Less than promised is fine as well, as long as it can be seen.
  const most = Math.max(...reached.map((r) => r.value));
  if (most < 1) return null;
  const end = reached.findIndex((r) => r.value >= Math.min(goal, most));
  const line = finishLine(before, fen, steps.slice(0, end + 1), reached[end]!.answer);
  return line && { ...found, ...line };
}
