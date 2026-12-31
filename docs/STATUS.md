# Status

Updated: 2026-12-31

- **Milestone:** 5 (Games and middlegames) complete, together with five features the owner asked for: material difference, balance by Stockfish, sounds for moves, captures and checks, stepping back through a game, and the Punish mode. Milestone 6 not started.
- **Works:** daily training with FSRS scheduling, simulated games, Punish, middlegames against Stockfish, import of own games (chess.com, Lichess, PGN file) with comparison and mistake search, mistake sessions, drills, Learn mode, progress page, settings; data in IndexedDB (database version 4). Rules: `LEARNING.md`.
- **Repertoire:** version 2.0.0 with 295 positions to answer. Every other legal move in them has a Stockfish rating.
- **Punish:** 1394 generated exercises from 793 positions, estimated ratings from below 1000 to above 2000. A sample of 58 was searched again with 1.5 million nodes: all solutions confirmed.
- **Checks:** type checking, linting, repertoire check, 300 unit tests, 93 end-to-end tests (desktop and mobile Chromium, 1 skipped: dragging on mobile) and production build pass locally on Windows with Node 26.15.1. The GitHub Actions workflow has never run.
- **Not checked for real:** the Lichess sign-in, statistics of Lichess players and the Lichess game import need the owner's account. chess.com answered automated requests with a challenge; whether it answers the owner's browser is open. Automated tests use stand-ins for both sites.
- **Review:** chess-expert read the 14 middlegame texts (9 findings, corrected). training-qa reviewed import, planning, Punish and storage (2 high, 3 medium, 5 low findings, all corrected). The corrections are covered by tests in part and were not reviewed again.
- **Limits:** difficulty of Punish exercises and strength of the computer are approximate. A running session, Punish series or middlegame is not resumed after a reload; results are saved. `useGames` and the middlegame warnings have only end-to-end coverage or none (warning after a mistake, "Play on").
- **Known for Milestone 6:** the main script is about 800 kB, and building the repertoire graph at startup takes noticeable time on a busy computer (1.3 s measured under full load).
- **Defects:** none known.
- **Blocking:** nothing.

## Next task

Milestone 6. Start with backup and restore of the data and with loading time, then accessibility, final reviews and the GitHub Pages deployment, which the owner has to enable.
