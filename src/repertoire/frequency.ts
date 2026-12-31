/**
 * How often White is expected to choose a move, as judged by the author.
 * These are NOT statistics. They only order the training until measured game
 * data is available, and the app must always label them as an estimate.
 */
export type Frequency = 'main' | 'common' | 'occasional' | 'rare';

/** Relative weights: only their ratio matters. */
export const FREQUENCY_WEIGHT: Record<Frequency, number> = { main: 20, common: 6, occasional: 2, rare: 1 };

/** Key: moves before White's choice. Positions not listed here treat all covered moves alike. */
export const whiteFrequencies: Record<string, Record<string, Frequency>> = {
  'e4 c6': { d4: 'main', Nc3: 'occasional', Nf3: 'occasional', Bc4: 'occasional', c4: 'rare', d3: 'rare', f4: 'rare' },
  'e4 c6 d4 d5': { e5: 'common', exd5: 'common', Nc3: 'common', Nd2: 'occasional', f3: 'occasional', Bd3: 'rare' },
  'e4 c6 Nc3 d5': { d4: 'common', Nf3: 'common', exd5: 'occasional', Qf3: 'rare' },
  'e4 c6 d4 d5 e5 Bf5': { Nf3: 'common', Bd3: 'common', Nc3: 'occasional', h4: 'occasional', c3: 'occasional', g4: 'rare', c4: 'rare', Be3: 'rare' },
  'e4 c6 d4 d5 Nc3 dxe4': { Nxe4: 'main', f3: 'rare' },
  'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5': { Ng3: 'main', Nc5: 'rare', Bd3: 'rare' },
  'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6': { Nf3: 'common', h4: 'common', Bc4: 'occasional', N1e2: 'rare' },
  'e4 c6 d4 d5 exd5 cxd5': { Nf3: 'common', Bd3: 'common', c4: 'common', Bf4: 'occasional' },
};
