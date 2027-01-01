import { useEffect, useEffectEvent, useState, type ReactNode } from 'react';
import type { Mark } from '../training/rewards';
import { Sparks } from './Hit';
import type { Cue, SoundName } from './sound';

/** One segment per exercise, marked with what really happened. Shape and pattern differ, not only the color. */
export function SessionStrip({ marks, total, large = false }: { marks: readonly Mark[]; total: number; large?: boolean }) {
  return (
    <div className={large ? 'strip large' : 'strip'} aria-hidden="true" data-testid="strip">
      {Array.from({ length: Math.max(total, marks.length) }, (_, i) => <i key={i} className={marks[i] ?? ''} />)}
    </div>
  );
}

/** Sessions whose replay was already shown, so that coming back from another tab is quiet. */
const replayed = new Set<string>();
const STEP_MS = 90;
const LONGEST_MS = 1800;

/** The session once more: the strip fills up and every recalled move is a note. Any click or key completes it. */
export function SessionReplay({ id, marks, play, children }: { id: string; marks: readonly Mark[]; play: (name: SoundName, cue?: Cue) => void; children?: ReactNode }) {
  const [shown, setShown] = useState(() => (replayed.has(id) ? marks.length : 0));
  const done = shown >= marks.length;
  const perfect = marks.length > 0 && marks.every((m) => m !== 'helped' && m !== 'none');

  const step = useEffectEvent(() => {
    const mark = marks[shown]!;
    const recalled = marks.slice(0, shown + 1).filter((m) => m !== 'helped' && m !== 'none').length;
    if (mark === 'helped' || mark === 'none') play('tick');
    else play('note', { run: recalled });
    if (shown === marks.length - 1) {
      replayed.add(id);
      play('chord', { at: 120 });
    }
    setShown(shown + 1);
  });
  useEffect(() => {
    if (done) return;
    const timer = setInterval(step, Math.min(STEP_MS, LONGEST_MS / marks.length));
    const skip = () => {
      replayed.add(id);
      setShown(marks.length);
    };
    window.addEventListener('pointerdown', skip);
    window.addEventListener('keydown', skip);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pointerdown', skip);
      window.removeEventListener('keydown', skip);
    };
  }, [done, id, marks.length]);

  return (
    <section className={`replay${done ? ' done' : ''}${done && perfect ? ' perfect' : ''}`} aria-label="Session" data-testid="replay">
      <SessionStrip marks={marks.slice(0, shown)} total={marks.length} large />
      {done && perfect && <Sparks count={14} turn={0} style={{ left: '50%', top: '50%' }} />}
      {children}
    </section>
  );
}
