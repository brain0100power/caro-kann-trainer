import { START_FEN, playMove, positionKey } from '../chess/position';
import { toCp, type Score, type SearchOptions, type SearchResult } from '../engine/uci';
import type { Puzzle } from '../punish/puzzles';
import { judgeMove, type MoveVerdict } from '../repertoire/graph';
import type { RepertoireGraph, VariationId } from '../repertoire/types';
import type { Attempt } from '../training/attempts';
import type { Game, Mistake, RawGame, Skipped } from './game';
import { samePlayer } from './game';

export interface Deviation {
  /** Number of moves played before it. */
  ply: number;
  positionId: string;
  san: string;
  verdict: MoveVerdict;
}

export interface GameReview {
  variation: VariationId;
  /** Repertoire positions that the user answered correctly. */
  known: string[];
  /** Repertoire positions that the user answered differently, in order. */
  deviations: Deviation[];
  /** How the game first left the prepared lines. */
  end:
    | { by: 'user'; deviation: Deviation }
    /** An accepted alternative that the prepared lines do not follow. */
    | { by: 'alternative'; ply: number; san: string }
    | { by: 'white'; ply: number; san: string }
    /** The prepared line, or the game, simply ended. */
    | { by: 'nobody'; ply: number };
}

/**
 * Compares a game with the repertoire position by position, so move orders and
 * opening names do not matter. Returns null when it is not a Caro-Kann.
 */
export function reviewGame(graph: RepertoireGraph, moves: readonly string[]): GameReview | null {
  let fen = START_FEN;
  let node = graph.nodes.get(graph.rootKey);
  let variation: VariationId | null = null;
  const known: string[] = [];
  const deviations: Deviation[] = [];
  let end: GameReview['end'] | null = null;
  for (const [ply, san] of moves.entries()) {
    const played = playMove(fen, san);
    if (!played) break;
    const next = graph.nodes.get(positionKey(played.fen));
    // Another move order that comes back to the repertoire never left it.
    if (next && end && end.by !== 'user') end = null;
    if (node?.decision) {
      const verdict = judgeMove(node, played.san);
      if (verdict.kind === 'preferred' || verdict.kind === 'accepted') {
        known.push(node.decision.id);
        if (!next) end ??= { by: 'alternative', ply, san: played.san };
      } else {
        const deviation = { ply, positionId: node.decision.id, san: played.san, verdict };
        deviations.push(deviation);
        end ??= { by: 'user', deviation };
      }
    } else if (node && !next && node.edges.length > 0) end ??= { by: 'white', ply, san: played.san };
    // Two moves of Black, or a position after 1...c6, make it a Caro-Kann.
    if (next && next.line.length >= 2) variation = next.line.length === 2 ? 'sidelines' : next.variation;
    fen = played.fen;
    node = next;
  }
  if (!variation) return null;
  // Answering 1.e4 with something else is another opening, not a deviation.
  return { variation, known, deviations, end: end ?? { by: 'nobody', ply: moves.length } };
}

export interface Selection {
  games: Game[];
  skipped: Record<Skipped, number>;
}

/** Keeps the user's Caro-Kann games as Black and counts the others by reason. */
export function selectGames(graph: RepertoireGraph, raw: readonly (RawGame | 'unreadable' | 'variant')[], isUser: (name: string) => boolean, now: number): Selection {
  const skipped: Selection['skipped'] = { unreadable: 0, variant: 0, 'not-black': 0, 'other-opening': 0 };
  const games = new Map<string, Game>();
  for (const g of raw) {
    if (typeof g === 'string') skipped[g]++;
    else if (!isUser(g.black)) skipped['not-black']++;
    else if (!reviewGame(graph, g.moves)) skipped['other-opening']++;
    else games.set(g.id, { ...g, importedAt: now });
  }
  return { games: [...games.values()], skipped };
}

export const isOneOf = (names: readonly string[]) => (name: string): boolean => names.some((n) => n.trim() !== '' && samePlayer(n, name));

export interface GameMiss {
  positionId: string;
  games: number;
  /** When it last happened. */
  lastAt: number;
}

/** Repertoire positions missed in own games and not answered unaided since, the most frequent first. */
export function openGameMisses(reviews: readonly { game: Game; review: GameReview }[], attempts: readonly Attempt[]): GameMiss[] {
  const misses = new Map<string, GameMiss>();
  for (const { game, review } of reviews) {
    // Files often have a date without a time, which may lie a few hours in the future.
    for (const { positionId } of review.deviations) {
      const old = misses.get(positionId);
      misses.set(positionId, { positionId, games: (old?.games ?? 0) + 1, lastAt: Math.max(old?.lastAt ?? 0, Math.min(game.playedAt ?? Infinity, game.importedAt)) });
    }
  }
  for (const a of attempts) if (a.outcome === 'unaided' && !a.repeat && a.at > (misses.get(a.positionId)?.lastAt ?? Infinity)) misses.delete(a.positionId);
  return [...misses.values()].sort((a, b) => b.games - a.games || b.lastAt - a.lastAt);
}

/** Moves of the game that the engine looks at: the opening beyond the repertoire and the early middlegame. */
const LAST_PLY = 60;
const NODES = 120_000;
/** Loss from which on a move becomes an exercise. */
const MISTAKE = 120;
const MAX_MISTAKES = 5;

type Search = (fen: string, options: SearchOptions) => Promise<SearchResult>;

/**
 * Looks for clear mistakes of the user after the prepared line. Those with few
 * good answers become exercises. In positions that are lost or won anyway
 * nothing is reported.
 */
export async function findMistakes(
  graph: RepertoireGraph, game: Game, review: GameReview, search: Search,
  { signal, onProgress }: { signal: AbortSignal; onProgress: (done: number, total: number) => void },
): Promise<{ mistakes: Mistake[]; exercises: Puzzle[] }> {
  const positions = [{ fen: START_FEN, san: '' }];
  for (const san of game.moves) {
    const m = playMove(positions.at(-1)!.fen, san);
    if (!m) break;
    positions.push({ fen: m.fen, san: m.san });
  }
  // Black moves at odd plies. Repertoire positions are trained elsewhere.
  const plies = positions.map((_, i) => i).filter((i) => i % 2 === 1 && i >= 3 && i < Math.min(LAST_PLY, positions.length - 1) && !graph.nodes.get(positionKey(positions[i]!.fen))?.decision);
  const found: { mistake: Mistake; exercise: Puzzle | null }[] = [];
  const limit = (cp: number) => Math.max(-1000, Math.min(1000, cp));
  for (const [i, ply] of plies.entries()) {
    onProgress(i, plies.length);
    const { fen } = positions[ply]!;
    const played = positions[ply + 1]!.san;
    const { scores } = await search(fen, { nodes: NODES, count: 3, signal });
    const best = scores[0];
    if (!best) continue;
    const top = toCp(best);
    const uci = playMove(fen, played)!.uci;
    const own = scores.find((s) => s.pv[0] === uci) ?? (await search(fen, { nodes: NODES, only: uci, signal })).scores[0];
    if (!own) continue;
    const loss = limit(top) - limit(toCp(own));
    if (loss < MISTAKE || top < -300 || toCp(own) > 500) continue;
    const good = scores.filter((s: Score) => limit(top) - limit(toCp(s)) <= 50);
    const accept = good.map((s) => playMove(fen, s.pv[0]!)!.san);
    const reply = own.pv[1] ? playMove(positions[ply + 1]!.fen, own.pv[1]) : null;
    found.push({
      mistake: { ply, san: played, loss, better: accept[0]!, refutation: reply?.san ?? null },
      // With three equally good moves there is nothing special to find.
      exercise: good.length > 2 ? null : {
        id: `own:${game.id}:${ply}`,
        line: positions.slice(1, ply).map((p) => p.san),
        theory: review.end.by === 'user' ? review.end.deviation.ply : review.end.ply,
        mistake: positions[ply]!.san,
        better: '',
        variation: review.variation,
        steps: [{ accept }],
        gain: best.mate !== undefined && best.mate > 0 ? 'mate' : 'position',
        advantage: top,
        cost: loss,
        rating: 0,
        own: { gameId: game.id, played, opponent: game.white, url: game.url },
      },
    });
  }
  onProgress(plies.length, plies.length);
  const worst = found.sort((a, b) => b.mistake.loss - a.mistake.loss).slice(0, MAX_MISTAKES).sort((a, b) => a.mistake.ply - b.mistake.ply);
  return { mistakes: worst.map((f) => f.mistake), exercises: worst.flatMap((f) => f.exercise ?? []) };
}
