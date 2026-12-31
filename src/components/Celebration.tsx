import { useEffect, useState } from 'react';
import { heatOf, levelOf, pointsToday, type Highlight, type Reward, type Score } from '../training/rewards';
import { plural } from './format';

const reducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function describe(highlight: Highlight, { run, total }: Reward): string {
  switch (highlight) {
    case 'level': return `Level ${levelOf(total).level}!`;
    case 'mastered': return 'Mastered!';
    case 'fixed': return 'Mistake fixed!';
    case 'record': return `New record: ${run} in a row!`;
    case 'run': return `${run} in a row!`;
    case 'lucky': return 'Lucky! Points ×3';
  }
}

/** For screen readers, which do not get the decoration. */
export const describeReward = (reward: Reward | undefined): string => (reward ? reward.highlights.map((h) => describe(h, reward)).join(' ') : '');

/** Decoration over the board after a correct move. Hidden from screen readers, never in the way of a click. */
export function Celebration({ square, orientation, reward }: { square: string; orientation: 'white' | 'black'; reward: Reward | undefined }) {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]) - 1;
  const [column, row] = orientation === 'white' ? [file, 7 - rank] : [7 - file, rank];
  const highlights = reward?.highlights ?? [];
  const big = highlights.length > 0;
  const gold = highlights.includes('lucky') || highlights.includes('level');
  const count = big ? 44 : 14 + 5 * heatOf(reward?.run ?? 0);
  return (
    <div className={`celebration${big ? ' big' : ''}${gold ? ' gold' : ''}`} aria-hidden="true" data-testid="celebration">
      <div className="origin" style={{ left: `${column * 12.5 + 6.25}%`, top: `${row * 12.5 + 6.25}%` }}>
        <span className="ring" />
        {big && <span className="ring late" />}
        {Array.from({ length: count }, (_, i) => (
          <i
            key={i}
            style={{
              '--angle': `${(360 / count) * i + (i % 3) * 9}deg`,
              '--distance': `${(big ? 9 : 4) + (i % 4) * (big ? 3 : 1)}rem`,
              '--hue': `${gold ? 38 + (i % 4) * 6 : (i * 67) % 360}`,
            } as React.CSSProperties}
          />
        ))}
      </div>
      {/* Kept away from the edges, so that the number is never cut off. */}
      {reward && reward.points > 0 && <b className="gain" style={{ left: `${Math.min(88, Math.max(12, column * 12.5 + 6.25))}%`, top: `${Math.max(12, row * 12.5)}%` }}>+{reward.points}</b>}
      {/* In the other half of the board, away from the move and its points. */}
      {big && <div className={row < 4 ? 'moment low' : 'moment'}>{highlights.slice(0, 2).map((h) => <b key={h}>{describe(h, reward!)}</b>)}</div>}
    </div>
  );
}

/** Glow around the board during a run of correct moves. */
export function Heat({ run }: { run: number }) {
  const heat = heatOf(run);
  return heat > 0 && <div className={`heat heat-${heat}`} aria-hidden="true" data-testid="heat" />;
}

/** Level and the way to the next one. Always the same height, so that nothing jumps when points are added. */
export function LevelBar({ total, gain = 0 }: { total: number; gain?: number }) {
  const { level, rank, into, size } = levelOf(total);
  return (
    <div className="level" data-testid="level">
      <span><strong>Level {level}</strong> {rank}</span>
      {gain > 0 ? <strong className="gained">+{gain} points</strong> : <span className="hint">{into} of {size} points</span>}
      {/* A new level starts with a new bar instead of running backwards. */}
      <span className="level-bar" aria-hidden="true" key={level}><span style={{ width: `${(into / size) * 100}%` }} /></span>
    </div>
  );
}

/** Counts up to the value once. */
function useCountUp(value: number): number {
  const [shown, setShown] = useState(() => (reducedMotion() ? value : 0));
  useEffect(() => {
    if (reducedMotion()) return;
    const from = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const share = Math.min(1, Math.max(0, now - from) / 900);
      setShown(Math.round(value * (1 - (1 - share) ** 3)));
      if (share < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return shown;
}

/** What a finished session has earned. */
export function SessionReward({ score, sessionId, now, party }: { score: Score; sessionId: string; now: number; party: boolean }) {
  const rewards = [...score.rewards.values()].filter((r) => r.sessionId === sessionId);
  const points = rewards.reduce((sum, r) => sum + r.points, 0);
  const shown = useCountUp(points);
  const count = (h: Highlight) => rewards.filter((r) => r.highlights.includes(h)).length;
  const today = pointsToday(score, now);
  const levels = count('level');
  const moments = [
    levels > 0 && `Level ${levelOf(score.total).level} reached`,
    count('mastered') > 0 && `${plural(count('mastered'), 'position')} mastered`,
    count('fixed') > 0 && `${plural(count('fixed'), 'mistake')} fixed`,
    count('lucky') > 0 && plural(count('lucky'), 'lucky answer'),
  ].filter((m) => m !== false);
  return (
    <section className="earned" aria-label="Points">
      {(party || levels > 0) && <Confetti />}
      <p className="points">
        <span aria-hidden="true">+{shown}</span>
        <span className="visually-hidden" data-testid="session-points">{plural(points, 'point')}</span>
        <span aria-hidden="true"> points</span>
      </p>
      {moments.length > 0 && <ul className="moments" data-testid="moments">{moments.map((m) => <li key={m}>{m}</li>)}</ul>}
      <LevelBar total={score.total} />
      <p className="hint" data-testid="today">Today: {plural(today.points, 'point')}{today.best && <strong className="best"> Your best day so far!</strong>}</p>
    </section>
  );
}

function Confetti() {
  return (
    <div className="confetti" aria-hidden="true" data-testid="confetti">
      {Array.from({ length: 70 }, (_, i) => (
        <i key={i} style={{ '--x': `${(i * 61.8) % 100}vw`, '--delay': `${(i % 14) * 0.09}s`, '--sway': `${((i * 37) % 13) - 6}rem`, '--hue': `${(i * 67) % 360}` } as React.CSSProperties} />
      ))}
    </div>
  );
}
