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
- Accepted moves and listed mistakes: checked with Stockfish 19 at 400,000 nodes (depth about 16-20). This is a filter for errors, not deep analysis. Results: `docs/engine-evaluations.json`.
- Explanations: reviewed once by a Sonnet subagent on 2026-12-31. No human expert has reviewed them.
- Move popularity is **not** verified. No opening frequencies are stored yet.

## Known gaps and planned extensions

Trimmed to stay near 100 positions; add them once encounter statistics show what matters:

- Advance: 5.Be2 c5 6.Be3 cxd4 7.Nxd4 Ne7 with 8.c4, 8.Nd2 and 8.O-O Nbc6 9.Bb5; 4.Nc3 with 7.Be3 and 7.h4 h5 8.Nf4; 4.Ne2; 4.Nd2
- Classical: 11.Bf4; 13.Ne4; 6.Bc4 e6 7.N1e2; the 4.Bc4 gambit
- Panov: 7.Bd3 and 8.Bd2 continuations; 6.Bg5
- Fantasy: 5.Ne2
- Exchange: 6.h3
- Second moves: 2.b3, 2.Qf3 and others
