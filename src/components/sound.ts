import type { Volume } from '../settings/settings';
import { MILESTONE, type Reward } from '../training/rewards';

export type SoundName = PieceSound | 'correct' | 'milestone' | 'special' | 'levelup' | 'wrong' | 'finish';
export type PieceSound = 'move' | 'capture' | 'check';
export const pieceSound = (san: string): PieceSound => (/[+#]/.test(san) ? 'check' : san.includes('x') ? 'capture' : 'move');
/** `step` raises the pitch, so that a run of correct answers climbs. */
export type PlaySound = (name: SoundName, volume: Volume, step?: number) => void;

/** The sound for a correct answer. Without a reward, it is a plain one. */
export function rewardSound(reward: Pick<Reward, 'highlights' | 'run'> | undefined): [SoundName, number] {
  const has = (...list: Reward['highlights']) => reward?.highlights.some((h) => list.includes(h));
  const run = reward?.run ?? 0;
  if (has('level')) return ['levelup', 0];
  if (has('mastered', 'fixed', 'lucky')) return ['special', 0];
  if (has('record', 'run')) return ['milestone', Math.floor(run / MILESTONE) - 1];
  return ['correct', Math.max(run - 1, 0)];
}

const GAIN: Record<Volume, number> = { off: 0, quiet: 0.25, normal: 0.7 };
/** Major pentatonic: every combination of these notes sounds pleasant. */
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const C5 = 523.25;
const pitch = (step: number): number => C5 * 2 ** (SCALE[Math.min(step, SCALE.length - 1)]! / 12);

/**
 * All sounds are synthesized, so there are no files to load. Browsers allow
 * sound only after the first click or key press, which every move already is.
 */
export function createPlayer(): PlaySound {
  let context: AudioContext | null = null;
  let master: AudioNode;

  return (name, volume, step = 0) => {
    if (volume === 'off' || typeof AudioContext === 'undefined') return;
    try {
      if (!context) {
        context = new AudioContext();
        // Many notes at once would otherwise distort.
        master = context.createDynamicsCompressor();
        master.connect(context.destination);
      }
      const ctx = context;
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
      const out = ctx.createGain();
      out.gain.value = GAIN[volume];
      out.connect(master);
      const start = ctx.currentTime + 0.005;

      const note = (frequency: number, at: number, length: number, level: number, type: OscillatorType = 'sine') => {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = type;
        osc.frequency.value = frequency;
        env.gain.setValueAtTime(0, start + at);
        env.gain.linearRampToValueAtTime(level, start + at + 0.008);
        env.gain.exponentialRampToValueAtTime(0.0001, start + at + length);
        osc.connect(env).connect(out);
        osc.start(start + at);
        osc.stop(start + at + length + 0.02);
      };
      const bell = (frequency: number, at: number, length: number) => {
        note(frequency, at, length, 0.3, 'triangle');
        note(frequency * 2, at, length * 0.6, 0.1);
        note(frequency * 3, at, length * 0.3, 0.04);
      };
      /** A short, deep push that is felt more than heard. */
      const thump = (at: number, level: number) => {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.frequency.setValueAtTime(160, start + at);
        osc.frequency.exponentialRampToValueAtTime(55, start + at + 0.12);
        env.gain.setValueAtTime(level, start + at);
        env.gain.exponentialRampToValueAtTime(0.0001, start + at + 0.2);
        osc.connect(env).connect(out);
        osc.start(start + at);
        osc.stop(start + at + 0.22);
      };
      /** Quick notes running up, like glitter. */
      const sparkle = (at: number, notes: number) => {
        for (let i = 0; i < notes; i++) note(pitch(4 + (i % 7)) * 2, at + i * 0.045, 0.3, 0.07);
      };
      /** A piece touching a wooden board. */
      const knock = (at: number, level: number, frequency: number) => {
        const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.05), ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 6;
        const noise = ctx.createBufferSource();
        noise.buffer = buffer;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = frequency;
        const env = ctx.createGain();
        env.gain.value = level;
        noise.connect(filter).connect(env).connect(out);
        noise.start(start + at);
        note(190, at, 0.07, level * 0.35);
      };

      switch (name) {
        case 'move':
          knock(0, 0.9, 1400);
          break;
        case 'capture':
          knock(0, 1, 2100);
          knock(0.05, 0.8, 1100);
          break;
        case 'check':
          knock(0, 1, 1700);
          note(880, 0.03, 0.16, 0.22, 'triangle');
          note(1174.7, 0.12, 0.26, 0.22, 'triangle');
          break;
        // The sounds below are played on top of the sound of the piece.
        case 'correct':
          thump(0.04, 0.5);
          bell(pitch(Math.min(step, 8)), 0.05, 0.35);
          bell(pitch(Math.min(step, 8) + 2), 0.13, 0.5);
          if (step >= 2) sparkle(0.2, Math.min(step, 6));
          break;
        case 'milestone':
          // Longer runs sound higher and end in more glitter.
          thump(0.04, 0.6);
          [0, 2, 3, 5, 7].forEach((n, i) => bell(pitch(n + Math.min(step, 2)), 0.05 + i * 0.075, 0.55));
          thump(0.45, 0.8);
          [5, 7, 8].forEach((n) => bell(pitch(n), 0.45, 1.1));
          sparkle(0.55, 6 + 3 * Math.min(step, 3));
          break;
        case 'special':
          thump(0.04, 0.6);
          [3, 5, 6, 8].forEach((n, i) => bell(pitch(n), 0.05 + i * 0.06, 0.5));
          sparkle(0.3, 10);
          break;
        case 'levelup':
          [0, 0, 0].forEach((n, i) => { thump(0.05 + i * 0.12, 0.6); bell(pitch(n), 0.05 + i * 0.12, 0.25); });
          thump(0.45, 0.9);
          [0, 2, 3, 5].forEach((n) => bell(pitch(n), 0.45, 0.7));
          thump(0.85, 0.9);
          [2, 3, 5, 7].forEach((n) => bell(pitch(n), 0.85, 1.8));
          sparkle(1, 14);
          break;
        case 'wrong':
          knock(0, 0.6, 900);
          note(233, 0.05, 0.22, 0.22, 'triangle');
          note(185, 0.17, 0.32, 0.22, 'triangle');
          break;
        case 'finish':
          [0, 2, 3, 5].forEach((n, i) => bell(pitch(n), i * 0.11, 0.6));
          [0, 2, 3, 5].forEach((n) => bell(pitch(n), 0.5, 1.6));
          break;
      }
    } catch (e) {
      // Sound is never worth interrupting an exercise.
      console.warn('Sound failed', e);
    }
  };
}
