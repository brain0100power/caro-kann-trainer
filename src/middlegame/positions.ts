import type { VariationId } from '../repertoire/types';

export interface MiddlegameStart {
  /** Repertoire position that the game starts from, after Black's repertoire move. */
  from: string;
  title: string;
  variation: VariationId;
  /** What matters in the position. */
  structure: string;
  goals: string[];
  /** What White usually tries. */
  watch: string;
}

/** Any position from the given variations, but not the same one twice in a row. */
export function randomMiddlegame(variations: readonly VariationId[], last: string | null, random: () => number): MiddlegameStart {
  const suitable = middlegames.filter((m) => variations.includes(m.variation));
  const other = suitable.filter((m) => m.from !== last);
  const list = other.length > 0 ? other : suitable.length > 0 ? suitable : middlegames;
  return list[Math.floor(random() * list.length)]!;
}

/** Positions at the end of the main lines, where the opening is over and plans matter. */
export const middlegames: readonly MiddlegameStart[] = [
  {
    from: 'adv-short-cxd4', title: 'Pressure on d4', variation: 'advance',
    structure: 'White has a closed chain on d4 and e5. The d4-pawn is its base and can no longer be protected by a pawn.',
    goals: ['Attack d4 with ...Qb6 and the c6-knight.', 'Trade or chase the f3-knight, which protects d4: ...Bg4 helps.', 'Bring a rook to the open c-file.'],
    watch: 'White has more space on the kingside and may push pawns there.',
  },
  {
    from: 'adv-short-oo-nxd4', title: 'The lonely e5-pawn', variation: 'advance',
    structure: 'White recaptured with the knight, so no pawn protects e5 any more, unless White plays f4.',
    goals: ['Finish development: the e7-knight has to move before the f8-bishop can come out.', 'Choose the moment for ...Nxd4 with care: after cxd4 a pawn protects e5 again.', 'Put pressure on e5.'],
    watch: 'White can protect e5 with f4 and then gain space with g4.',
  },
  {
    from: 'adv-short-bxc6', title: 'Two bishops and a half-open b-file', variation: 'advance',
    structure: 'White gave the light-squared bishop for a knight. You have both bishops and a half-open b-file, but the pawns on a6 and c6 need care.',
    goals: ['Drive the d4-knight away with ...c5.', 'Use the half-open b-file against b2.', 'Free the f8-bishop, but remember: as long as the d4-knight attacks c6, the e7-knight has to protect it.'],
    watch: 'White wants to blockade the pawns on the dark squares, above all on c5.',
  },
  {
    from: 'cla-kb1-ne4', title: 'Opposite castling', variation: 'classical',
    structure: 'White castled queenside, you castled kingside. After White takes back on e4, your position is compact and has no weak pawns.',
    goals: ['Attack the queen on e4 with ...Nf6 and win time.', 'Open the centre or the c-file with ...c5.', 'Exchange pieces: that takes the force out of an attack.'],
    watch: 'White wants to open the g-file with g4-g5, because your pawn stands on h6.',
  },
  {
    from: 'cla-main-oo', title: 'Free your game with ...c5', variation: 'classical',
    structure: 'White has more space with the pawn on d4. Your pawns on c6 and e6 are solid but passive.',
    goals: ['Play ...Be7 and castle.', 'Prepare ...c5 to exchange the d4-pawn.', 'Avoid new weaknesses: White\'s pawn on h5 already cramps your kingside.'],
    watch: 'White would like to settle a knight on e5, or play c4 and later d5.',
  },
  {
    from: 'exc-nf3-oo', title: 'Minority attack', variation: 'exchange',
    structure: 'White has a half-open e-file, you have a half-open c-file. Your two queenside pawns can attack three white ones.',
    goals: ['Develop with ...Bd6 and castle.', 'Prepare ...b5-b4 to give White a weak pawn on c3 or d4.', 'Keep an eye on e5, the best square for a white knight.'],
    watch: 'White plays for the kingside, often with a knight on e5.',
  },
  {
    from: 'exc-h3-dxe5', title: 'Playing with an isolated pawn', variation: 'exchange',
    structure: 'Your d5-pawn is isolated. In return your pieces are active and the lines are open.',
    goals: ['Develop fast and castle.', 'Consider ...Nxd3+: White then has only one bishop against your two.', 'Keep pieces on the board: the isolated pawn is weakest in an endgame.'],
    watch: 'White wants to exchange pieces and to put one on d4, in front of your pawn.',
  },
  {
    from: 'pan-bd3-bg5', title: 'Against the isolated pawn', variation: 'panov',
    structure: 'White has an isolated pawn on d4 and active pieces. You have a solid position without weaknesses.',
    goals: ['Control d5, so that the pawn cannot advance.', 'Develop with ...Nbd7 and ...Rc8. After ...Nc6 White may push d5 at once.', 'Exchange minor pieces: every trade makes the pawn weaker.'],
    watch: 'White dreams of the break d5 and of an attack on your king.',
  },
  {
    from: 'pan-bd2-bd3', title: 'The knight on d5', variation: 'panov',
    structure: 'Your knight blockades the isolated pawn on d4. White has free development and open lines.',
    goals: ['Keep a piece on d5 or control the square.', 'Finish development: the c8-bishop needs a way out, for example after ...b6.', 'Retreat with ...Be7 or ...Nf6 when that helps your king.'],
    watch: 'The d3-bishop and the queen can aim at h7.',
  },
  {
    from: 'fan-bd2', title: 'Breaking the big centre', variation: 'fantasy',
    structure: 'White has a broad centre on d4 and e4, but f3 takes the best square from the g1-knight.',
    goals: ['Castle soon.', 'Attack the centre with ...c5.', 'Exchange the light-squared bishop with ...b6 and ...Ba6.'],
    watch: 'White may gain space with e5, ask your bishop with a3, and castle queenside.',
  },
  {
    from: 'fan-nc3-e5', title: 'A French centre', variation: 'fantasy',
    structure: 'The centre is closed as in the French Defence. White has space, you attack the chain at d4.',
    goals: ['Develop with ...Ne7 and ...Nbc6 and put pressure on d4.', 'If White plays a3, take on c3 and damage the pawns.', 'Look for a way to trade the c8-bishop, which stands behind your pawns.'],
    watch: 'White often asks the b4-bishop with a3.',
  },
  {
    from: 'tkn-d3-be2', title: 'Solid against the bishop pair', variation: 'two-knights',
    structure: 'White has both bishops. Your pawns on c6, d5 and e6 leave them little to do.',
    goals: ['Develop the f8-bishop to d6 or b4 and castle.', 'Keep the position closed as long as White is better developed.', 'Exchange a pair of minor pieces when you can.'],
    watch: 'White may castle queenside and push the g- and h-pawns.',
  },
  {
    from: 'sid-c4-bb5', title: 'Win back the d5-pawn', variation: 'sidelines',
    structure: 'White is a pawn up for the moment, but no other white pawn can protect the one on d5.',
    goals: ['Ask the bishop with ...a6 what it wants.', 'Take the d5-pawn with ...Nxd5 at the right time.', 'Consider ...g6 and ...Bg7 to develop.'],
    watch: 'White tries to hold d5 with Nc3 and Qb3 or Qf3 and to win time.',
  },
  {
    from: 'sid-d3-g3', title: 'You have the centre', variation: 'sidelines',
    structure: 'White set up quietly. You own the centre with pawns on d5 and e5.',
    goals: ['Castle and put a rook on e8.', 'Keep the pawns side by side as long as possible.', 'Gain space on the queenside with ...a5.'],
    watch: 'White will attack the centre with exd5, c4 or d4 at the right moment.',
  },
];
