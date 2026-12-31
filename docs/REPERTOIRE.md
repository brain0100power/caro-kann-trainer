# Repertoire

Content lives in `src/repertoire/data/`. Run `npm run verify:repertoire` for current counts.

| Variation | Choice |
| :- | :- |
| Advance | 3...Bf5; Short System with 5...c5; 4.h4 h5 |
| Classical / 3.Nd2 | 3...dxe4 4.Nxe4 Bf5, then ...Nd7, ...Bxd3, ...e6 |
| Exchange | 3...cxd5 with ...Nc6, ...Nf6, ...Bg4 |
| Panov | 4...Nf6 with 5...e6 and 6...Bb4 |
| Fantasy | 3...e6 with ...Bb4 |
| Two Knights | 3...Bg4 4.h3 Bxf3 with ...e6 |

**Rationale:** compact structures with pawns on light squares, the c8-bishop developed or exchanged before ...e6, and similar plans across variations. In the Panov and Fantasy, ...e6 comes first; pressure on the centre compensates.

## Sources and verification

- Moves and explanations were written from general opening knowledge by Claude, not copied from a book or database.
- Notation, legality and transpositions: checked by code.
- All other legal moves: rated by Stockfish 19 with 1.5 million nodes per position, spread over all moves. This is shallower and only meant to tell good, slightly worse and bad moves apart. Results: `src/repertoire/engine-moves.json`.
- Explanations: a test (`tests/unit/explanations.test.ts`) replays quoted lines and checks that named pieces and moves fit the board.
- Accepted moves and listed mistakes: checked with Stockfish 19 at 400,000 nodes (depth about 16-20). This is a filter for errors, not deep analysis. Results: `docs/engine-evaluations.json`.
- Explanations: all 330 positions reviewed by a Sonnet subagent on 2026-12-31 (295, then the 35 of version 2.1); its corrections were applied, but not reviewed again. No human expert has reviewed them.
- Version 2 (184 new positions, 2026-12-31) was chosen from the most common White moves in master games (Lichess Opening Explorer) that were not covered, plus moves typical of club games by judgment.
- Version 2.1 (35 new positions, 2026-12-31) closes the largest gaps, measured with master games: the share of games after 1.e4 c6 that leave the repertoire through a White move without an answer, before a line ends, fell from 14.6% to 7.4%. Club players choose differently, so their share may be higher.
- The four levels in `frequency.ts` are rough estimates based on master games and judgment, not statistics.

- Punish exercises (`src/punish/puzzles.json`): found and checked by Stockfish 19 only. No human has looked through them.
- Texts of the middlegame positions (`src/middlegame/positions.ts`): written by Claude from general knowledge.

## Known gaps

- The remaining gaps are spread over many moves, each below 0.2% of master games.

- Main lines end after about 10 to 14 moves; what follows belongs to the Middlegame mode.
- 5.Bg5 Qb6 in the Tal Variation covers only 6.Bd3.
- Very rare first moves (2.h3, 2.a3 and similar) are not covered. ...d5 is the answer to nearly all of them.

## Possible extensions

- Fill gaps by the user's own data: positions in imported games where White left the repertoire early.
- Measure coverage with Lichess statistics at the user's rating instead of master games. This needs the sign-in.
