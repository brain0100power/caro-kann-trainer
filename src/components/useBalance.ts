import { useEffect, useState } from 'react';
import { positionKey } from '../chess/position';
import { balanceFrom, finalBalance, type Balance } from '../engine/balance';
import { isAborted, type UciEngine } from '../engine/uci';

export type ShownBalance =
  | Balance
  /** Not known yet. */
  | null
  | 'unavailable'
  /** Switched off. */
  | undefined;

const NODES = 250_000;
/** Shallower scores jump around too much to be shown. */
const MIN_DEPTH = 8;

/** Balance of a position: computed in advance if possible, otherwise by the engine in the background. */
export function useBalance(fen: string, { enabled, known, engine }: { enabled: boolean; known: ReadonlyMap<string, Balance>; engine: () => UciEngine }): ShownBalance {
  const key = positionKey(fen);
  const stored = finalBalance(fen) ?? known.get(key);
  const [live, setLive] = useState<{ key: string; balance: Balance | 'unavailable' } | null>(null);
  const needed = enabled && !stored;
  useEffect(() => {
    if (!needed) return;
    const controller = new AbortController();
    engine()
      .search(fen, { nodes: NODES, signal: controller.signal, onUpdate: (s) => s.depth >= MIN_DEPTH && setLive({ key, balance: balanceFrom(s, fen) }) })
      .then(({ scores }) => scores[0] && !controller.signal.aborted && setLive({ key, balance: balanceFrom(scores[0], fen) }))
      .catch((e: unknown) => {
        if (!isAborted(e) && !controller.signal.aborted) setLive({ key, balance: 'unavailable' });
      });
    return () => controller.abort();
  }, [needed, fen, key, engine]);
  if (!enabled) return undefined;
  // A result for an earlier position is never shown.
  return stored ?? (live?.key === key ? live.balance : null);
}
