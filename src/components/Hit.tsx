import { useLayoutEffect, useRef, type CSSProperties, type RefObject } from 'react';
import { MILESTONE, phraseOf, type Tier } from '../training/rewards';
import { IMPACT_MS } from './sound';

export type HitKind = 'clean' | 'hard' | 'big' | 'blow' | 'echo' | 'helped';
export const kindOf = (tier: Tier): HitKind => (tier === 'mastered' || tier === 'fixed' ? 'big' : tier === 'none' ? 'helped' : tier);

const moves = (): boolean => !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Short touch feedback, where the device has it. */
export const buzz = (kind: HitKind): void => {
  if (kind === 'helped' || kind === 'echo') return;
  // Not available on iPhones.
  navigator.vibrate?.(kind === 'big' || kind === 'blow' ? [10, 40, 30] : 12);
};

/** Column and row of a square as seen from the top left. */
function place(square: string, orientation: 'white' | 'black'): [number, number] {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]) - 1;
  return orientation === 'white' ? [file, 7 - rank] : [7 - file, rank];
}
const at = ([column, row]: [number, number]): CSSProperties => ({ left: `${column * 12.5}%`, top: `${row * 12.5}%` });

const LIFT: Record<HitKind, number> = { clean: 1.28, hard: 1.28, big: 1.28, blow: 1.45, echo: 1.28, helped: 1.1 };

/**
 * The piece rises, lands at `IMPACT_MS` and settles. The board library moves
 * it to its new square shortly before that, or at once if it was dragged.
 */
function useSlam(overlay: RefObject<HTMLElement | null>, from: string, to: string, kind: HitKind, phrase: boolean) {
  useLayoutEffect(() => {
    const board = overlay.current?.closest('.board');
    if (!board || !moves()) return;
    const piece = (square: string) => board.querySelector(`[data-square="${square}"] [data-piece^="b"] svg`);
    const running: Animation[] = [];
    const lift = LIFT[kind];
    const began = performance.now();
    const rise = piece(from)?.animate([{ transform: 'scale(1)' }, { transform: `scale(${lift})` }], { duration: IMPACT_MS, easing: 'ease-out' });
    if (rise) running.push(rise);
    let frame = requestAnimationFrame(function land() {
      const landed = piece(to);
      const passed = performance.now() - began;
      if (!landed) {
        if (passed < 400) frame = requestAnimationFrame(land);
        return;
      }
      // Starts where the rise has got to, so that a late frame is not seen.
      const settle = landed.animate(
        [
          { transform: 'scale(1)', offset: 0 },
          { transform: `scale(${lift})`, offset: 0.25 },
          { transform: 'scale(0.9)', offset: 0.375 },
          { transform: 'scale(1.08)', offset: 0.7 },
          { transform: 'scale(1)', offset: 1 },
        ],
        { duration: 240, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' },
      );
      settle.currentTime = Math.min(passed, IMPACT_MS);
      running.push(settle);
    });
    const shake = kind === 'blow';
    const grow = kind === 'big' ? 1.03 : phrase ? 1.018 : null;
    if (shake) {
      running.push(board.animate([0, 5, -5, 4, -4, 2, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 240, delay: IMPACT_MS }));
    } else if (grow) {
      running.push(board.animate([{ transform: 'scale(1)' }, { transform: `scale(${grow})` }, { transform: 'scale(1)' }], { duration: 240, delay: IMPACT_MS, easing: 'ease-out' }));
    }
    return () => {
      cancelAnimationFrame(frame);
      for (const a of running) a.cancel();
    };
  }, [overlay, from, to, kind, phrase]);
}

interface Ripple {
  /** Milliseconds after the move. */
  delay: number;
  /** Highest opacity. */
  peak: number;
}
const RIPPLE = { perSquare: 28, rise: 30, fade: 150 };

/**
 * The wave of light. The canvas has one pixel per square and is scaled up, so
 * that it costs next to nothing even on a slow phone.
 */
function Wave({ target: [column, row], ripples }: { target: [number, number]; ripples: readonly Ripple[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const plan = JSON.stringify(ripples);
  useLayoutEffect(() => {
    const element = canvas.current!;
    const context = element.getContext('2d');
    if (!context || !moves()) return;
    const waves = JSON.parse(plan) as Ripple[];
    const color = getComputedStyle(element).color;
    const end = Math.max(...waves.map((w) => w.delay)) + RIPPLE.perSquare * Math.hypot(7, 7) + RIPPLE.rise + RIPPLE.fade;
    element.hidden = false;
    // Only used as a clock that runs in step with the other animations.
    const clock = element.animate([{ opacity: 1 }, { opacity: 1 }], { duration: end, fill: 'forwards' });
    let frame = requestAnimationFrame(function draw() {
      const now = Number(clock.currentTime ?? 0);
      context.clearRect(0, 0, 8, 8);
      context.fillStyle = color;
      for (let x = 0; x < 8; x++) {
        for (let y = 0; y < 8; y++) {
          const distance = Math.hypot(x - column, y - row);
          const light = Math.max(...waves.map(({ delay, peak }) => {
            const t = now - delay - RIPPLE.perSquare * distance;
            return t <= 0 ? 0 : peak * (t < RIPPLE.rise ? t / RIPPLE.rise : Math.max(0, 1 - (t - RIPPLE.rise) / RIPPLE.fade) ** 2);
          }));
          if (light <= 0) continue;
          context.globalAlpha = light;
          context.fillRect(x, y, 1, 1);
        }
      }
      if (now < end) frame = requestAnimationFrame(draw);
      else element.hidden = true;
    });
    return () => {
      cancelAnimationFrame(frame);
      clock.cancel();
      element.hidden = true;
    };
  }, [column, row, plan]);
  return <canvas ref={canvas} className="wave" width={8} height={8} hidden />;
}

interface Props {
  move: { from: string; to: string };
  orientation: 'white' | 'black';
  kind: HitKind;
  /** Completes five in a row. */
  phrase?: boolean;
  /** Strength of the wave, for moves that build up to a final blow. */
  power?: number;
  /** One word for a rare event. */
  label?: string;
  /** Where the sparks start, if not from the move. */
  source?: string;
}

/**
 * A correct move hits the board: the piece lands and a wave of light runs from
 * it across the squares. Hidden from screen readers, never in the way of a click.
 */
export function Hit({ move, orientation, kind, phrase = false, power, label, source }: Props) {
  const overlay = useRef<HTMLDivElement>(null);
  useSlam(overlay, move.from, move.to, kind, phrase);
  const target = place(move.to, orientation);
  const [column, row] = target;
  const big = kind === 'big' || kind === 'blow';
  const ripples: Ripple[] = kind === 'echo' || kind === 'helped' ? [] : [{ delay: IMPACT_MS, peak: power ?? (big ? 0.9 : kind === 'hard' ? 0.8 : 0.65) }];
  if (phrase || kind === 'hard') ripples.push({ delay: IMPACT_MS + 140, peak: phrase ? 0.85 : 0.45 });
  const sparks = kind === 'blow' ? 14 : kind === 'big' ? 10 : 0;
  return (
    <div ref={overlay} className={`hit ${kind}`} aria-hidden="true" data-testid="hit" data-kind={kind}>
      {big && <div className="veil"><i style={at(target)} /></div>}
      {ripples.length > 0 && <Wave target={target} ripples={ripples} />}
      <i className="target" style={at(target)} />
      <b className="badge" style={at(target)}>✓</b>
      {sparks > 0 && <Sparks count={sparks} style={at(source ? place(source, orientation) : target)} turn={column * 47 + row * 31} />}
      {label && <div className={row < 4 ? 'word low' : 'word'}><b>{label}</b></div>}
    </div>
  );
}

/** Golden splinters. `turn` makes them fly differently each time. */
export function Sparks({ count, style, turn }: { count: number; style?: CSSProperties; turn: number }) {
  return (
    <div className="sparks" style={style} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <i key={i} style={{ '--angle': `${turn + i * 137.5}deg`, '--distance': `${1.5 + ((i * 7 + turn) % 9) / 4}` } as CSSProperties} />
      ))}
    </div>
  );
}

/** Marks a wrong move briefly. */
export function Miss({ square, orientation }: { square: string; orientation: 'white' | 'black' }) {
  const overlay = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!moves()) return;
    const shake = overlay.current?.closest('.board')?.animate([0, 4, -4, 3, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 220 });
    return () => shake?.cancel();
  }, []);
  return (
    <div ref={overlay} className="hit miss" aria-hidden="true" data-testid="miss">
      <b className="badge" style={at(place(square, orientation))}>✕</b>
    </div>
  );
}

/**
 * Five segments above the board. Each correct move in a row fills one, and the
 * fifth completes the phrase. `before` is the run before the current exercise.
 */
export function PhraseBar({ before, state }: { before: number; state: 'open' | 'hit' | 'broken' }) {
  const { filled, round } = phraseOf(before);
  const shown = state === 'hit' ? filled + 1 : filled;
  const complete = shown === MILESTONE;
  const run = state === 'hit' ? before + 1 : state === 'open' ? before : 0;
  return (
    <div className={`phrase round-${Math.min(round, 2)}${complete ? ' complete' : ''}${state === 'broken' ? ' broken' : ''}`} data-testid="phrase" data-filled={state === 'broken' ? 0 : shown}>
      {Array.from({ length: MILESTONE }, (_, i) => (
        <i key={i} aria-hidden="true" className={i < shown ? (state === 'hit' && i === shown - 1 ? 'on new' : 'on') : ''} style={{ '--turn': shown - 1 - i } as CSSProperties} />
      ))}
      {run >= 2 && <span className="visually-hidden" data-testid="combo">{run} in a row</span>}
    </div>
  );
}
