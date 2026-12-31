import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { replayLine, type PlayedMove, type ReplayPosition } from '../chess/position';

export interface Replay {
  positions: ReplayPosition[];
  ply: number;
  /** Whether the current position is on the board, not an earlier one. */
  live: boolean;
  goTo: (ply: number) => void;
}

/** Left and right arrow keys step through the moves, except while typing. */
export function useArrowKeys(step: (by: -1 | 1) => void): void {
  const onStep = useEffectEvent(step);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLSelectElement || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLInputElement && e.target.value !== '') return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      onStep(e.key === 'ArrowLeft' ? -1 : 1);
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/**
 * Lets the user look at earlier positions of a line. When the line changes, the
 * board returns to the newest position, or to `start` if that is given.
 */
export function useReplay(line: readonly string[], onStep: (move: PlayedMove | null) => void, start?: number): Replay {
  const key = line.join(' ');
  const positions = useMemo(() => replayLine(key ? key.split(' ') : []), [key]);
  const [view, setView] = useState<{ key: string; ply: number } | null>(null);
  const last = positions.length - 1;
  const ply = view?.key === key ? view.ply : Math.min(last, start ?? last);
  const goTo = (to: number) => {
    const next = Math.max(0, Math.min(last, to));
    if (next === ply) return;
    // Going back undoes a move, so it sounds like one.
    onStep(next > ply ? positions[next]!.move : null);
    setView({ key, ply: next });
  };
  useArrowKeys((by) => goTo(ply + by));
  return { positions, ply, live: ply === last, goTo };
}
