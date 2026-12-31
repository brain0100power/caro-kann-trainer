import { advance } from './data/advance';
import { classical } from './data/classical';
import { exchange } from './data/exchange';
import { fantasy } from './data/fantasy';
import { panov } from './data/panov';
import { sidelines } from './data/sidelines';
import { twoKnights } from './data/two-knights';
import type { RepertoireSpec } from './types';

/** Bump the version whenever positions or accepted moves change. */
export const repertoireSpec: RepertoireSpec = {
  version: '2.0.0',
  variations: [sidelines, advance, classical, exchange, panov, fantasy, twoKnights],
};
