import type { Volume } from '../settings/settings';
import { MILESTONE, type Tier } from '../training/rewards';

export type PieceSound = 'move' | 'capture' | 'check';
export type SoundName =
  | PieceSound
  | 'wrong'
  /** Correct moves, from weak to strong. */
  | 'helped' | 'echo' | 'clean' | 'hard' | 'phrase' | 'big' | 'blow'
  /** Replay of a session: a note for a recalled move, a tick for the others, a chord at the end. */
  | 'note' | 'tick' | 'chord';
export const pieceSound = (san: string): PieceSound => (/[+#]/.test(san) ? 'check' : san.includes('x') ? 'capture' : 'move');

export interface Cue {
  /** Correct answers in a row, including this one. Each is the next note of a phrase. */
  run?: number;
  /** Delay in milliseconds. */
  at?: number;
}
export type PlaySound = (name: SoundName, volume: Volume, cue?: Cue) => void;

/** Time from the accepted move until the piece lands. Picture and sound wait for it together. */
export const IMPACT_MS = 90;

/** The sound for a correct answer. A rare event replaces the end of a phrase. */
export function tierSound(tier: Tier, run: number): SoundName {
  if (tier === 'mastered' || tier === 'fixed') return 'big';
  if (tier === 'echo' || tier === 'helped') return tier;
  return run > 0 && run % MILESTONE === 0 ? 'phrase' : tier === 'hard' ? 'hard' : 'clean';
}

const VOLUME: Record<Volume, number> = { off: 0, quiet: 0.3, normal: 0.8 };
/** D major pentatonic: every combination of these notes sounds pleasant. In semitones above D5. */
const SCALE = [0, 2, 4, 7, 9];
const D5 = 587.33;
const semitones = (n: number): number => 2 ** (n / 12);
const scaleNote = (i: number): number => D5 * semitones(SCALE[i % SCALE.length]! + 12 * Math.floor(i / SCALE.length));
const D_CHORD = [587.33, 739.99, 880, 1174.66];

/** Noise that fades out: what a small room answers. */
function impulse(ctx: BaseAudioContext): AudioBuffer {
  const seconds = 1.2;
  const buffer = ctx.createBuffer(2, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
  for (const channel of [0, 1]) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
  }
  return buffer;
}

/**
 * All sounds are synthesized, so there are no files to load. Browsers allow
 * sound only after the first click or key press, which every move already is.
 */
export function createPlayer(createContext: () => BaseAudioContext = () => new AudioContext()): PlaySound {
  let setup: { ctx: BaseAudioContext; dry: AudioNode; room: AudioNode } | null = null;

  const prepare = () => {
    const ctx = createContext();
    // Keeps many notes at once from distorting.
    const dry = ctx.createDynamicsCompressor();
    dry.threshold.value = -14;
    dry.knee.value = 6;
    dry.ratio.value = 4;
    dry.attack.value = 0.003;
    dry.release.value = 0.15;
    dry.connect(ctx.destination);
    const room = ctx.createConvolver();
    room.buffer = impulse(ctx);
    room.connect(dry);
    return { ctx, dry, room };
  };

  return (name, volume, { run = 1, at = 0 } = {}) => {
    if (volume === 'off' || typeof AudioContext === 'undefined') return;
    try {
      setup ??= prepare();
      const { ctx, dry, room } = setup;
      if (ctx instanceof AudioContext && ctx.state === 'suspended') void ctx.resume().catch(() => {});
      const out = ctx.createGain();
      out.gain.value = VOLUME[volume];
      out.connect(dry);
      const start = ctx.currentTime + 0.005 + at / 1000;
      const reverb = (amount: number) => {
        const send = ctx.createGain();
        send.gain.value = amount;
        out.connect(send).connect(room);
      };

      /** A tone that begins at once and fades. `to` lets it glide to another pitch. */
      const tone = (frequency: number, when: number, length: number, level: number, { type = 'sine', to, attack = 0.004 }: { type?: OscillatorType; to?: number; attack?: number } = {}) => {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(frequency, start + when);
        if (to) osc.frequency.exponentialRampToValueAtTime(to, start + when + length);
        env.gain.setValueAtTime(0, start + when);
        env.gain.linearRampToValueAtTime(level, start + when + attack);
        env.gain.exponentialRampToValueAtTime(level / 1000, start + when + length);
        osc.connect(env).connect(out);
        osc.start(start + when);
        osc.stop(start + when + length + 0.02);
      };
      const noise = (type: BiquadFilterType, frequency: number, when: number, length: number, level: number) => {
        const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        const filter = ctx.createBiquadFilter();
        filter.type = type;
        filter.frequency.value = frequency;
        const env = ctx.createGain();
        env.gain.value = level;
        source.connect(filter).connect(env).connect(out);
        source.start(start + when);
      };
      /** A soft stick on a wooden bar. No two hits are quite the same. */
      const mallet = (note: number, when: number, level: number, length = 0.42) => {
        const f = note * 2 ** ((Math.random() * 10 - 5) / 1200);
        const l = level * 10 ** ((Math.random() * 2 - 1) / 20);
        tone(f, when, length, l);
        tone(4 * f, when, 0.09, l * 0.25);
        tone(2 * f, when, 0.18, l * 0.15);
        noise('highpass', 3000, when, 0.008, l * 0.4);
      };
      /** Weight for the big moments. The middle part is what the speaker of a phone can play. */
      const hit = (level: number) => {
        tone(180, 0, 0.16, level, { to: 90 });
        tone(293.66, 0, 0.18, level * 0.5, { type: 'triangle' });
        noise('lowpass', 900, 0, 0.07, level);
      };
      /** A piece touching a wooden board. */
      const knock = (when: number, level: number, frequency: number) => {
        noise('bandpass', frequency, when, 0.05, level);
        tone(190, when, 0.07, level * 0.35);
      };

      const place = Math.max(run, 1) - 1;
      // Long runs sound higher and fuller, not louder.
      const round = Math.min(2, Math.floor(place / MILESTONE));
      const lift = semitones(2 * round);
      const note = scaleNote(place % MILESTONE) * lift;
      const full = () => {
        if (round >= 1) tone(note / 2, 0, 0.42, 0.14);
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
          tone(880, 0.03, 0.16, 0.14, { type: 'triangle' });
          tone(1174.66, 0.12, 0.26, 0.14, { type: 'triangle' });
          break;
        // The sounds below are played on top of the sound of the piece.
        case 'clean':
          reverb(round >= 2 ? 0.35 : 0.15);
          mallet(note, 0, 0.55);
          full();
          break;
        case 'hard':
          reverb(0.4);
          mallet(note, 0, 0.52);
          mallet(note * 1.5, 0.07, 0.3);
          full();
          break;
        case 'phrase':
          reverb(0.4);
          D_CHORD.forEach((f, i) => mallet(f * lift, i * 0.018, 0.22, 0.7));
          full();
          break;
        case 'big':
          reverb(0.45);
          hit(0.5);
          [587.33, 880, 1174.66, 1479.98].forEach((f, i) => mallet(f, [0, 0.08, 0.16, 0.3][i]!, 0.28, i === 3 ? 1.2 : 0.6));
          break;
        case 'blow':
          reverb(0.45);
          hit(0.62);
          [293.66, ...D_CHORD].forEach((f) => mallet(f, 0.09, 0.22, 1.4));
          break;
        case 'echo':
          reverb(0.15);
          mallet(note, 0, 0.24);
          break;
        case 'helped':
          tone(D5, 0, 0.25, 0.14, { type: 'triangle' });
          break;
        case 'wrong':
          noise('bandpass', 600, 0, 0.03, 0.4);
          tone(196, 0, 0.12, 0.2, { type: 'triangle' });
          break;
        case 'note':
          reverb(0.2);
          // Up to two octaves, then down again, so that long sessions stay in a pleasant range.
          mallet(scaleNote(10 - Math.abs(10 - (place % 20))) / 2, 0, 0.18);
          break;
        case 'tick':
          noise('bandpass', 1800, 0, 0.02, 0.4);
          break;
        case 'chord':
          reverb(0.45);
          [293.66, ...D_CHORD].forEach((f, i) => mallet(f, i * 0.018, 0.22, 1.4));
          break;
      }
    } catch (e) {
      // Sound is never worth interrupting an exercise.
      console.warn('Sound failed', e);
    }
  };
}
