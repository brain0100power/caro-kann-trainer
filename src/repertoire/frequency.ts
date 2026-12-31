/**
 * How often White is expected to choose a move, in four coarse levels. Judged
 * by the author with the help of master games, and adjusted for club play.
 * These are NOT statistics. They only order the training until measured game
 * data is available, and the app must always label them as an estimate.
 */
export type Frequency = 'main' | 'common' | 'occasional' | 'rare';

/** Relative weights: only their ratio matters. */
export const FREQUENCY_WEIGHT: Record<Frequency, number> = { main: 20, common: 6, occasional: 2, rare: 1 };

/** Key: moves before White's choice. Positions not listed here treat all covered moves alike. */
export const whiteFrequencies: Record<string, Record<string, Frequency>> = {
  'e4 c6': { d4: 'main', Nc3: 'occasional', Nf3: 'occasional', c4: 'rare', d3: 'rare', f4: 'rare', Bc4: 'occasional', Ne2: 'rare', b3: 'rare', g3: 'rare', Qf3: 'rare', Qh5: 'rare', Qe2: 'rare', e5: 'rare', c3: 'rare', f3: 'rare' },
  'e4 c6 d4 d5': { Bd3: 'rare', Nf3: 'rare', c4: 'rare', Qf3: 'rare', Be3: 'rare', e5: 'common', Nc3: 'common', Nd2: 'occasional', exd5: 'common', f3: 'occasional' },
  'e4 c6 Nc3 d5': { exd5: 'occasional', Qf3: 'rare', e5: 'rare', d3: 'rare', d4: 'common', Nf3: 'common' },
  'e4 c6 Nf3 d5': { exd5: 'common', e5: 'rare', d3: 'common', d4: 'rare', Nc3: 'main' },
  'e4 c6 Nf3 d5 exd5 cxd5': { Ne5: 'main', d4: 'common' },
  'e4 c6 Nf3 d5 e5 Bg4': { d4: 'common', h3: 'occasional', Be2: 'main' },
  'e4 c6 c4 d5': { exd5: 'main', cxd5: 'common', e5: 'rare' },
  'e4 c6 c4 d5 exd5 cxd5': { cxd5: 'main', d4: 'common' },
  'e4 c6 c4 d5 exd5 cxd5 cxd5 Nf6': { Nc3: 'main', 'Bb5+': 'common', 'Qa4+': 'common' },
  'e4 c6 c4 d5 exd5 cxd5 cxd5 Nf6 Nc3 Nxd5': { Nf3: 'main', d4: 'occasional' },
  'e4 c6 d3 d5': { Nd2: 'main', exd5: 'rare' },
  'e4 c6 d3 d5 Nd2 e5 Ngf3 Bd6': { g3: 'main', d4: 'common' },
  'e4 c6 f4 d5': { e5: 'main', exd5: 'rare', Nc3: 'common' },
  'e4 c6 d4 d5 e5 Bf5': { Nf3: 'common', Nc3: 'occasional', h4: 'occasional', Bd3: 'common', g4: 'rare', c4: 'rare', Be3: 'rare', c3: 'occasional', Nd2: 'occasional', Ne2: 'rare', Be2: 'rare', Bf4: 'rare', f4: 'rare' },
  'e4 c6 d4 d5 e5 Bf5 Nf3 e6': { Be2: 'main', Bd3: 'rare', c3: 'rare', Nc3: 'rare', a3: 'rare', h3: 'rare', Be3: 'rare', Nh4: 'rare' },
  'e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5': { Be3: 'main', dxc5: 'rare', 'O-O': 'common', c3: 'occasional' },
  'e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5 Be3 cxd4 Nxd4 Ne7': { 'O-O': 'common', Nd2: 'common', c4: 'common', Bg5: 'occasional' },
  'e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5 O-O Nc6': { c3: 'main', Be3: 'common' },
  'e4 c6 d4 d5 e5 Bf5 Nc3 e6': { g4: 'main', Nf3: 'rare' },
  'e4 c6 d4 d5 e5 Bf5 Nc3 e6 g4 Bg6': { Nge2: 'main', h4: 'rare' },
  'e4 c6 d4 d5 e5 Bf5 Nc3 e6 g4 Bg6 Nge2 c5': { h4: 'main', Be3: 'common' },
  'e4 c6 d4 d5 e5 Bf5 h4 h5': { Bg5: 'occasional', c4: 'common', Bd3: 'main', Nc3: 'rare', Nf3: 'rare' },
  'e4 c6 d4 d5 e5 Bf5 h4 h5 Bd3 Bxd3 Qxd3 Qa5+': { Nd2: 'main', Bd2: 'occasional', b4: 'common', c3: 'occasional', Nc3: 'rare' },
  'e4 c6 d4 d5 e5 Bf5 Bd3 Bxd3 Qxd3 e6': { Nf3: 'common', Ne2: 'main', f4: 'occasional' },
  'e4 c6 d4 d5 e5 Bf5 Bd3 Bxd3 Qxd3 e6 Nf3 Qa5+': { c3: 'common', Nc3: 'occasional', Nbd2: 'common', Bd2: 'common' },
  'e4 c6 d4 d5 e5 Bf5 g4 Be4 f3 Bg6': { e6: 'main', h4: 'common' },
  'e4 c6 d4 d5 e5 Bf5 Be3 e6': { Nd2: 'main', Nf3: 'rare' },
  'e4 c6 d4 d5 e5 Bf5 c3 e6': { Be3: 'main', Nf3: 'occasional' },
  'e4 c6 d4 d5 e5 Bf5 Nf3 e6 c3 c5': { Bd3: 'rare', Be3: 'common' },
  'e4 c6 d4 d5 Nc3 dxe4': { Nxe4: 'main', f3: 'rare', Bc4: 'rare' },
  'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5': { Ng3: 'main', Nc5: 'rare', Bd3: 'rare', Qf3: 'rare' },
  'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6': { h4: 'common', Nf3: 'common', Bc4: 'occasional', N1e2: 'rare', Nh3: 'occasional' },
  'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6': { Nf3: 'main', h5: 'occasional', Nh3: 'rare', f4: 'rare' },
  'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7': { h5: 'main', Bd3: 'occasional' },
  'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7 h5 Bh7 Bd3 Bxd3 Qxd3 e6': { Bd2: 'main', Bf4: 'common', 'O-O': 'rare' },
  'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7 h5 Bh7 Bd3 Bxd3 Qxd3 e6 Bd2 Ngf6 O-O-O Be7': { Kb1: 'main', Ne4: 'common', Qe2: 'common' },
  'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 Nf3 Nd7': { h4: 'main', Bd3: 'common', Bc4: 'occasional' },
  'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7 h5 Bh7 Bd3 Bxd3 Qxd3 e6 Bf4 Qa5+': { Bd2: 'main', c3: 'rare' },
  'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7 h5 Bh7 Bd3 Bxd3 Qxd3 e6 Bf4 Qa5+ Bd2 Bb4': { c3: 'main', Ne4: 'common' },
  'e4 c6 d4 d5 exd5 cxd5': { Bd3: 'common', Nf3: 'common', Bf4: 'occasional', c3: 'rare', Nc3: 'rare', 'Bb5+': 'rare', h3: 'rare', c4: 'common' },
  'e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6': { c3: 'main', Nf3: 'rare' },
  'e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6 c3 Nf6': { Bf4: 'main', Nf3: 'occasional', h3: 'common' },
  'e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6 c3 Nf6 Bf4 Bg4': { Qb3: 'main', Nf3: 'occasional', f3: 'rare' },
  'e4 c6 d4 d5 exd5 cxd5 Nf3 Nc6': { c3: 'common', Bb5: 'common', Ne5: 'common', Nc3: 'rare', Bf4: 'rare' },
  'e4 c6 d4 d5 exd5 cxd5 Bf4 Nc6': { c3: 'main', Nf3: 'common' },
  'e4 c6 d4 d5 exd5 cxd5 c4 Nf6': { Nc3: 'main', Nf3: 'rare', cxd5: 'rare', c5: 'rare' },
  'e4 c6 d4 d5 exd5 cxd5 c4 Nf6 Nc3 e6': { Nf3: 'main', c5: 'occasional', Bg5: 'rare', cxd5: 'rare' },
  'e4 c6 d4 d5 exd5 cxd5 c4 Nf6 Nc3 e6 Nf3 Bb4': { Bd3: 'common', Bg5: 'rare', cxd5: 'main', a3: 'rare' },
  'e4 c6 d4 d5 exd5 cxd5 c4 Nf6 Nc3 e6 Nf3 Bb4 cxd5 Nxd5': { Qc2: 'common', Bd2: 'main' },
  'e4 c6 d4 d5 f3 e6': { Nc3: 'main', Be3: 'occasional', e5: 'rare', exd5: 'rare', Bd3: 'rare', c3: 'rare' },
  'e4 c6 d4 d5 f3 e6 Nc3 Bb4': { Bf4: 'common', a3: 'occasional', Bd2: 'common', Ne2: 'common', e5: 'occasional' },
  'e4 c6 d4 d5 f3 e6 Be3 dxe4': { Nd2: 'main', fxe4: 'common' },
  'e4 c6 Nc3 d5 Nf3 Bg4': { h3: 'main', exd5: 'rare', d4: 'occasional', Be2: 'occasional', e5: 'rare', d3: 'rare' },
  'e4 c6 Nc3 d5 Nf3 Bg4 h3 Bxf3': { Qxf3: 'main', gxf3: 'rare' },
  'e4 c6 Nc3 d5 Nf3 Bg4 h3 Bxf3 Qxf3 e6 d3 Nf6': { Bd2: 'main', Be2: 'occasional', g3: 'occasional' },
  'e4 c6 Nc3 d5 Nf3 Bg4 h3 Bxf3 Qxf3 e6 g3 Nf6': { Bg2: 'main', d3: 'occasional' },
  'e4 c6 Nc3 d5 Nf3 Bg4 h3 Bxf3 Qxf3 e6 d4 dxe4': { Nxe4: 'common', Qxe4: 'main' },
  'e4 c6 Nc3 d5 Nf3 Bg4 d4 e6': { h3: 'main', Be2: 'common' },
  'e4 c6 Nc3 d5 Nf3 Bg4 Be2 e6': { d4: 'main', 'O-O': 'common', h3: 'common' },
};
