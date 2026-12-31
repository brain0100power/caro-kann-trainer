import type { Attempt } from '../src/training/attempts';
import type { Outcome } from '../src/training/exercise';

export { seeded } from '../src/training/random';

/** Local time on the given day of January 2026. */
export const at = (day: number, hour = 18, minute = 0): number => new Date(2026, 0, day, hour, minute).getTime();

let nextId = 0;
export const attempt = (positionId: string, when: number, outcome: Outcome, extra: Partial<Attempt> = {}): Attempt => ({
  id: `a${nextId++}`, sessionId: 's', positionId, at: when, outcome, hints: outcome === 'hinted' ? 2 : 0, wrongMoves: [], answer: null, durationMs: 1, repeat: false, repertoireVersion: '1', ...extra,
});
